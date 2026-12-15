const router = require('express').Router();
const prisma = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { whereForUser } = require('../services/parentIdentity');
const { streamZip } = require('../services/zip');
const { demanderSuppressionGabarit } = require('../services/gabarits');
const upload = require('../middleware/upload');
const path = require('path');
const fs = require('fs');

const parentOnly = [requireAuth, requireRole('parent')];

// GET /api/parents/me — profil et campeur(s) liés
router.get('/me', ...parentOnly, async (req, res) => {
  try {
    const parents = await prisma.parent.findMany({
      where: whereForUser(req.user),
      include: { campeur: { include: { semaine: true, faceProfiles: true } } },
    });
    // Jamais de chemin disque vers le parent : on retire fichierPath des photos de référence.
    res.json(parents.map(p => ({
      ...p,
      campeur: p.campeur && {
        ...p.campeur,
        faceProfiles: (p.campeur.faceProfiles || []).map(({ fichierPath, ...reste }) => reste),
      },
    })));
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/parents/photos — photos approuvées de la semaine de l'enfant
router.get('/photos', ...parentOnly, async (req, res) => {
  try {
    const parents = await prisma.parent.findMany({ where: whereForUser(req.user) });
    const campeurIds = parents.map(p => p.campeurId);

    const photos = await prisma.photo.findMany({
      where: {
        statut: 'APPROVED',
        tags: { some: { campeurId: { in: campeurIds } } },
      },
      include: { tags: { where: { campeurId: { in: campeurIds } }, include: { campeur: true } } },
      orderBy: { approuveAt: 'desc' },
    });
    // Jamais de chemin disque vers le parent : les images passent par /api/photos/file/:id.
    res.json(photos.map(({ fichierPath, thumbnailPath, ...reste }) => reste));
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/parents/photos/download — ZIP de toutes les photos
router.get('/photos/download', ...parentOnly, async (req, res) => {
  try {
    const parents = await prisma.parent.findMany({ where: whereForUser(req.user) });
    const campeurIds = parents.map(p => p.campeurId);

    const photos = await prisma.photo.findMany({
      where: { statut: 'APPROVED', tags: { some: { campeurId: { in: campeurIds } } } },
    });
    streamZip(res, photos.map(p => p.fichierPath), 'bruchesi-photos.zip');
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/parents/notifications — historique
router.get('/notifications', ...parentOnly, async (req, res) => {
  try {
    const parents = await prisma.parent.findMany({ where: whereForUser(req.user) });
    const parentIds = parents.map(p => p.id);
    const notifs = await prisma.notification.findMany({
      where: { parentId: { in: parentIds } },
      include: { photo: { select: { thumbnailPath: true } } },
      orderBy: { sentAt: 'desc' },
      take: 50,
    });
    // La PWA teste seulement la PRÉSENCE de photo.thumbnailPath : on renvoie un
    // booléen sous le même nom plutôt que le chemin disque.
    res.json(notifs.map(n => ({
      ...n,
      photo: n.photo ? { thumbnailPath: n.photo.thumbnailPath ? true : null } : n.photo,
    })));
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/parents/reference-photo — upload photo de référence d'un enfant
// body.campeurId optionnel : si le parent a plusieurs enfants, il faut le préciser
router.post('/reference-photo', ...parentOnly, upload.memory.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const parents = await prisma.parent.findMany({ where: whereForUser(req.user) });
    if (!parents.length) return res.status(404).json({ error: 'Parent introuvable' });

    // Choisir l'enfant cible : campeurId fourni (et possédé) sinon l'unique enfant
    const campeurIds = parents.map(p => p.campeurId);
    let campeurId;
    if (req.body.campeurId) {
      campeurId = Number(req.body.campeurId);
      if (!campeurIds.includes(campeurId)) return res.status(403).json({ error: 'Cet enfant ne vous est pas rattaché.' });
    } else if (campeurIds.length === 1) {
      campeurId = campeurIds[0];
    } else {
      return res.status(400).json({ error: 'Plusieurs enfants : précisez lequel (campeurId).' });
    }

    const profileDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'profiles');
    fs.mkdirSync(profileDir, { recursive: true });
    const filename = `${campeurId}-parent_submit-${Date.now()}.jpg`;
    const filePath = path.join(profileDir, filename);
    fs.writeFileSync(filePath, req.file.buffer);

    await prisma.faceProfile.create({
      data: { campeurId, type: 'PARENT_SUBMIT', fichierPath: filePath },
    });

    res.json({ ok: true, message: 'Photo soumise — en attente de validation par l\'admin.' });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// PUT /api/parents/consent  { consent: boolean }
// Consentement explicite au traitement biométrique (reconnaissance faciale) — Loi 25.
// Appliqué à toutes les lignes Parent du courriel (donc tous les enfants).
router.put('/consent', ...parentOnly, async (req, res) => {
  try {
    const consent = req.body.consent === true;

    // Preuve de consentement (Loi 25) : une ligne ConsentementHistorique par enfant à
    // CHAQUE déclaration, accord comme retrait, écrite dans la même transaction que le
    // changement lui-même (pas de changement sans preuve, pas de preuve sans changement).
    const lignes = await prisma.parent.findMany({
      where: whereForUser(req.user),
      select: { id: true, campeurId: true, email: true },
    });
    await prisma.$transaction([
      prisma.parent.updateMany({
        where: whereForUser(req.user),
        data: { consentementBiometrie: consent, consentementAt: consent ? new Date() : null },
      }),
      prisma.consentementHistorique.createMany({
        data: lignes.map(l => ({
          parentId: l.id, campeurId: l.campeurId, parentEmail: l.email,
          type: 'BIOMETRIE', valeur: consent, origine: 'PARENT',
        })),
      }),
    ]);

    // Retrait du consentement (Loi 25) : cesser le traitement biométrique et effacer
    // le gabarit facial. On retire le sujet de CompreFace (ou on met sa suppression en
    // file si CompreFace ne répond pas), on annule l'enrôlement
    // (compreFaceSubjectId + statut) et on efface les détections IA non confirmées.
    if (!consent) {
      const campeurIds = [...new Set(lignes.map(r => r.campeurId))];
      const enroles = await prisma.campeur.findMany({
        where: { id: { in: campeurIds }, compreFaceSubjectId: { not: null } },
        select: { id: true, compreFaceSubjectId: true },
      });
      for (const c of enroles) {
        // Si CompreFace ne répond pas, la suppression est inscrite dans SuppressionGabarit
        // et rejouée par le cycle de rétention (jamais d'échec avalé en silence).
        await demanderSuppressionGabarit(c.compreFaceSubjectId);
      }
      if (enroles.length) {
        const ids = enroles.map(c => c.id);
        await prisma.$transaction([
          prisma.visage.deleteMany({ where: { campeurId: { in: ids }, confirme: false } }),
          prisma.campeur.updateMany({ where: { id: { in: ids } }, data: { compreFaceSubjectId: null, statut: 'AUCUN' } }),
        ]);
      }
    }
    res.json({ ok: true, consentementBiometrie: consent });
  } catch (err) {
    console.error('consent error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

module.exports = router;
