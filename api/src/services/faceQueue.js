const prisma = require('../db');
const compreface = require('./compreface');
const sharp = require('sharp');

const SEUIL_RECONNU = 0.6; // similarité ≥ ce seuil → on associe un nom (palier « reconnu/suggéré »)
const TICK_MS = 2000;      // fréquence de vérification quand la file est vide
const MAX_PAR_TICK = 30;   // plafond de photos traitées par cycle (borne de sécurité)
const BUDGET_MS = 90000;   // temps max d'un cycle (évite un tick interminable)
const MAX_ECHECS = 3;      // tentatives avant d'abandonner une photo (identification manuelle)
let running = false;
let indisponibleSignale = false; // pour ne logger l'indisponibilité qu'une fois
const echecs = new Map();  // photoId -> nombre d'échecs de reconnaissance (en mémoire)

async function processPhoto(photo, prisma) {
  // Candidats : campeurs enrôlés DONT le consentement biométrique est encore actif
  // (défense en profondeur Loi 25 : si un désenrôlement a échoué, on ne reconnaît
  // quand même pas un enfant dont le parent a retiré son consentement). Limités à la
  // semaine de la photo si elle est connue (évite les faux positifs inter-semaines).
  const where = {
    compreFaceSubjectId: { not: null },
    parents: { some: { consentementBiometrie: true } },
  };
  if (photo.semaineId) where.semaineId = photo.semaineId;
  const campeurs = await prisma.campeur.findMany({ where });
  const parSujet = new Map(campeurs.map(c => [c.compreFaceSubjectId, c]));

  // Dimensions de l'image pour convertir les boîtes (pixels) en fractions 0..1.
  let largeur = 0, hauteur = 0;
  try {
    const meta = await sharp(photo.fichierPath).metadata();
    largeur = meta.width || 0;
    hauteur = meta.height || 0;
  } catch { /* dimensions inconnues : on stocke des fractions nulles, l'analyse continue */ }

  let resultats;
  try {
    resultats = await compreface.reconnaitre(photo.fichierPath);
  } catch (e) {
    // Échec (timeout, réseau, hoquet CompreFace) : on RÉESSAIE plutôt que de « brûler » la
    // photo. Après MAX_ECHECS tentatives seulement, on abandonne (identification manuelle).
    const n = (echecs.get(photo.id) || 0) + 1;
    echecs.set(photo.id, n);
    if (n >= MAX_ECHECS) {
      console.error(`[faceQueue] photo ${photo.id} : échec reconnaissance ${n}× — abandon, identification manuelle (${e.message})`);
      await prisma.photo.update({ where: { id: photo.id }, data: { iaTraitee: true } });
      echecs.delete(photo.id);
      return { retry: false };
    }
    console.warn(`[faceQueue] photo ${photo.id} : échec reconnaissance ${n}× — nouvelle tentative au prochain cycle (${e.message})`);
    return { retry: true }; // ne PAS marquer iaTraitee → sera réessayée
  }

  // Ré-analyse : on efface les détections automatiques précédentes (on garde celles
  // confirmées par un humain) puis on recrée à partir du résultat courant.
  await prisma.visage.deleteMany({ where: { photoId: photo.id, confirme: false } });

  const fx = v => (largeur ? Math.min(1, Math.max(0, v / largeur)) : 0);
  const fy = v => (hauteur ? Math.min(1, Math.max(0, v / hauteur)) : 0);

  for (const face of resultats) {
    const b = face.box || {};
    const best = face.subjects && face.subjects[0];
    let campeurId = null, similarity = null;
    if (best && typeof best.similarity === 'number' && best.similarity >= SEUIL_RECONNU) {
      const c = parSujet.get(best.subject);
      if (c) { campeurId = c.id; similarity = best.similarity; }
    }
    await prisma.visage.create({
      data: {
        photoId: photo.id,
        xMin: fx(b.x_min ?? 0), yMin: fy(b.y_min ?? 0),
        xMax: fx(b.x_max ?? 0), yMax: fy(b.y_max ?? 0),
        campeurId, similarity, confirme: false,
      },
    });
  }

  // La photo sort de la file même si aucun visage n'a été reconnu (sinon reprise en boucle).
  // Le statut reste PENDING — un approbateur valide toujours manuellement.
  await prisma.photo.update({ where: { id: photo.id }, data: { iaTraitee: true } });
  echecs.delete(photo.id);
  return { retry: false };
}

function startWorker() {
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      // Ne rien faire tant que CompreFace n'est pas joignable/configuré.
      const etat = await compreface.ping();
      if (etat !== 'ok') {
        if (!indisponibleSignale) {
          console.warn(`[faceQueue] CompreFace ${etat} — traitement en pause jusqu'à configuration.`);
          indisponibleSignale = true;
        }
        return;
      }
      if (indisponibleSignale) {
        console.log('[faceQueue] CompreFace de nouveau disponible — reprise du traitement.');
        indisponibleSignale = false;
      }

      // Drainage continu, borné en nombre ET en temps (évite un cycle interminable).
      const debut = Date.now();
      let traitees = 0;
      while (traitees < MAX_PAR_TICK && Date.now() - debut < BUDGET_MS) {
        const photo = await prisma.photo.findFirst({
          where: { statut: 'PENDING', iaTraitee: false },
          orderBy: { uploadedAt: 'asc' },
        });
        if (!photo) break;
        const r = await processPhoto(photo, prisma);
        traitees++;
        // Échec transitoire : on arrête ce cycle et on réessaiera au prochain tick
        // (laisse à CompreFace le temps de se rétablir plutôt que de marteler).
        if (r && r.retry) break;
      }
    } catch (err) {
      console.error('[faceQueue] Erreur:', err.message);
    } finally {
      running = false;
    }
  }, TICK_MS);
}

module.exports = { startWorker, processPhoto };
