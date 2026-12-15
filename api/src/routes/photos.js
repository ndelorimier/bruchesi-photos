const router = require('express').Router();
const prisma = require('../db');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const upload = require('../middleware/upload');
const { requireAuth, requireRole } = require('../middleware/auth');
const { ownsAny } = require('../services/parentIdentity');
const { sendToParents } = require('../services/push');
const apprentissage = require('../services/apprentissage');

const staffOnly = [requireAuth, requireRole('PHOTOGRAPHE', 'APPROBATEUR', 'ADMIN')];
const approuvateurOnly = [requireAuth, requireRole('APPROBATEUR', 'ADMIN')];

// POST /api/photos/upload — upload batch de photos
router.post('/upload', ...staffOnly, upload.array('photos', 50), async (req, res) => {
  try {
    const semaineId = req.body.semaineId ? Number(req.body.semaineId) : null;
    const created = [];
    for (const file of req.files) {
      // Normaliser l'orientation EXIF DANS l'original (best effort) : redresse les pixels
      // et retire le tag d'orientation, pour que TOUT le pipeline (détection CompreFace,
      // calque de boîtes, recadrage d'apprentissage) travaille dans un repère unique.
      // Sinon une photo iPhone (EXIF orientation) donne boîtes/recadrages décalés.
      try {
        const buf = await sharp(file.path).rotate().toBuffer();
        fs.writeFileSync(file.path, buf);
      } catch (e) { /* format illisible par sharp (HEIC brut) : on garde l'original tel quel */ }

      // Miniature : on n'échoue pas tout l'upload si sharp ne sait pas lire le format
      // (ex. HEIC non compressé côté client) — la photo est créée sans miniature.
      let thumbPath = null;
      try {
        const thumbDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'thumbs');
        fs.mkdirSync(thumbDir, { recursive: true });
        thumbPath = path.join(thumbDir, file.filename);
        await sharp(file.path).rotate().resize(400, 400, { fit: 'cover' }).toFile(thumbPath);
      } catch (e) {
        console.error(`upload: miniature échouée (${file.filename}): ${e.message}`);
        thumbPath = null;
      }

      const photo = await prisma.photo.create({
        data: {
          fichierPath: file.path,
          thumbnailPath: thumbPath,
          uploadedById: req.user.id,
          semaineId,
          statut: 'PENDING',
        },
      });
      created.push(photo.id);
    }
    res.status(201).json({ uploaded: created.length, ids: created });
  } catch (err) {
    console.error('upload error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/photos/pending — file d'approbation avec tags IA
router.get('/pending', ...approuvateurOnly, async (req, res) => {
  try {
    const photos = await prisma.photo.findMany({
      where: { statut: 'PENDING' },
      include: {
        tags: { include: { campeur: true } },
        visages: { include: { campeur: true } },
        semaine: true,
      },
      orderBy: { uploadedAt: 'asc' },
    });
    res.json(photos);
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/photos/:id/approve — approuver avec tags finaux
router.post('/:id/approve', ...approuvateurOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { tags } = req.body; // [{ campeurId, confidence }] — optionnel, override IA

    const photo = await prisma.photo.findUnique({ where: { id }, include: { tags: true } });
    if (!photo) return res.status(404).json({ error: 'Photo introuvable' });

    if (tags) {
      await prisma.photoTag.deleteMany({ where: { photoId: id } });
      if (tags.length) {
        await prisma.photoTag.createMany({
          data: tags.map(t => ({ photoId: id, campeurId: t.campeurId, confidence: t.confidence, confirmeParHumain: true })),
        });
      }
    }

    // Confirmations au niveau BOÎTE (visage → enfant) : on persiste la correction humaine
    // (campeurId + confirme) ET on repère les « cas difficiles » (non reconnu / mal reconnu
    // / peu sûr) à faire apprendre à CompreFace en arrière-plan (voir après la réponse).
    const aApprendre = [];
    const visagesIn = Array.isArray(req.body.visages) ? req.body.visages : [];
    if (visagesIn.length) {
      const existants = await prisma.visage.findMany({ where: { photoId: id } });
      const parId = new Map(existants.map(v => [v.id, v]));
      // Ne retenir que des campeurs RÉELS de la MÊME semaine que la photo (comme la reco
      // auto) : évite d'apprendre le visage d'un enfant sur le sujet d'un autre (ou d'une
      // autre semaine), et évite une violation FK sur un campeurId inexistant.
      const cidsDemandes = [...new Set(visagesIn.map(x => Number(x && x.campeurId)).filter(Number.isInteger))];
      const cidsValides = new Set(cidsDemandes.length
        ? (await prisma.campeur.findMany({
            where: { id: { in: cidsDemandes }, ...(photo.semaineId ? { semaineId: photo.semaineId } : {}) },
            select: { id: true },
          })).map(c => c.id)
        : []);
      const updates = [];
      for (const item of visagesIn) {
        const vid = Number(item && item.id);
        const cid = Number(item && item.campeurId);
        const av = parId.get(vid);
        if (!av || !cidsValides.has(cid)) continue;
        if (apprentissage.vautApprentissage(av, cid)) aApprendre.push(vid);
        updates.push(prisma.visage.update({ where: { id: vid }, data: { campeurId: cid, confirme: true } }));
      }
      if (updates.length) await prisma.$transaction(updates);
    }

    const updated = await prisma.photo.update({
      where: { id },
      data: { statut: 'APPROVED', approuveParId: req.user.id, approuveAt: new Date() },
      include: { tags: { include: { campeur: { include: { parents: true } } } } },
    });

    // Notifications push — étendre par COURRIEL pour couvrir tous les enfants d'un parent
    const taggedParents = updated.tags.flatMap(t => t.campeur.parents);
    if (taggedParents.length) {
      const emails = [...new Set(taggedParents.map(p => p.email))];
      const rows = await prisma.parent.findMany({ where: { email: { in: emails } } });
      const uniqueParentIds = [...new Set(rows.map(p => p.id))];
      const prenoms = [...new Set(updated.tags.map(t => t.campeur.prenom))];
      await sendToParents(uniqueParentIds, {
        title: 'Bruchési Photos',
        body: `📸 Nouvelle photo de ${prenoms.join(', ')} !`,
        photoId: id,
      });
      // Une notification par courriel (ligne représentative) pour éviter les doublons
      const repByEmail = {};
      for (const r of rows) if (!(r.email in repByEmail)) repByEmail[r.email] = r.id;
      await prisma.notification.createMany({
        data: Object.values(repByEmail).map(pId => ({ parentId: pId, photoId: id, type: 'new_photo' })),
        skipDuplicates: true,
      });
    }

    res.json(updated);

    // Apprentissage en arrière-plan (best effort, ne bloque PAS la réponse d'approbation) :
    // enrichit les sujets CompreFace avec les visages confirmés issus de cas difficiles.
    if (aApprendre.length) apprentissage.apprendreVisages(aApprendre).catch(() => {});
  } catch (err) {
    console.error('approve error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/photos/approve-bulk — approuver plusieurs photos d'un coup (action de masse).
// body: { items: [{ id, campeurIds: [Int] }] }. Notifie chaque parent UNE fois (résumé),
// pour éviter 200 notifications push lors d'une approbation en lot.
router.post('/approve-bulk', ...approuvateurOnly, async (req, res) => {
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : null;
    if (!items || !items.length || items.length > 500) {
      return res.status(400).json({ error: 'Liste de photos invalide.' });
    }

    const approuvees = [];
    for (const it of items) {
      const id = Number(it && it.id);
      if (!Number.isInteger(id)) continue;
      const ids = [...new Set((it.campeurIds || []).map(Number).filter(Number.isInteger))];
      await prisma.photoTag.deleteMany({ where: { photoId: id } });
      if (ids.length) {
        await prisma.photoTag.createMany({
          data: ids.map(cid => ({ photoId: id, campeurId: cid, confidence: 1, confirmeParHumain: true })),
          skipDuplicates: true,
        });
      }
      await prisma.photo.update({
        where: { id },
        data: { statut: 'APPROVED', approuveParId: req.user.id, approuveAt: new Date() },
      });
      approuvees.push(id);
    }

    // Notifications GROUPÉES : une par parent (courriel), résumant le nombre de photos.
    if (approuvees.length) {
      const photos = await prisma.photo.findMany({
        where: { id: { in: approuvees } },
        include: { tags: { include: { campeur: { include: { parents: true } } } } },
      });
      const parEmail = new Map(); // email -> { photoIds:Set, prenoms:Set }
      for (const p of photos) {
        for (const t of p.tags) {
          for (const par of t.campeur.parents) {
            const e = parEmail.get(par.email) || { photoIds: new Set(), prenoms: new Set() };
            e.photoIds.add(p.id); e.prenoms.add(t.campeur.prenom);
            parEmail.set(par.email, e);
          }
        }
      }
      const emails = [...parEmail.keys()];
      if (emails.length) {
        const rows = await prisma.parent.findMany({ where: { email: { in: emails } } });
        const idsParEmail = new Map();
        for (const r of rows) { const a = idsParEmail.get(r.email) || []; a.push(r.id); idsParEmail.set(r.email, a); }

        const notifData = [];
        for (const [email, info] of parEmail) {
          const parentIds = [...new Set(idsParEmail.get(email) || [])];
          if (!parentIds.length) continue;
          const n = info.photoIds.size;
          const prenoms = [...info.prenoms].join(', ');
          await sendToParents(parentIds, {
            title: 'Bruchési Photos',
            body: n > 1 ? `📸 ${n} nouvelles photos de ${prenoms} !` : `📸 Nouvelle photo de ${prenoms} !`,
          });
          for (const pid of info.photoIds) notifData.push({ parentId: parentIds[0], photoId: pid, type: 'new_photo' });
        }
        if (notifData.length) await prisma.notification.createMany({ data: notifData, skipDuplicates: true });
      }
    }

    res.json({ ok: true, approuvees: approuvees.length });
  } catch (err) {
    console.error('approve-bulk error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/photos/:id/reject
router.post('/:id/reject', ...approuvateurOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await prisma.photo.update({
      where: { id },
      data: { statut: 'REJECTED', approuveParId: req.user.id, approuveAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// PUT /api/photos/:id/tags — modifier les enfants identifiés d'une photo (après approbation).
// Outil de correction : remplace les tags, SANS renvoyer de notification.
router.put('/:id/tags', ...approuvateurOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Id invalide' });
    const { tags } = req.body; // [{ campeurId }]
    if (!Array.isArray(tags)) return res.status(400).json({ error: 'Liste de tags invalide.' });

    const photo = await prisma.photo.findUnique({ where: { id } });
    if (!photo) return res.status(404).json({ error: 'Photo introuvable' });

    const ids = [...new Set(tags.map(t => Number(t.campeurId)).filter(Number.isInteger))];
    await prisma.$transaction([
      prisma.photoTag.deleteMany({ where: { photoId: id } }),
      ...(ids.length ? [prisma.photoTag.createMany({
        data: ids.map(cid => ({ photoId: id, campeurId: cid, confidence: 1, confirmeParHumain: true })),
        skipDuplicates: true,
      })] : []),
    ]);

    const updated = await prisma.photo.findUnique({
      where: { id },
      include: { tags: { include: { campeur: true } } },
    });
    res.json(updated);
  } catch (err) {
    console.error('edit tags error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/photos/file/:id/thumb — sert la miniature
// Staff : toutes les miniatures (file d'approbation incluse). Parent : seulement
// les photos APPROVED taguées avec un de ses enfants (sinon fuite — IDOR).
router.get('/file/:id/thumb', requireAuth, async (req, res) => {
  try {
    if (req.user.type === 'parent') {
      const photo = await prisma.photo.findUnique({
        where: { id: Number(req.params.id) },
        include: { tags: { include: { campeur: { include: { parents: true } } } } },
      });
      if (!photo || !photo.thumbnailPath || photo.statut !== 'APPROVED') return res.status(404).end();
      const parents = photo.tags.flatMap(t => t.campeur.parents);
      if (!ownsAny(req.user, parents)) return res.status(403).end();
      return res.sendFile(photo.thumbnailPath);
    }
    // Staff (PHOTOGRAPHE / APPROBATEUR / ADMIN)
    const photo = await prisma.photo.findUnique({ where: { id: Number(req.params.id) } });
    if (!photo || !photo.thumbnailPath) return res.status(404).end();
    res.sendFile(photo.thumbnailPath);
  } catch (err) {
    res.status(500).end();
  }
});

// GET /api/photos/file/:id/medium — version proportionnelle (max 1280px), générée
// à la volée si absente. Staff : toutes. Parent : mêmes règles que l'originale
// (APPROVED + taguée avec un de ses enfants) — sert d'affichage léger au lightbox.
// Aspect préservé → les coordonnées fractionnaires des visages s'y appliquent telles quelles.
router.get('/file/:id/medium', requireAuth, async (req, res) => {
  try {
    const photo = await prisma.photo.findUnique({
      where: { id: Number(req.params.id) },
      include: { tags: { include: { campeur: { include: { parents: true } } } } },
    });
    if (!photo || !photo.fichierPath) return res.status(404).end();
    if (req.user.type === 'parent') {
      if (photo.statut !== 'APPROVED') return res.status(404).end();
      const parents = photo.tags.flatMap(t => t.campeur.parents);
      if (!ownsAny(req.user, parents)) return res.status(403).end();
    }
    const mediumDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'medium');
    const mediumPath = path.join(mediumDir, path.basename(photo.fichierPath));
    if (!fs.existsSync(mediumPath)) {
      fs.mkdirSync(mediumDir, { recursive: true });
      await sharp(photo.fichierPath)
        .resize(1280, 1280, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toFile(mediumPath);
    }
    res.sendFile(mediumPath);
  } catch (err) {
    res.status(500).end();
  }
});

// GET /api/photos/file/:id — sert l'originale (parents approuvés seulement)
router.get('/file/:id', requireAuth, async (req, res) => {
  try {
    const photo = await prisma.photo.findUnique({
      where: { id: Number(req.params.id) },
      include: { tags: { include: { campeur: { include: { parents: true } } } } },
    });
    if (!photo || photo.statut !== 'APPROVED') return res.status(404).end();
    if (req.user.type === 'parent') {
      const parents = photo.tags.flatMap(t => t.campeur.parents);
      if (!ownsAny(req.user, parents)) return res.status(403).end();
    }
    res.sendFile(photo.fichierPath);
  } catch (err) {
    res.status(500).end();
  }
});

module.exports = router;
