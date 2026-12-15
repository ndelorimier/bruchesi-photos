const router = require('express').Router();
const prisma = require('../db');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const upload = require('../middleware/upload');
const { requireAuth, requireRole } = require('../middleware/auth');
const { ownsAny, whereForUser } = require('../services/parentIdentity');
const { sendToParents } = require('../services/push');
const apprentissage = require('../services/apprentissage');
const rateLimit = require('../middleware/rateLimit');

const staffOnly = [requireAuth, requireRole('PHOTOGRAPHE', 'APPROBATEUR', 'ADMIN')];
const approuvateurOnly = [requireAuth, requireRole('APPROBATEUR', 'ADMIN')];
const parentOnly = [requireAuth, requireRole('parent')];

const MOTIFS_SIGNALEMENT = ['PAS_MON_ENFANT', 'DEMANDE_RETRAIT', 'AUTRE'];
const COMMENTAIRE_MAX = 500;
const limiteSignalement = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, message: 'Trop de signalements. Réessayez plus tard.',
});

// Images servies : cache PRIVÉ (jamais un proxy partagé), une heure. `Vary: Authorization`
// lie l'entrée de cache au jeton : sur un appareil partagé, un autre compte ne reçoit pas
// l'image depuis le cache sans repasser par le contrôle d'accès.
const CACHE_IMAGES = 'private, max-age=3600';

function envoyerImage(res, chemin) {
  res.set('Cache-Control', CACHE_IMAGES);
  res.vary('Authorization');
  // ETag et Last-Modified sont posés par sendFile (réponses 304 comprises).
  res.sendFile(chemin, { cacheControl: false }, (err) => {
    if (!err) return;
    console.error(`photos: envoi du fichier échoué (${path.basename(chemin)}): ${err.message}`);
    if (res.headersSent) return;
    res.removeHeader('Cache-Control'); // ne jamais mettre une erreur en cache
    res.status(err.status === 404 || err.code === 'ENOENT' ? 404 : 500).end();
  });
}

async function supprimerFichier(chemin) {
  if (!chemin) return;
  try {
    await fs.promises.unlink(chemin);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`photos: suppression échouée (${path.basename(chemin)}): ${err.message}`);
  }
}

// Photo qui n'est plus PENDING au moment d'écrire (déjà approuvée ou rejetée entre-temps).
class ConflitStatut extends Error {}

// Parmi `ids`, ceux qui ne correspondent à aucun campeur.
async function campeursInexistants(ids) {
  if (!ids.length) return [];
  const trouves = new Set(
    (await prisma.campeur.findMany({ where: { id: { in: ids } }, select: { id: true } })).map(c => c.id)
  );
  return ids.filter(i => !trouves.has(i));
}

// Approuve UNE photo dans une seule transaction : passage PENDING → APPROVED (gardé par
// le statut : une photo déjà traitée lève ConflitStatut et rien n'est écrit), remplacement
// des étiquettes si `tagsData` est fourni (null = étiquettes laissées telles quelles),
// confirmations de visages. Tout ou rien.
function approuverEnTransaction(id, employeId, tagsData, majVisages = []) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.photo.updateMany({
      where: { id, statut: 'PENDING' },
      data: { statut: 'APPROVED', approuveParId: employeId, approuveAt: new Date() },
    });
    if (r.count !== 1) throw new ConflitStatut();
    if (tagsData) {
      await tx.photoTag.deleteMany({ where: { photoId: id } });
      if (tagsData.length) await tx.photoTag.createMany({ data: tagsData });
    }
    for (const v of majVisages) {
      await tx.visage.update({ where: { id: v.id }, data: { campeurId: v.campeurId, confirme: true } });
    }
    return tx.photo.findUnique({
      where: { id },
      include: { tags: { include: { campeur: { include: { parents: true } } } } },
    });
  });
}

// Crée la ligne Notification (parent, photo). La contrainte unique (parentId, photoId)
// fait foi : true si le couple est NOUVEAU, false s'il existait déjà.
async function creerNotification(parentId, photoId) {
  try {
    await prisma.notification.create({ data: { parentId, photoId, type: 'new_photo' } });
    return true;
  } catch (err) {
    if (err && err.code === 'P2002') return false;
    throw err;
  }
}

// Notifie les parents des photos approuvées : une ligne Notification par (parent
// représentatif du courriel, photo), puis UN push par courriel résumant seulement les
// photos réellement nouvelles pour lui. L'identité parent est par courriel : le push part
// vers toutes les lignes Parent du courriel.
async function notifierApprobation(photoIds) {
  const photos = await prisma.photo.findMany({
    where: { id: { in: photoIds }, statut: 'APPROVED' },
    include: { tags: { include: { campeur: { include: { parents: true } } } } },
  });
  const parEmail = new Map(); // courriel -> Map(photoId -> Set(prénoms))
  for (const p of photos) {
    for (const t of p.tags) {
      for (const par of t.campeur.parents) {
        const parPhoto = parEmail.get(par.email) || new Map();
        const prenoms = parPhoto.get(p.id) || new Set();
        prenoms.add(t.campeur.prenom);
        parPhoto.set(p.id, prenoms);
        parEmail.set(par.email, parPhoto);
      }
    }
  }
  if (!parEmail.size) return;

  // Ordre stable : la ligne représentative d'un courriel est toujours la même.
  const rows = await prisma.parent.findMany({
    where: { email: { in: [...parEmail.keys()] } },
    orderBy: { id: 'asc' },
  });
  const idsParEmail = new Map();
  for (const r of rows) { const a = idsParEmail.get(r.email) || []; a.push(r.id); idsParEmail.set(r.email, a); }

  for (const [email, parPhoto] of parEmail) {
    const parentIds = [...new Set(idsParEmail.get(email) || [])];
    if (!parentIds.length) continue;
    try {
      const nouvelles = [];
      const prenoms = new Set();
      for (const [photoId, prenomsPhoto] of parPhoto) {
        if (await creerNotification(parentIds[0], photoId)) {
          nouvelles.push(photoId);
          for (const pr of prenomsPhoto) prenoms.add(pr);
        }
      }
      if (!nouvelles.length) continue; // déjà notifié : pas de second push
      const n = nouvelles.length;
      const noms = [...prenoms].join(', ');
      await sendToParents(parentIds, {
        title: 'Bruchési Photos',
        body: n > 1 ? `📸 ${n} nouvelles photos de ${noms} !` : `📸 Nouvelle photo de ${noms} !`,
        ...(n === 1 ? { photoId: nouvelles[0] } : {}),
      });
    } catch (err) {
      console.error('[notif] notification échouée pour un parent:', err.message);
    }
  }
}

// Lance les notifications SANS bloquer : à appeler après la réponse HTTP.
function notifierEnArrierePlan(photoIds) {
  if (!photoIds.length) return;
  notifierApprobation(photoIds).catch((err) => {
    console.error('[notif] notifications d\'approbation échouées:', err.message);
  });
}

// Règle d'accès d'un parent à une photo — la MÊME que le service des fichiers plus bas :
// photo APPROVED et au moins un de ses enfants étiqueté. Renvoie 200, 403 ou 404.
function accesParent(user, photo) {
  if (!photo || photo.statut !== 'APPROVED') return 404;
  const parents = photo.tags.flatMap(t => t.campeur.parents);
  return ownsAny(user, parents) ? 200 : 403;
}


// POST /api/photos/upload — upload batch de photos
// Chaque fichier est réellement décodé par sharp puis réencodé en JPEG (voir
// normaliserEnJpeg) ; le fichier reçu n'est jamais conservé tel quel. Un fichier que
// sharp ne décode pas est supprimé et listé dans `refuses` ; si AUCUN fichier n'est
// accepté, la réponse est 415.
router.post('/upload', ...staffOnly, upload.array('photos', 50), async (req, res) => {
  const fichiers = req.files || [];
  try {
    if (!fichiers.length) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const semaineId = req.body.semaineId ? Number(req.body.semaineId) : null;
    const thumbDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'thumbs');
    const created = [];
    const refuses = [];
    for (const file of fichiers) {
      let images;
      try {
        images = await upload.normaliserEnJpeg(file.path);
      } catch (e) {
        if (e.code !== 'IMAGE_ILLISIBLE') throw e;
        console.warn(`upload: fichier refusé (${file.filename}): ${e.message}`);
        refuses.push({ nom: file.originalname, raison: 'IMAGE_ILLISIBLE' });
        continue;
      } finally {
        await supprimerFichier(file.path); // le fichier reçu ne reste jamais sur le disque
      }

      // Extension `.jpg` imposée — jamais celle du nom d'origine.
      const nom = path.basename(file.filename, upload.EXT_TEMPORAIRE) + '.jpg';
      const fichierPath = path.join(path.dirname(file.path), nom);
      let thumbPath = null;
      try {
        await fs.promises.writeFile(fichierPath, images.original);
        // Miniature : on n'échoue pas tout l'upload si elle manque — la photo est créée sans.
        if (images.miniature) {
          try {
            fs.mkdirSync(thumbDir, { recursive: true });
            thumbPath = path.join(thumbDir, nom);
            await fs.promises.writeFile(thumbPath, images.miniature);
          } catch (e) {
            console.error(`upload: miniature échouée (${nom}): ${e.message}`);
            thumbPath = null;
          }
        }
        const photo = await prisma.photo.create({
          data: {
            fichierPath,
            thumbnailPath: thumbPath,
            uploadedById: req.user.id,
            semaineId,
            statut: 'PENDING',
          },
        });
        created.push(photo.id);
      } catch (e) {
        // Pas de fichier orphelin si l'enregistrement en base échoue.
        await supprimerFichier(fichierPath);
        await supprimerFichier(thumbPath);
        throw e;
      }
    }
    if (!created.length) {
      return res.status(415).json({
        error: 'Fichier refusé : ce n\'est pas une image lisible (JPG, PNG ou WEBP).',
        refuses,
      });
    }
    res.status(201).json({ uploaded: created.length, ids: created, refuses });
  } catch (err) {
    console.error('upload error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Erreur serveur' });
  } finally {
    // Filet : fichiers reçus non traités (erreur en cours de lot).
    await Promise.all(fichiers.map(f => supprimerFichier(f.path)));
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
    console.error('pending error:', err.message);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/photos/:id/approve — approuver avec tags finaux
// Seule une photo PENDING s'approuve (409 sinon). Les campeurId sont validés AVANT toute
// écriture (400, étiquettes intactes) ; étiquettes, visages et statut changent dans une
// seule transaction. Les notifications partent après la réponse.
router.post('/:id/approve', ...approuvateurOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Id invalide' });
    const { tags } = req.body || {}; // [{ campeurId, confidence }] — optionnel, override IA
    if (tags != null && !Array.isArray(tags)) return res.status(400).json({ error: 'Liste de tags invalide.' });

    const photo = await prisma.photo.findUnique({ where: { id } });
    if (!photo) return res.status(404).json({ error: 'Photo introuvable' });
    if (photo.statut !== 'PENDING') {
      return res.status(409).json({ error: 'Cette photo a déjà été traitée.', statut: photo.statut });
    }

    let tagsData = null;
    if (tags) {
      const confiances = new Map(); // campeurId -> confidence (dédoublonné)
      for (const t of tags) {
        const cid = Number(t && t.campeurId);
        if (!t || t.campeurId == null || !Number.isInteger(cid)) {
          return res.status(400).json({ error: 'campeurId invalide.' });
        }
        const conf = Number(t.confidence);
        confiances.set(cid, t.confidence != null && Number.isFinite(conf) ? conf : 1);
      }
      const invalides = await campeursInexistants([...confiances.keys()]);
      if (invalides.length) {
        return res.status(400).json({ error: 'Campeur introuvable.', campeurIdsInvalides: invalides });
      }
      tagsData = [...confiances].map(([campeurId, confidence]) => (
        { photoId: id, campeurId, confidence, confirmeParHumain: true }
      ));
    }

    // Confirmations au niveau BOÎTE (visage → enfant) : on persiste la correction humaine
    // (campeurId + confirme) ET on repère les « cas difficiles » (non reconnu / mal reconnu
    // / peu sûr) à faire apprendre à CompreFace en arrière-plan (voir après la réponse).
    const aApprendre = [];
    const majVisages = [];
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
      for (const item of visagesIn) {
        const vid = Number(item && item.id);
        const cid = Number(item && item.campeurId);
        const av = parId.get(vid);
        if (!av || !cidsValides.has(cid)) continue;
        if (apprentissage.vautApprentissage(av, cid)) aApprendre.push(vid);
        majVisages.push({ id: vid, campeurId: cid });
      }
    }

    let updated;
    try {
      updated = await approuverEnTransaction(id, req.user.id, tagsData, majVisages);
    } catch (err) {
      if (!(err instanceof ConflitStatut)) throw err;
      return res.status(409).json({ error: 'Cette photo a déjà été traitée.' });
    }

    res.json(updated);

    // APRÈS la réponse, sans la bloquer : notifications (lignes + push), puis apprentissage
    // CompreFace des visages confirmés issus de cas difficiles (best effort).
    notifierEnArrierePlan([id]);
    if (aApprendre.length) {
      apprentissage.apprendreVisages(aApprendre).catch((err) => {
        console.error('approve: apprentissage des visages échoué:', err && err.message);
      });
    }
  } catch (err) {
    console.error('approve error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/photos/approve-bulk — approuver plusieurs photos d'un coup (action de masse).
// body: { items: [{ id, campeurIds: [Int] }] }. Chaque photo est approuvée dans SA
// transaction ; un id invalide, inexistant, non PENDING (jamais de réapprobation d'une
// photo REJECTED) ou portant un campeur inexistant est IGNORÉ sans interrompre le lot.
// Réponse : { ok, approuvees: <nombre>, approuveesIds: [id], ignorees: [{ id, raison }] }
// raison ∈ ID_INVALIDE | DOUBLON | INTROUVABLE | DEJA_APPROUVEE | REJETEE |
//          CAMPEUR_INVALIDE | ERREUR.
// Notifie chaque parent UNE fois (résumé), après la réponse.
router.post('/approve-bulk', ...approuvateurOnly, async (req, res) => {
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : null;
    if (!items || !items.length || items.length > 500) {
      return res.status(400).json({ error: 'Liste de photos invalide.' });
    }

    const ignorees = [];
    const demandes = new Map(); // id -> campeurIds
    for (const it of items) {
      const id = Number(it && it.id);
      if (!it || it.id == null || !Number.isInteger(id)) {
        ignorees.push({ id: it && it.id != null ? it.id : null, raison: 'ID_INVALIDE' });
        continue;
      }
      if (demandes.has(id)) { ignorees.push({ id, raison: 'DOUBLON' }); continue; }
      const brut = Array.isArray(it.campeurIds) ? it.campeurIds : [];
      demandes.set(id, [...new Set(brut.map(Number))]);
    }

    const ids = [...demandes.keys()];
    const existantes = ids.length
      ? await prisma.photo.findMany({ where: { id: { in: ids } }, select: { id: true, statut: true } })
      : [];
    const statuts = new Map(existantes.map(p => [p.id, p.statut]));
    const tousCampeurs = [...new Set([...demandes.values()].flat().filter(Number.isInteger))];
    const inconnus = new Set(await campeursInexistants(tousCampeurs));

    const approuvees = [];
    for (const [id, campeurIds] of demandes) {
      const statut = statuts.get(id);
      if (!statut) { ignorees.push({ id, raison: 'INTROUVABLE' }); continue; }
      if (statut !== 'PENDING') {
        ignorees.push({ id, raison: statut === 'REJECTED' ? 'REJETEE' : 'DEJA_APPROUVEE' });
        continue;
      }
      if (campeurIds.some(c => !Number.isInteger(c) || inconnus.has(c))) {
        ignorees.push({ id, raison: 'CAMPEUR_INVALIDE' });
        continue;
      }
      try {
        await approuverEnTransaction(id, req.user.id, campeurIds.map(cid => (
          { photoId: id, campeurId: cid, confidence: 1, confirmeParHumain: true }
        )));
        approuvees.push(id);
      } catch (err) {
        if (err instanceof ConflitStatut) {
          // Traitée par quelqu'un d'autre entre la lecture et l'écriture.
          const p = await prisma.photo.findUnique({ where: { id }, select: { statut: true } });
          ignorees.push({ id, raison: !p ? 'INTROUVABLE' : p.statut === 'REJECTED' ? 'REJETEE' : 'DEJA_APPROUVEE' });
        } else {
          console.error(`approve-bulk: photo ${id} non approuvée:`, err.message);
          ignorees.push({ id, raison: 'ERREUR' });
        }
      }
    }

    res.json({ ok: true, approuvees: approuvees.length, approuveesIds: approuvees, ignorees });

    // Notifications GROUPÉES (une par parent), après la réponse.
    notifierEnArrierePlan(approuvees);
  } catch (err) {
    console.error('approve-bulk error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/photos/:id/reject
// Seule une photo PENDING se rejette (409 sinon) : un rejet tardif ne retire pas une photo
// qu'un collègue vient d'approuver. Le retrait d'une photo approuvée passe par l'administration.
router.post('/:id/reject', ...approuvateurOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Id invalide' });
    const { count } = await prisma.photo.updateMany({
      where: { id, statut: 'PENDING' },
      data: { statut: 'REJECTED', approuveParId: req.user.id, approuveAt: new Date() },
    });
    if (!count) {
      const photo = await prisma.photo.findUnique({ where: { id }, select: { statut: true } });
      if (!photo) return res.status(404).json({ error: 'Photo introuvable' });
      return res.status(409).json({ error: 'Cette photo a déjà été traitée.', statut: photo.statut });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('reject error:', err.message);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/photos/:id/signalement — un parent signale une photo de son enfant.
// body: { motif: PAS_MON_ENFANT | DEMANDE_RETRAIT | AUTRE, commentaire?: string (≤ 500) }
// Accès : même règle que le service des fichiers (404 si la photo n'existe pas ou n'est
// pas APPROVED, 403 si aucun de ses enfants n'y est étiqueté).
// Un seul signalement OUVERT par (parent, photo) : s'il existe, il est renvoyé tel quel
// (200, dejaSignale: true) ; sinon il est créé (201, dejaSignale: false).
router.post('/:id/signalement', ...parentOnly, limiteSignalement, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Id invalide' });
    const { motif } = req.body || {};
    let { commentaire } = req.body || {};
    if (typeof motif !== 'string' || !MOTIFS_SIGNALEMENT.includes(motif)) {
      return res.status(400).json({ error: 'Motif invalide.', motifs: MOTIFS_SIGNALEMENT });
    }
    if (commentaire != null && typeof commentaire !== 'string') {
      return res.status(400).json({ error: 'Commentaire invalide.' });
    }
    commentaire = commentaire ? commentaire.trim() : '';
    if (commentaire.length > COMMENTAIRE_MAX) {
      return res.status(400).json({ error: `Commentaire trop long (${COMMENTAIRE_MAX} caractères au plus).` });
    }

    const photo = await prisma.photo.findUnique({
      where: { id },
      include: { tags: { include: { campeur: { include: { parents: true } } } } },
    });
    const acces = accesParent(req.user, photo);
    if (acces === 404) return res.status(404).json({ error: 'Photo introuvable' });
    if (acces === 403) return res.status(403).json({ error: 'Accès refusé' });

    // Identité par courriel : toutes les lignes Parent du parent connecté.
    const lignes = await prisma.parent.findMany({
      where: whereForUser(req.user), select: { id: true }, orderBy: { id: 'asc' },
    });
    const mesIds = lignes.map(l => l.id);
    if (!mesIds.length) return res.status(403).json({ error: 'Accès refusé' });

    const vue = (s, dejaSignale) => ({
      id: s.id, photoId: s.photoId, motif: s.motif, commentaire: s.commentaire,
      statut: s.statut, createdAt: s.createdAt, dejaSignale,
    });

    const existant = await prisma.signalement.findFirst({
      where: { photoId: id, parentId: { in: mesIds }, statut: 'OUVERT' },
      orderBy: { id: 'asc' },
    });
    if (existant) return res.status(200).json(vue(existant, true));

    // Ligne Parent retenue : celle qui rattache le parent à un enfant de la photo.
    const surPhoto = photo.tags.flatMap(t => t.campeur.parents).map(p => p.id);
    const parentId = mesIds.find(i => surPhoto.includes(i)) ?? mesIds[0];
    const cree = await prisma.signalement.create({
      data: { photoId: id, parentId, motif, commentaire: commentaire || null },
    });
    res.status(201).json(vue(cree, false));
  } catch (err) {
    console.error('signalement error:', err.message);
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
      return envoyerImage(res, photo.thumbnailPath);
    }
    // Staff (PHOTOGRAPHE / APPROBATEUR / ADMIN)
    const photo = await prisma.photo.findUnique({ where: { id: Number(req.params.id) } });
    if (!photo || !photo.thumbnailPath) return res.status(404).end();
    envoyerImage(res, photo.thumbnailPath);
  } catch (err) {
    console.error('thumb error:', err.message);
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
    envoyerImage(res, mediumPath);
  } catch (err) {
    console.error('medium error:', err.message);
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
    envoyerImage(res, photo.fichierPath);
  } catch (err) {
    console.error('file error:', err.message);
    res.status(500).end();
  }
});

module.exports = router;
