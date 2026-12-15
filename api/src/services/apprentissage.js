const fs = require('fs');
const sharp = require('sharp');
const prisma = require('../db');
const compreface = require('./compreface');

// Boucle d'apprentissage : quand un humain CONFIRME qu'un visage précis est un enfant
// donné, on recadre ce visage et on l'ajoute comme nouvel exemple d'entraînement au
// sujet CompreFace de l'enfant. On n'apprend QUE des « cas difficiles » (visage non
// reconnu, mal reconnu, ou reconnu avec peu de confiance) — inutile de ré-apprendre
// ce que l'IA savait déjà, ça ne ferait que gonfler la base.

const SEUIL_CONFIANT = 0.92;     // au-dessus, l'IA était déjà sûre → rien à apprendre
const MAX_EXEMPLES_APPRIS = 10;  // plafond d'exemples appris par enfant (anti-surcharge)
const TAILLE_MIN_PX = 80;        // boîte de visage trop petite → inexploitable
const MARGE = 0.4;               // marge autour de la boîte (le détecteur CompreFace a besoin de contexte)

// Un visage vaut-il la peine d'être appris, vu ce que l'IA avait trouvé AVANT correction ?
// (À évaluer avant d'écraser campeurId par la confirmation humaine.)
function vautApprentissage(visageAvant, campeurConfirme) {
  if (!campeurConfirme) return false;
  if (visageAvant.campeurId === null) return true;                 // non reconnu → on apprend
  if (visageAvant.campeurId !== campeurConfirme) return true;      // mal reconnu (corrigé) → on apprend
  if ((visageAvant.similarity ?? 0) < SEUIL_CONFIANT) return true; // reconnu mais peu sûr → on renforce
  return false;                                                    // déjà sûr et juste → rien à faire
}

// Recadre le visage (marge + bornes image) → Buffer JPEG en mémoire (pas de crop
// biométrique écrit sur disque). Les coords fractionnaires sont calculées par faceQueue
// sur les dimensions de l'image telle que stockée ; l'original est redressé à l'upload
// (orientation EXIF neutralisée), donc on recadre dans le même repère (pas de .rotate()).
async function recadrerVisage(imagePath, v) {
  const meta = await sharp(imagePath).metadata();
  const W = meta.width, H = meta.height;
  if (!W || !H) return null;
  const x0 = v.xMin * W, y0 = v.yMin * H, x1 = v.xMax * W, y1 = v.yMax * H;
  const bw = x1 - x0, bh = y1 - y0;
  if (bw < TAILLE_MIN_PX || bh < TAILLE_MIN_PX) return null; // visage trop petit
  const mx = bw * MARGE, my = bh * MARGE;
  const left = Math.max(0, Math.round(x0 - mx));
  const top = Math.max(0, Math.round(y0 - my));
  const right = Math.min(W, Math.round(x1 + mx));
  const bottom = Math.min(H, Math.round(y1 + my));
  const width = right - left, height = bottom - top;
  if (width < 20 || height < 20) return null;
  return await sharp(imagePath).extract({ left, top, width, height }).jpeg({ quality: 90 }).toBuffer();
}

// Apprend des visages dont l'id est fourni (déjà persistés confirme=true côté approbation).
// Best effort, non bloquant : appelé sans await depuis la route d'approbation.
async function apprendreVisages(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  try {
    if ((await compreface.ping()) !== 'ok') return; // CompreFace injoignable → on abandonne

    const visages = await prisma.visage.findMany({
      where: { id: { in: ids }, appris: false, confirme: true, campeurId: { not: null } },
      include: {
        photo: { select: { fichierPath: true } },
        campeur: { select: { id: true, statut: true, compreFaceSubjectId: true, parents: { select: { consentementBiometrie: true } } } },
      },
    });

    for (const v of visages) {
      const c = v.campeur;
      if (!c || !c.compreFaceSubjectId) continue;                          // pas enrôlé → pas de sujet à enrichir
      if (!c.parents.some(p => p.consentementBiometrie)) continue;         // Loi 25 : consentement requis
      const dejaAppris = await prisma.visage.count({ where: { campeurId: c.id, appris: true } });
      if (dejaAppris >= MAX_EXEMPLES_APPRIS) continue;                     // plafond atteint
      if (!v.photo?.fichierPath || !fs.existsSync(v.photo.fichierPath)) continue;

      try {
        const crop = await recadrerVisage(v.photo.fichierPath, v);
        if (!crop) continue;
        // Re-vérifier le consentement + l'enrôlement JUSTE avant l'envoi : le recadrage/attente
        // dure (Mac distant) et le parent a pu se rétracter entre-temps (le retrait supprime le
        // sujet ; sans ce contrôle, ajouterImage recréerait le sujet → fuite biométrique Loi 25).
        const frais = await prisma.campeur.findUnique({
          where: { id: c.id },
          select: { compreFaceSubjectId: true, parents: { select: { consentementBiometrie: true } } },
        });
        if (!frais?.compreFaceSubjectId || !frais.parents.some(p => p.consentementBiometrie)) continue;

        await compreface.ajouterImageBuffer(frais.compreFaceSubjectId, crop); // peut lever si aucun visage dans le recadrage
        await prisma.visage.update({ where: { id: v.id }, data: { appris: true } });
        if (c.statut !== 'CONFIRME') {
          await prisma.campeur.update({ where: { id: c.id }, data: { statut: 'CONFIRME' } });
        }
        console.log(`[apprentissage] visage ${v.id} → sujet ${frais.compreFaceSubjectId} (exemple ${dejaAppris + 1})`);
      } catch (e) {
        console.warn(`[apprentissage] visage ${v.id} ignoré : ${e.message}`);
      }
    }
  } catch (e) {
    console.error('[apprentissage] erreur:', e.message);
  }
}

module.exports = { apprendreVisages, vautApprentissage };
