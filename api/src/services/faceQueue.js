const fs = require('fs');
const path = require('path');
const prisma = require('../db');
const compreface = require('./compreface');
const sharp = require('sharp');

// ── Réglages ────────────────────────────────────────────────────────────────
const SEUIL_RECONNU = 0.6;        // similarité ≥ ce seuil → on associe un nom (palier « reconnu/suggéré »)
const TICK_MS = 2000;             // fréquence du cycle (une requête en base ; aucun appel réseau si la file est vide)
const MAX_PAR_TICK = 30;          // plafond de photos traitées par cycle (borne de sécurité)
const BUDGET_MS = 90000;          // temps max d'un cycle (évite un tick interminable)
const MAX_TENTATIVES = 5;         // échecs propres à une photo avant abandon (identification manuelle)
const DELAI_BASE_MS = 30000;      // attente après le 1er échec d'une photo ; doublée à chaque échec suivant
const DELAI_MAX_MS = 15 * 60000;  // plafond de cette attente
const PANNE_BASE_MS = 5000;       // CompreFace injoignable : attente avant la 1re nouvelle sonde ; doublée ensuite
const PANNE_MAX_MS = 60000;       // plafond de l'attente entre deux sondes
const COTE_MAX_ENVOI = 1280;      // plus grand côté de l'image envoyée à CompreFace (= variante « medium »)
const MEDIUM_AGE_MIN_MS = 5000;   // on ignore une variante medium plus récente (peut-être en cours d'écriture)
const ERREUR_MAX_CAR = 120;       // longueur max de Photo.iaErreur

// ── État en mémoire (rien d'essentiel : les compteurs d'échecs sont en base) ──
let running = false;
let nonConfigureSignale = false;   // pour ne logger l'absence de configuration qu'une fois
let panne = null;                  // { essais, repriseA } tant que CompreFace est injoignable
const prochainEssai = new Map();   // photoId -> horodatage (ms) avant lequel on ne réessaie pas cette photo

function _reinitialiser() {
  running = false;
  nonConfigureSignale = false;
  panne = null;
  prochainEssai.clear();
}

// Message court pour Photo.iaErreur : jamais de chemin de fichier, de nom ni de contenu
// de réponse — seulement un code technique.
function messageCourt(e) {
  let m;
  if (e && e.etape === 'image') m = 'image illisible ou fichier introuvable';
  else if (e && e.response && e.response.status) {
    const code = e.response.data && Number.isInteger(e.response.data.code) ? ` (code ${e.response.data.code})` : '';
    m = `CompreFace HTTP ${e.response.status}${code}`;
  } else if (e && (e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT')) m = 'délai dépassé';
  else if (e && typeof e.code === 'string' && /^[A-Z_]+$/.test(e.code)) m = `erreur réseau ${e.code}`;
  else m = 'erreur inattendue';
  return m.slice(0, ERREUR_MAX_CAR);
}

// L'échec vient-il du service (et non de la photo) ? Une réponse 4xx « ordinaire » ou une
// erreur locale de préparation d'image est propre à la photo. Tout le reste (pas de réponse,
// 5xx, clé refusée, débit limité) est ambigu : on sonde. Si CompreFace ne répond pas à la
// sonde, c'est une panne ; s'il répond, l'échec est bien propre à cette photo.
async function estPanneService(e) {
  if (e && e.etape === 'image') return false;
  const statut = e && e.response && e.response.status;
  if (statut && statut >= 400 && statut < 500 && ![401, 403, 429].includes(statut)) return false;
  return (await compreface.ping()) !== 'ok';
}

// Prépare l'image envoyée à CompreFace : une version réduite (variante « medium » déjà
// sur le disque, sinon redimensionnement en mémoire). Renvoie { image, largeur, hauteur }
// où largeur/hauteur sont celles DE L'IMAGE ENVOYÉE : les boîtes (pixels de cette image)
// sont converties en fractions 0..1, repère indépendant de la résolution puisque le
// rapport largeur/hauteur est préservé et qu'aucune rotation n'est appliquée (l'original
// est redressé à l'upload). C'est le repère attendu par la file d'approbation et par
// le recadrage d'apprentissage.
async function preparerImage(photo) {
  try {
    const mediumPath = path.join(process.env.PHOTOS_PATH || '/data/photos', 'medium', path.basename(photo.fichierPath));
    const st = await fs.promises.stat(mediumPath);
    if (st.size > 0 && Date.now() - st.mtimeMs >= MEDIUM_AGE_MIN_MS) {
      const image = await fs.promises.readFile(mediumPath);
      const meta = await sharp(image).metadata();
      if (meta.width && meta.height) return { image, largeur: meta.width, hauteur: meta.height };
    }
  } catch { /* pas de variante medium exploitable : on redimensionne en mémoire */ }

  try {
    const { data, info } = await sharp(photo.fichierPath)
      .resize(COTE_MAX_ENVOI, COTE_MAX_ENVOI, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    if (info && info.width && info.height) return { image: data, largeur: info.width, hauteur: info.height };
  } catch { /* format illisible par sharp */ }

  const err = new Error('image illisible');
  err.etape = 'image';
  throw err;
}

// Candidats : campeurs enrôlés DONT le consentement biométrique est encore actif
// (défense en profondeur Loi 25 : si un désenrôlement a échoué, on ne reconnaît
// quand même pas un enfant dont le parent a retiré son consentement). Limités à la
// semaine de la photo si elle est connue (évite les faux positifs inter-semaines).
// VOLONTAIREMENT SANS CACHE : relu en base pour chaque photo, juste avant l'envoi, pour
// qu'un consentement retiré soit respecté dès la photo suivante. La requête est allégée
// (deux colonnes) plutôt que mise en cache.
async function candidats(photo, prisma) {
  const where = {
    compreFaceSubjectId: { not: null },
    parents: { some: { consentementBiometrie: true } },
  };
  if (photo.semaineId) where.semaineId = photo.semaineId;
  const campeurs = await prisma.campeur.findMany({ where, select: { id: true, compreFaceSubjectId: true } });
  return new Map(campeurs.map(c => [c.compreFaceSubjectId, c]));
}

// Échec propre à la photo : compté EN BASE (survit à un redémarrage), dernière erreur
// consignée. Abandon après MAX_TENTATIVES : la photo sort de la file (iaTraitee) mais
// garde iaErreur, ce qui la distingue d'une photo « sans visage ».
async function consignerEchec(photo, e, prisma) {
  // Une photo abandonnée puis remise en file par l'administration (iaTraitee repassé à
  // false sans remise à zéro du compteur) repart avec un budget d'essais neuf.
  const deja = photo.iaTentatives || 0;
  const n = (deja >= MAX_TENTATIVES ? 0 : deja) + 1;
  const iaErreur = messageCourt(e);
  if (n >= MAX_TENTATIVES) {
    await prisma.photo.update({ where: { id: photo.id }, data: { iaTentatives: n, iaErreur, iaTraitee: true } });
    prochainEssai.delete(photo.id);
    console.error(`[faceQueue] photo ${photo.id} : ${n} échecs — abandon, identification manuelle (${iaErreur})`);
    return { retry: false, abandon: true };
  }
  await prisma.photo.update({ where: { id: photo.id }, data: { iaTentatives: n, iaErreur } });
  const delai = Math.min(DELAI_MAX_MS, DELAI_BASE_MS * 2 ** (n - 1));
  prochainEssai.set(photo.id, Date.now() + delai);
  console.warn(`[faceQueue] photo ${photo.id} : échec ${n}/${MAX_TENTATIVES} — nouvel essai dans ${Math.round(delai / 1000)} s (${iaErreur})`);
  return { retry: true };
}

// Renvoie { retry } ; en plus { panne: true } si CompreFace est injoignable (rien n'est
// compté contre la photo) ou { abandon: true } si la photo vient d'être abandonnée.
async function processPhoto(photo, prisma) {
  let resultats, largeur, hauteur, parSujet;
  try {
    const prete = await preparerImage(photo);
    largeur = prete.largeur;
    hauteur = prete.hauteur;
    // Consentement relu JUSTE avant l'envoi (voir candidats()).
    parSujet = await candidats(photo, prisma);
    resultats = await compreface.reconnaitre(prete.image);
  } catch (e) {
    if (await estPanneService(e)) return { retry: true, panne: true };
    return consignerEchec(photo, e, prisma);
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
  // Succès : compteur d'échecs et dernière erreur remis à zéro.
  await prisma.photo.update({ where: { id: photo.id }, data: { iaTraitee: true, iaTentatives: 0, iaErreur: null } });
  prochainEssai.delete(photo.id);
  return { retry: false };
}

// Prochaine photo à analyser, la plus ancienne d'abord, en SAUTANT celles dont le délai
// de nouvel essai court encore (elles ne bloquent pas les suivantes).
async function prochainePhoto() {
  const maintenant = Date.now();
  for (const [id, quand] of prochainEssai) if (quand <= maintenant) prochainEssai.delete(id);
  const where = { statut: 'PENDING', iaTraitee: false };
  if (prochainEssai.size) where.id = { notIn: [...prochainEssai.keys()] };
  return prisma.photo.findFirst({ where, orderBy: { uploadedAt: 'asc' } });
}

function entrerEnPanne() {
  const essais = panne ? panne.essais + 1 : 1;
  const delai = Math.min(PANNE_MAX_MS, PANNE_BASE_MS * 2 ** (essais - 1));
  if (!panne) console.warn('[faceQueue] CompreFace injoignable — traitement en pause, aucune photo pénalisée.');
  panne = { essais, repriseA: Date.now() + delai };
}

// Un cycle du worker. Exporté pour les tests ; startWorker() l'appelle toutes les TICK_MS.
async function cycle() {
  if (running) return;
  running = true;
  try {
    // Clé absente : test local, ni réseau ni base.
    if (!compreface.estConfigure()) {
      if (!nonConfigureSignale) {
        console.warn('[faceQueue] CompreFace non configuré — traitement en pause jusqu\'à configuration.');
        nonConfigureSignale = true;
      }
      return;
    }
    nonConfigureSignale = false;

    // Panne en cours : on ne sonde qu'à l'échéance, et seulement s'il y a du travail.
    if (panne) {
      if (Date.now() < panne.repriseA) return;
      if (!(await prochainePhoto())) return;
      if ((await compreface.ping()) !== 'ok') { entrerEnPanne(); return; }
      console.log('[faceQueue] CompreFace de nouveau disponible — reprise du traitement.');
      panne = null;
    }

    // Drainage continu, borné en nombre ET en temps (évite un cycle interminable).
    // File vide → une requête en base, aucun appel réseau.
    const debut = Date.now();
    let traitees = 0;
    while (traitees < MAX_PAR_TICK && Date.now() - debut < BUDGET_MS) {
      const photo = await prochainePhoto();
      if (!photo) break;
      const r = await processPhoto(photo, prisma);
      traitees++;
      // Panne du service : on arrête le cycle et on attend (sans marteler). Un échec
      // propre à une photo, lui, n'arrête rien : on passe à la suivante.
      if (r && r.panne) { entrerEnPanne(); break; }
    }
  } catch (err) {
    console.error('[faceQueue] Erreur:', err.message);
  } finally {
    running = false;
  }
}

function startWorker() {
  return setInterval(cycle, TICK_MS);
}

// État de la file pour le tableau de bord.
//   enAttente : photos encore à analyser (y compris celles en attente d'un nouvel essai)
//   enErreur  : photos abandonnées après MAX_TENTATIVES, toujours en attente d'approbation
async function etatFile() {
  const [enAttente, enErreur] = await Promise.all([
    prisma.photo.count({ where: { statut: 'PENDING', iaTraitee: false } }),
    prisma.photo.count({ where: { statut: 'PENDING', iaTraitee: true, iaErreur: { not: null } } }),
  ]);
  return { enAttente, enErreur };
}

module.exports = {
  startWorker, processPhoto, cycle, etatFile, _reinitialiser,
  MAX_TENTATIVES, DELAI_BASE_MS, DELAI_MAX_MS, COTE_MAX_ENVOI,
};
