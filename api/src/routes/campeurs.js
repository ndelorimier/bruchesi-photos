const router = require('express').Router();
const prisma = require('../db');
const path = require('path');
const fs = require('fs');
const upload = require('../middleware/upload');
const { requireAuth, requireRole } = require('../middleware/auth');
const compreface = require('../services/compreface');

const staffOnly = [requireAuth, requireRole('PHOTOGRAPHE', 'APPROBATEUR', 'ADMIN')];

// GET /api/campeurs?semaine=:id&q=:nom
router.get('/', ...staffOnly, async (req, res) => {
  try {
    const where = {};
    if (req.query.semaine) where.semaineId = Number(req.query.semaine);
    if (req.query.q) {
      where.OR = [
        { prenom: { contains: req.query.q, mode: 'insensitive' } },
        { nom: { contains: req.query.q, mode: 'insensitive' } },
      ];
    }
    const campeurs = await prisma.campeur.findMany({
      where,
      include: { semaine: true, faceProfiles: true },
      orderBy: [{ nom: 'asc' }, { prenom: 'asc' }],
    });

    // Nombre de photos APPROUVÉES par campeur (pour repérer ceux sans photo)
    const ids = campeurs.map((c) => c.id);
    let counts = {};
    if (ids.length) {
      const grouped = await prisma.photoTag.groupBy({
        by: ['campeurId'],
        where: { campeurId: { in: ids }, photo: { statut: 'APPROVED' } },
        _count: { _all: true },
      });
      counts = Object.fromEntries(grouped.map((g) => [g.campeurId, g._count._all]));
    }
    res.json(campeurs.map((c) => ({ ...c, nbPhotos: counts[c.id] || 0 })));
  } catch (err) {
    console.error('campeurs GET error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/campeurs/:id/enroll-profile — photo de référence (parent ou selfie station)
// Champ: file (image), type: SELFIE_STATION (seule valeur envoyée par la PWA ; absent = idem)
//
// Loi 25 : aucun gabarit facial sans consentement biométrique d'au moins un parent
// (même règle que POST /api/admin/enroll-campeurs). Sans consentement, la photo de
// référence est enregistrée mais RIEN n'est envoyé à CompreFace ; la réponse porte
// alors enrole: false, raison: 'consentement_absent'.
const TYPES_PROFIL_AUTORISES = ['SELFIE_STATION'];

router.post('/:id/enroll-profile', ...staffOnly, upload.memory.single('file'), async (req, res) => {
  let filePath = null;
  let profilCree = false;
  try {
    const campeurId = Number(req.params.id);
    if (!Number.isInteger(campeurId) || campeurId <= 0) return res.status(400).json({ error: 'Campeur invalide.' });

    // `type` entre dans un nom de fichier : liste blanche stricte.
    const type = req.body.type === undefined || req.body.type === '' ? 'SELFIE_STATION' : req.body.type;
    if (!TYPES_PROFIL_AUTORISES.includes(type)) return res.status(400).json({ error: 'Type de photo invalide.' });
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });

    const campeur = await prisma.campeur.findUnique({
      where: { id: campeurId },
      include: { parents: { select: { consentementBiometrie: true } } },
    });
    if (!campeur) return res.status(404).json({ error: 'Campeur introuvable' });
    const aConsentement = (campeur.parents || []).some(p => p.consentementBiometrie);

    // Sauvegarder l'image
    const profileDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'profiles');
    fs.mkdirSync(profileDir, { recursive: true });
    const filename = `${campeurId}-${type}-${Date.now()}.jpg`;
    filePath = path.join(profileDir, filename);
    fs.writeFileSync(filePath, req.file.buffer);

    if (!aConsentement) {
      // Photo de référence conservée (l'admin pourra enrôler une fois le consentement
      // donné), mais aucun sujet créé, aucune image envoyée, statut d'enrôlement inchangé.
      await prisma.faceProfile.create({ data: { campeurId, type, fichierPath: filePath } });
      profilCree = true;
      return res.json({ ok: true, statut: campeur.statut, enrole: false, raison: 'consentement_absent' });
    }

    // Créer sujet CompreFace si inexistant
    let subjectId = campeur.compreFaceSubjectId;
    if (!subjectId) {
      const subjectName = `campeur-${campeurId}`;
      await compreface.creerSujet(subjectName);
      subjectId = subjectName;
      await prisma.campeur.update({ where: { id: campeurId }, data: { compreFaceSubjectId: subjectId } });
    }

    // Ajouter l'image au sujet
    await compreface.ajouterImage(subjectId, filePath);

    // Enregistrer le profil
    await prisma.faceProfile.create({ data: { campeurId, type, fichierPath: filePath } });
    profilCree = true;

    // Mettre à jour le statut d'enrôlement
    const profiles = await prisma.faceProfile.count({ where: { campeurId } });
    const newStatut = profiles >= 2 ? 'CONFIRME' : 'PARTIEL';
    await prisma.campeur.update({ where: { id: campeurId }, data: { statut: newStatut } });

    res.json({ ok: true, statut: newStatut, enrole: true });
  } catch (err) {
    // Ne pas laisser sur disque une photo de visage qu'aucune ligne FaceProfile ne
    // référence (elle échapperait aux purges).
    if (filePath && !profilCree) { try { fs.unlinkSync(filePath); } catch { /* déjà absente */ } }
    console.error('enroll-profile error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

module.exports = router;
