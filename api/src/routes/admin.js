const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const bcrypt = require('bcrypt');
const prisma = require('../db');
const { requireAuth, requireRole, genererJeton } = require('../middleware/auth');
const { isNonEmptyString, isEmail, isValidDate, isId } = require('../middleware/validate');
const { sendInvitation } = require('../services/email');
const compreface = require('../services/compreface');
const upload = require('../middleware/upload');
const { parseCamperXlsx } = require('../services/camperImport');

const adminOnly = [requireAuth, requireRole('ADMIN')];
const LIEN_ACCUEIL_TTL_MS = 7 * 24 * 60 * 60 * 1000; // liens d'accueil (import) : 7 jours
const ROLES = ['PHOTOGRAPHE', 'APPROBATEUR', 'ADMIN'];

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

// GET /api/admin/dashboard — stats globales, par semaine, activité récente, santé
router.get('/dashboard', ...adminOnly, async (req, res) => {
  try {
    const [totalPhotos, pendingPhotos, approvedPhotos, rejectedPhotos,
           totalCampeurs, totalParents, parentsActifs, semaines] = await Promise.all([
      prisma.photo.count(),
      prisma.photo.count({ where: { statut: 'PENDING' } }),
      prisma.photo.count({ where: { statut: 'APPROVED' } }),
      prisma.photo.count({ where: { statut: 'REJECTED' } }),
      prisma.campeur.count(),
      prisma.parent.count(),
      prisma.parent.count({ where: { compteActif: true } }),
      prisma.semaine.findMany({ orderBy: { dateDebut: 'asc' } }),
    ]);

    // Stats par semaine (peu de semaines — boucle acceptable)
    const parSemaine = await Promise.all(semaines.map(async (s) => {
      const [nbCampeurs, nbConfirmes, nbPartiels, nbParents, nbParentsActifs, nbPhotos] = await Promise.all([
        prisma.campeur.count({ where: { semaineId: s.id } }),
        prisma.campeur.count({ where: { semaineId: s.id, statut: 'CONFIRME' } }),
        prisma.campeur.count({ where: { semaineId: s.id, statut: 'PARTIEL' } }),
        prisma.parent.count({ where: { campeur: { semaineId: s.id } } }),
        prisma.parent.count({ where: { campeur: { semaineId: s.id }, compteActif: true } }),
        prisma.photo.count({ where: { tags: { some: { campeur: { semaineId: s.id } } } } }),
      ]);
      return { ...s, nbCampeurs, nbConfirmes, nbPartiels, nbParents, nbParentsActifs, nbPhotos };
    }));

    // Activité récente — 10 dernières photos
    const activite = await prisma.photo.findMany({
      take: 10,
      orderBy: { uploadedAt: 'desc' },
      select: {
        id: true, statut: true, uploadedAt: true, approuveAt: true,
        uploadedBy: { select: { prenom: true, nom: true } },
        approuvePar: { select: { prenom: true, nom: true } },
        _count: { select: { tags: true } },
      },
    });

    // Santé système
    const smtpConfigure = Boolean(process.env.SMTP_USER) && !process.env.SMTP_USER.includes('changeme');
    let disque = null;
    try {
      const st = await fs.promises.statfs(process.env.PHOTOS_PATH || '/data/photos');
      disque = {
        libreGo: Math.round((st.bavail * st.bsize) / 1e9 * 10) / 10,
        totalGo: Math.round((st.blocks * st.bsize) / 1e9 * 10) / 10,
      };
    } catch { /* statfs indisponible — on n'affiche rien */ }

    res.json({
      totaux: {
        photos: totalPhotos, pending: pendingPhotos, approved: approvedPhotos, rejected: rejectedPhotos,
        campeurs: totalCampeurs, parents: totalParents, parentsActifs,
      },
      semaines: parSemaine,
      activite,
      sante: { compreface: await compreface.ping(), smtp: smtpConfigure, disque },
    });
  } catch (err) {
    console.error('dashboard error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Semaines
// ---------------------------------------------------------------------------

function validerSemaine(body) {
  const { nom, dateDebut, dateFin } = body;
  if (!isNonEmptyString(nom)) return 'Le nom de la semaine est requis.';
  if (!isValidDate(dateDebut) || !isValidDate(dateFin)) return 'Dates de début et de fin requises.';
  if (new Date(dateFin) < new Date(dateDebut)) return 'La date de fin doit être après la date de début.';
  return null;
}

// GET /api/admin/semaines — avec compte de campeurs
router.get('/semaines', ...adminOnly, async (req, res) => {
  try {
    const semaines = await prisma.semaine.findMany({
      orderBy: { dateDebut: 'asc' },
      include: { _count: { select: { campeurs: true } } },
    });
    res.json(semaines);
  } catch (err) {
    console.error('semaines GET error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/semaines  { nom, dateDebut, dateFin }
router.post('/semaines', ...adminOnly, async (req, res) => {
  try {
    const erreur = validerSemaine(req.body);
    if (erreur) return res.status(400).json({ error: erreur });
    const { nom, dateDebut, dateFin } = req.body;
    const semaine = await prisma.semaine.create({
      data: { nom: nom.trim(), dateDebut: new Date(dateDebut), dateFin: new Date(dateFin) },
    });
    res.status(201).json(semaine);
  } catch (err) {
    console.error('create semaine error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// PUT /api/admin/semaines/:id  { nom, dateDebut, dateFin }
router.put('/semaines/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const erreur = validerSemaine(req.body);
    if (erreur) return res.status(400).json({ error: erreur });
    const { nom, dateDebut, dateFin } = req.body;
    const semaine = await prisma.semaine.update({
      where: { id: Number(req.params.id) },
      data: { nom: nom.trim(), dateDebut: new Date(dateDebut), dateFin: new Date(dateFin) },
    });
    res.json(semaine);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Semaine introuvable' });
    console.error('update semaine error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// DELETE /api/admin/semaines/:id — refusé si des campeurs y sont rattachés
router.delete('/semaines/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const id = Number(req.params.id);
    const nbCampeurs = await prisma.campeur.count({ where: { semaineId: id } });
    if (nbCampeurs > 0) {
      return res.status(409).json({ error: `Impossible : ${nbCampeurs} campeur(s) rattaché(s) à cette semaine. Supprimez-les d'abord.` });
    }
    await prisma.semaine.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Semaine introuvable' });
    console.error('delete semaine error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Import CSV
// ---------------------------------------------------------------------------

// POST /api/admin/import-xlsx  (multipart: file=xlsx CampBrain) body: semaineId, commit
// commit absent/false = APERÇU (aucune écriture, aucun courriel). commit=true = import réel.
// Déduplique les campeurs (prénom+nom+semaine) et n'envoie un lien qu'aux courriels NOUVEAUX
// (un parent multi-semaines / multi-enfants n'est jamais réinvité).
router.post('/import-xlsx', ...adminOnly, upload.dataFile.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    if (!isId(req.body.semaineId)) return res.status(400).json({ error: 'Sélectionnez une semaine.' });
    const semaineId = Number(req.body.semaineId);
    const semaine = await prisma.semaine.findUnique({ where: { id: semaineId } });
    if (!semaine) return res.status(404).json({ error: 'Semaine introuvable.' });
    const commit = req.body.commit === 'true' || req.body.commit === true;

    let rows;
    try { rows = await parseCamperXlsx(req.file.buffer); }
    catch (e) { return res.status(400).json({ error: e.message }); }

    const tous = await prisma.parent.findMany({ select: { email: true } });
    const emailsConnus = new Set(tous.map((p) => p.email.toLowerCase()));

    const rapport = {
      semaine: semaine.nom, commit, total: rows.length,
      campeursCrees: 0, campeursExistants: 0, parentsLies: 0, nouveauxParents: 0, sansParent: 0, ignorees: [],
    };
    const vusCampeurs = new Set();

    for (const row of rows) {
      if (!row.prenom || !row.nom) { rapport.ignorees.push({ ligne: row.ligne, raison: 'prénom ou nom manquant' }); continue; }
      const cle = `${row.prenom.toLowerCase()}|${row.nom.toLowerCase()}`;
      if (vusCampeurs.has(cle)) continue; // doublon intra-fichier
      vusCampeurs.add(cle);
      if (!row.parents.length) rapport.sansParent++;

      let campeur = await prisma.campeur.findFirst({ where: { prenom: row.prenom, nom: row.nom, semaineId } });
      if (campeur) rapport.campeursExistants++;
      else {
        rapport.campeursCrees++;
        if (commit) campeur = await prisma.campeur.create({ data: { prenom: row.prenom, nom: row.nom, semaineId } });
      }

      for (const par of row.parents) {
        const dejaLie = campeur ? await prisma.parent.findFirst({ where: { email: par.email, campeurId: campeur.id } }) : null;
        if (dejaLie) continue;
        rapport.parentsLies++;
        const estNouvel = !emailsConnus.has(par.email);
        if (commit && campeur) {
          await prisma.parent.create({ data: { email: par.email, prenom: par.prenom || '', nom: row.nom, campeurId: campeur.id } });
        }
        if (estNouvel) { emailsConnus.add(par.email); rapport.nouveauxParents++; }
      }
    }

    // L'import N'ENVOIE PAS d'invitation : les liens d'accès sont envoyés
    // séparément depuis l'onglet Parents (individuel ou « invitations en attente »).
    res.json(rapport);
  } catch (err) {
    console.error('import-xlsx error:', err);
    res.status(500).json({ error: 'Erreur serveur — vérifiez le fichier.' });
  }
});

// POST /api/admin/import-csv  (multipart, champ: file)
// Rapport détaillé : créés, doublons, lignes ignorées avec raison
router.post('/import-csv', ...adminOnly, upload.dataFile.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const rows = parse(req.file.buffer, { columns: true, skip_empty_lines: true, trim: true });

    let created = 0;
    let doublons = 0;
    const ignorees = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const ligne = i + 2; // 1-based + ligne d'en-tête

      if (!isNonEmptyString(row.prenom_enfant) || !isNonEmptyString(row.nom_enfant)) {
        ignorees.push({ ligne, raison: 'prenom_enfant ou nom_enfant manquant' });
        continue;
      }
      if (!isEmail(row.email_parent)) {
        ignorees.push({ ligne, raison: `email_parent invalide (« ${row.email_parent || ''} »)` });
        continue;
      }

      const semaine = await prisma.semaine.findFirst({ where: { nom: row.semaine } });
      if (!semaine) {
        ignorees.push({ ligne, raison: `semaine « ${row.semaine || ''} » introuvable` });
        continue;
      }

      let campeur = await prisma.campeur.findFirst({
        where: { prenom: row.prenom_enfant, nom: row.nom_enfant, semaineId: semaine.id },
      });
      if (!campeur) {
        campeur = await prisma.campeur.create({
          data: { prenom: row.prenom_enfant, nom: row.nom_enfant, semaineId: semaine.id },
        });
      }

      const exists = await prisma.parent.findFirst({
        where: { email: row.email_parent, campeurId: campeur.id },
      });
      if (exists) {
        doublons++;
        continue;
      }

      const parent = await prisma.parent.create({
        data: {
          email: row.email_parent,
          prenom: row.prenom_parent || '',
          nom: row.nom_enfant,
          campeurId: campeur.id,
        },
      });
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const { jeton, tokenHash } = genererJeton();
      const link = await prisma.magicLink.create({ data: { parentId: parent.id, expiresAt, tokenHash } });
      try { await sendInvitation(parent.email, jeton); }
      catch (e) { await prisma.magicLink.delete({ where: { id: link.id } }).catch(() => {}); }
      created++;
    }

    res.json({ total: rows.length, created, doublons, ignorees });
  } catch (err) {
    console.error('import-csv error:', err);
    res.status(500).json({ error: 'Erreur serveur — vérifiez le format du CSV.' });
  }
});

// ---------------------------------------------------------------------------
// Employés
// ---------------------------------------------------------------------------

// GET /api/admin/employes — sans hash de mot de passe
router.get('/employes', ...adminOnly, async (req, res) => {
  try {
    const employes = await prisma.employe.findMany({
      select: {
        id: true, email: true, prenom: true, nom: true, role: true, createdAt: true,
        _count: { select: { photosUploaded: true, photosApproved: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json(employes);
  } catch (err) {
    console.error('employes GET error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/employes  { email, prenom, nom, role, password }
router.post('/employes', ...adminOnly, async (req, res) => {
  try {
    const { email, prenom, nom, role, password } = req.body;
    if (!isEmail(email)) return res.status(400).json({ error: 'Email invalide.' });
    if (!isNonEmptyString(prenom) || !isNonEmptyString(nom)) return res.status(400).json({ error: 'Prénom et nom requis.' });
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rôle invalide.' });
    if (!isNonEmptyString(password) || password.length < 8) return res.status(400).json({ error: 'Mot de passe : 8 caractères minimum.' });

    const passwordHash = await bcrypt.hash(password, 12);
    const employe = await prisma.employe.create({
      data: { email: email.trim().toLowerCase(), prenom: prenom.trim(), nom: nom.trim(), role, passwordHash },
    });
    res.status(201).json({ id: employe.id, email: employe.email, role: employe.role });
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'Un employé avec cet email existe déjà.' });
    console.error('create employe error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// PUT /api/admin/employes/:id  { prenom?, nom?, role?, password? }
router.put('/employes/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const id = Number(req.params.id);
    const { prenom, nom, role, password } = req.body;

    const data = {};
    if (prenom !== undefined) {
      if (!isNonEmptyString(prenom)) return res.status(400).json({ error: 'Prénom invalide.' });
      data.prenom = prenom.trim();
    }
    if (nom !== undefined) {
      if (!isNonEmptyString(nom)) return res.status(400).json({ error: 'Nom invalide.' });
      data.nom = nom.trim();
    }
    if (role !== undefined) {
      if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rôle invalide.' });
      // Garde-fou : ne pas retirer le dernier ADMIN
      const cible = await prisma.employe.findUnique({ where: { id } });
      if (!cible) return res.status(404).json({ error: 'Employé introuvable' });
      if (cible.role === 'ADMIN' && role !== 'ADMIN') {
        const nbAdmins = await prisma.employe.count({ where: { role: 'ADMIN' } });
        if (nbAdmins <= 1) return res.status(409).json({ error: "Impossible : c'est le dernier compte ADMIN." });
      }
      data.role = role;
    }
    if (password !== undefined) {
      if (!isNonEmptyString(password) || password.length < 8) return res.status(400).json({ error: 'Mot de passe : 8 caractères minimum.' });
      data.passwordHash = await bcrypt.hash(password, 12);
    }
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Aucun champ à mettre à jour.' });
    // Rôle ou mot de passe modifié : les sessions ouvertes de cet employé sont fermées.
    if (data.role !== undefined || data.passwordHash !== undefined) data.tokenVersion = { increment: 1 };

    const employe = await prisma.employe.update({ where: { id }, data });
    res.json({ id: employe.id, email: employe.email, prenom: employe.prenom, nom: employe.nom, role: employe.role });
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Employé introuvable' });
    console.error('update employe error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// DELETE /api/admin/employes/:id — guards : pas soi-même, pas le dernier admin, pas si photos liées
router.delete('/employes/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const id = Number(req.params.id);

    if (id === req.user.id) return res.status(409).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });

    const cible = await prisma.employe.findUnique({
      where: { id },
      include: { _count: { select: { photosUploaded: true, photosApproved: true } } },
    });
    if (!cible) return res.status(404).json({ error: 'Employé introuvable' });

    if (cible.role === 'ADMIN') {
      const nbAdmins = await prisma.employe.count({ where: { role: 'ADMIN' } });
      if (nbAdmins <= 1) return res.status(409).json({ error: "Impossible : c'est le dernier compte ADMIN." });
    }
    const nbPhotos = cible._count.photosUploaded + cible._count.photosApproved;
    if (nbPhotos > 0) {
      return res.status(409).json({ error: `Impossible : ${nbPhotos} photo(s) liée(s) à ce compte (historique d'upload/approbation).` });
    }

    // Purger les liens de réinitialisation (FK RESTRICT) avant de supprimer le compte.
    await prisma.$transaction([
      prisma.passwordReset.deleteMany({ where: { employeId: id } }),
      prisma.employe.delete({ where: { id } }),
    ]);
    res.json({ ok: true });
  } catch (err) {
    console.error('delete employe error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Parents
// ---------------------------------------------------------------------------

// GET /api/admin/parents — liste avec campeur + semaine + statut d'invitation
router.get('/parents', ...adminOnly, async (req, res) => {
  try {
    const parents = await prisma.parent.findMany({
      include: { campeur: { include: { semaine: true } }, _count: { select: { magicLinks: true } } },
      orderBy: { createdAt: 'asc' },
    });
    // invite = ce parent (ou un homonyme par courriel) a déjà reçu un lien
    const invitParEmail = new Set(parents.filter((p) => p._count.magicLinks > 0).map((p) => p.email));
    res.json(parents.map((p) => ({ ...p, invite: invitParEmail.has(p.email) })));
  } catch (err) {
    console.error('parents GET error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/parents/invite-pending — envoie une invitation à chaque COURRIEL
// jamais invité (et pas encore actif). Un seul envoi par courriel.
router.post('/parents/invite-pending', ...adminOnly, async (req, res) => {
  try {
    const parents = await prisma.parent.findMany({ include: { _count: { select: { magicLinks: true } } } });
    const parEmail = new Map(); // email -> { parentId, invite, actif }
    for (const p of parents) {
      const e = parEmail.get(p.email) || { parentId: p.id, invite: false, actif: false };
      if (p._count.magicLinks > 0) e.invite = true;
      if (p.compteActif) e.actif = true;
      parEmail.set(p.email, e);
    }
    let envoyees = 0, echecs = 0;
    for (const [email, info] of parEmail) {
      if (info.invite || info.actif) continue; // déjà invité ou déjà connecté
      const { jeton, tokenHash } = genererJeton();
      const link = await prisma.magicLink.create({ data: { parentId: info.parentId, expiresAt: new Date(Date.now() + LIEN_ACCUEIL_TTL_MS), tokenHash } });
      try { await sendInvitation(email, jeton); envoyees++; }
      catch (e) {
        echecs++; console.error('invite-pending SMTP:', e.message);
        // Rollback : sans courriel envoyé, on retire le lien pour que le parent
        // reste « à inviter » (sinon il serait marqué « invité » sans jamais rien recevoir).
        await prisma.magicLink.delete({ where: { id: link.id } }).catch(() => {});
      }
    }
    res.json({ ok: true, envoyees, echecs });
  } catch (err) {
    console.error('invite-pending error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/parents/:id/resend-link — renvoyer un lien magique
router.post('/parents/:id/resend-link', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const parent = await prisma.parent.findUnique({ where: { id: Number(req.params.id) } });
    if (!parent) return res.status(404).json({ error: 'Parent introuvable' });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const { jeton, tokenHash } = genererJeton();
    const link = await prisma.magicLink.create({ data: { parentId: parent.id, expiresAt, tokenHash } });
    try {
      await sendInvitation(parent.email, jeton);
    } catch (err) {
      console.error('resend-link SMTP error:', err.message);
      await prisma.magicLink.delete({ where: { id: link.id } }).catch(() => {});
      return res.status(502).json({ error: 'Courriel non envoyé — SMTP non configuré ? Aucun lien créé.' });
    }
    res.json({ ok: true, message: `Lien envoyé à ${parent.email}.` });
  } catch (err) {
    console.error('resend-link error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// DELETE /api/admin/parents/:id — cascade manuelle (liens, push, notifications)
router.delete('/parents/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const id = Number(req.params.id);
    const parent = await prisma.parent.findUnique({ where: { id } });
    if (!parent) return res.status(404).json({ error: 'Parent introuvable' });

    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { parentId: id } }),
      prisma.pushSubscription.deleteMany({ where: { parentId: id } }),
      prisma.magicLink.deleteMany({ where: { parentId: id } }),
      prisma.parent.delete({ where: { id } }),
    ]);
    res.json({ ok: true });
  } catch (err) {
    console.error('delete parent error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Campeurs
// ---------------------------------------------------------------------------

// POST /api/admin/campeurs  { prenom, nom, semaineId, parents: [{ prenom, email }] }
// Ajout manuel d'un enfant. Déduplique le campeur (prénom+nom+semaine) et les parents
// (email+campeur) ; n'envoie un lien d'accueil qu'aux courriels nouveaux au système.
router.post('/campeurs', ...adminOnly, async (req, res) => {
  try {
    const { prenom, nom, semaineId, parents } = req.body;
    if (!isNonEmptyString(prenom) || !isNonEmptyString(nom)) return res.status(400).json({ error: 'Prénom et nom de l’enfant requis.' });
    if (!isId(semaineId)) return res.status(400).json({ error: 'Semaine requise.' });
    const semaine = await prisma.semaine.findUnique({ where: { id: Number(semaineId) } });
    if (!semaine) return res.status(404).json({ error: 'Semaine introuvable.' });

    let campeur = await prisma.campeur.findFirst({ where: { prenom: prenom.trim(), nom: nom.trim(), semaineId: Number(semaineId) } });
    const dejaExistant = !!campeur;
    if (!campeur) campeur = await prisma.campeur.create({ data: { prenom: prenom.trim(), nom: nom.trim(), semaineId: Number(semaineId) } });

    // Pas d'invitation ici non plus : envoyée séparément depuis l'onglet Parents.
    let parentsCrees = 0;
    for (const par of (Array.isArray(parents) ? parents : [])) {
      const email = String(par.email || '').trim().toLowerCase();
      if (!isEmail(email)) continue;
      const lie = await prisma.parent.findFirst({ where: { email, campeurId: campeur.id } });
      if (lie) continue;
      await prisma.parent.create({ data: { email, prenom: (par.prenom || '').trim(), nom: nom.trim(), campeurId: campeur.id } });
      parentsCrees++;
    }
    res.status(201).json({ ok: true, campeurId: campeur.id, dejaExistant, parentsCrees });
  } catch (err) {
    console.error('create campeur error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// PUT /api/admin/campeurs/:id — corriger le prénom/nom d'un enfant.
router.put('/campeurs/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const { prenom, nom } = req.body;
    if (!isNonEmptyString(prenom) || !isNonEmptyString(nom)) return res.status(400).json({ error: 'Prénom et nom requis.' });
    const campeur = await prisma.campeur.update({
      where: { id: Number(req.params.id) },
      data: { prenom: prenom.trim(), nom: nom.trim() },
    });
    res.json(campeur);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Campeur introuvable' });
    console.error('rename campeur error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// DELETE /api/admin/campeurs/:id — cascade manuelle complète (tags, profils, parents et leurs données)
router.delete('/campeurs/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const id = Number(req.params.id);
    const campeur = await prisma.campeur.findUnique({ where: { id } });
    if (!campeur) return res.status(404).json({ error: 'Campeur introuvable' });

    // Fichiers de référence biométriques (photo parent / selfie) à supprimer du disque
    // APRÈS la transaction (Loi 25 : ne pas laisser de données biométriques résiduelles).
    const profils = await prisma.faceProfile.findMany({ where: { campeurId: id }, select: { fichierPath: true } });

    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { parent: { campeurId: id } } }),
      prisma.pushSubscription.deleteMany({ where: { parent: { campeurId: id } } }),
      prisma.magicLink.deleteMany({ where: { parent: { campeurId: id } } }),
      prisma.parent.deleteMany({ where: { campeurId: id } }),
      prisma.photoTag.deleteMany({ where: { campeurId: id } }),
      prisma.faceProfile.deleteMany({ where: { campeurId: id } }),
      prisma.campeur.delete({ where: { id } }),
    ]);

    for (const p of profils) {
      if (p.fichierPath) fs.promises.unlink(p.fichierPath).catch(() => {});
    }

    // Nettoyage CompreFace (best effort — la DB reste cohérente même si ça échoue)
    if (campeur.compreFaceSubjectId) {
      compreface.supprimerSujet(campeur.compreFaceSubjectId).catch(() => {});
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('delete campeur error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Enrôlement CompreFace en masse (à partir des photos de référence déjà reçues)
// ---------------------------------------------------------------------------

// POST /api/admin/enroll-campeurs { semaineId?, commit }
// Pousse les photos de référence (FaceProfile) déjà reçues vers CompreFace, pour les
// campeurs ÉLIGIBLES : ≥1 photo de référence, ≥1 parent ayant consenti (Loi 25), pas
// déjà enrôlés. commit absent/false → APERÇU (aucun appel CompreFace, aucune écriture).
router.post('/enroll-campeurs', ...adminOnly, async (req, res) => {
  try {
    const parseSemaine = () => {
      if (req.body.semaineId === undefined || req.body.semaineId === null || req.body.semaineId === '') return { ok: true, id: null };
      if (!isId(req.body.semaineId)) return { ok: false };
      return { ok: true, id: Number(req.body.semaineId) };
    };

    // Mode "reprocess" : relance la reco sur les photos PENDING. Appelé UNE fois par le
    // client après tous les lots (évite de le refaire à chaque lot). Le worker ne
    // retraitera que des sujets au consentement actif (défense en profondeur).
    if (req.body.reprocess === true) {
      const s = parseSemaine();
      if (!s.ok) return res.status(400).json({ error: 'Semaine invalide.' });
      const wherePending = { statut: 'PENDING' };
      if (s.id) wherePending.semaineId = s.id;
      const retraitees = (await prisma.photo.updateMany({ where: wherePending, data: { iaTraitee: false } })).count;
      return res.json({ ok: true, retraitees });
    }

    const s = parseSemaine();
    if (!s.ok) return res.status(400).json({ error: 'Semaine invalide.' });
    const where = s.id ? { semaineId: s.id } : {};

    const campeurs = await prisma.campeur.findMany({
      where,
      include: { faceProfiles: true, parents: { select: { consentementBiometrie: true } } },
    });

    const aConsentement = c => c.parents.some(p => p.consentementBiometrie);
    let eligibles          = campeurs.filter(c => !c.compreFaceSubjectId && c.faceProfiles.length > 0 && aConsentement(c));
    const sansConsentement = campeurs.filter(c => !c.compreFaceSubjectId && c.faceProfiles.length > 0 && !aConsentement(c));
    const sansPhoto        = campeurs.filter(c => !c.compreFaceSubjectId && c.faceProfiles.length === 0 && aConsentement(c));
    const dejaEnroles      = campeurs.filter(c => c.compreFaceSubjectId);

    const apercu = {
      enrolables: eligibles.length,
      imagesAEnvoyer: eligibles.reduce((n, c) => n + c.faceProfiles.length, 0),
      dejaEnroles: dejaEnroles.length,
      sansConsentement: sansConsentement.length,
      sansPhoto: sansPhoto.length,
      eligibleIds: eligibles.map(c => c.id),
    };

    if (req.body.commit !== true && req.body.commit !== 'true') {
      return res.json({ apercu });
    }

    // Lot restreint (traitement client par petits paquets pour rester sous la limite
    // ~100 s de Cloudflare) : n'enrôler que les campeurIds demandés, toujours parmi les
    // éligibles re-validés ci-dessus (consentement + photo garantis côté serveur).
    if (Array.isArray(req.body.campeurIds)) {
      const set = new Set(req.body.campeurIds.map(Number));
      eligibles = eligibles.filter(c => set.has(c.id));
    }

    // CompreFace doit être joignable, sinon on n'entame pas ce lot.
    const etat = await compreface.ping();
    if (etat !== 'ok') {
      return res.status(503).json({ error: `CompreFace ${etat} — enrôlement impossible pour le moment.` });
    }

    let enroles = 0, imagesAjoutees = 0;
    const erreurs = [];
    for (const c of eligibles) {
      const subject = `campeur-${c.id}`;
      try {
        // Repartir d'un sujet PROPRE → réexécution idempotente (pas de doublons d'images
        // si un lot est relancé après une coupure en plein milieu).
        await compreface.supprimerSujet(subject).catch(() => {});
        await compreface.creerSujet(subject).catch(() => {});
        let nb = 0;
        for (const fp of c.faceProfiles) {
          if (!fp.fichierPath || !fs.existsSync(fp.fichierPath)) continue;
          // Une image sans visage détectable est refusée (400) : on l'ignore et on continue.
          try { await compreface.ajouterImage(subject, fp.fichierPath); nb++; } catch (e) { /* skip */ }
        }
        if (nb === 0) {
          await compreface.supprimerSujet(subject).catch(() => {});
          erreurs.push({ id: c.id, nom: `${c.prenom} ${c.nom}`, raison: 'aucune photo exploitable (visage non détecté)' });
          continue;
        }
        await prisma.campeur.update({
          where: { id: c.id },
          data: { compreFaceSubjectId: subject, statut: nb >= 2 ? 'CONFIRME' : 'PARTIEL' },
        });
        enroles++;
        imagesAjoutees += nb;
      } catch (e) {
        erreurs.push({ id: c.id, nom: `${c.prenom} ${c.nom}`, raison: e.message || 'erreur CompreFace' });
      }
    }

    res.json({ ok: true, enroles, imagesAjoutees, erreurs });
  } catch (err) {
    console.error('enroll-campeurs error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Gestion des photos (correction d'erreurs : réassignation de semaine, suppression)
// ---------------------------------------------------------------------------

// Valide un tableau d'ids (entiers positifs), non vide, plafonné.
function parseIds(body) {
  if (!Array.isArray(body?.ids)) return null;
  const ids = body.ids.map(Number).filter(n => Number.isInteger(n) && n > 0);
  if (!ids.length || ids.length > 500) return null;
  return [...new Set(ids)];
}

// GET /api/admin/photos?semaineId=<id|none>&statut=<PENDING|APPROVED|REJECTED>
// Liste les photos pour la gestion admin (filtrable par semaine et statut).
router.get('/photos', ...adminOnly, async (req, res) => {
  try {
    const where = {};
    if (req.query.semaineId === 'none') where.semaineId = null;
    else if (req.query.semaineId && isId(req.query.semaineId)) where.semaineId = Number(req.query.semaineId);
    if (['PENDING', 'APPROVED', 'REJECTED'].includes(req.query.statut)) where.statut = req.query.statut;

    const [photos, total] = await Promise.all([
      prisma.photo.findMany({
        where,
        include: {
          semaine: { select: { id: true, nom: true } },
          tags: { include: { campeur: { select: { prenom: true, nom: true } } } },
        },
        orderBy: { uploadedAt: 'desc' },
        take: 500,
      }),
      prisma.photo.count({ where }),
    ]);
    res.json({ photos, total, tronque: total > photos.length });
  } catch (err) {
    console.error('admin photos list error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/admin/photos/:id — détail d'une photo (visages + tags) pour l'éditeur d'identification.
router.get('/photos/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const photo = await prisma.photo.findUnique({
      where: { id: Number(req.params.id) },
      include: {
        semaine: { select: { id: true, nom: true } },
        tags: { include: { campeur: { select: { id: true, prenom: true, nom: true } } } },
        visages: { include: { campeur: { select: { id: true, prenom: true, nom: true } } } },
      },
    });
    if (!photo) return res.status(404).json({ error: 'Photo introuvable' });
    res.json(photo);
  } catch (err) {
    console.error('admin photo detail error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/photos/reassign { ids:[], semaineId } — réassigne des photos à une semaine.
// Les photos encore PENDING repassent par la reconnaissance faciale de la NOUVELLE semaine
// (iaTraitee remis à false + tags IA effacés). Les photos approuvées gardent leurs tags humains.
router.post('/photos/reassign', ...adminOnly, async (req, res) => {
  try {
    const ids = parseIds(req.body);
    if (!ids) return res.status(400).json({ error: 'Liste de photos invalide.' });
    if (!isId(req.body.semaineId)) return res.status(400).json({ error: 'Semaine invalide.' });
    const semaineId = Number(req.body.semaineId);
    const semaine = await prisma.semaine.findUnique({ where: { id: semaineId } });
    if (!semaine) return res.status(404).json({ error: 'Semaine introuvable.' });

    await prisma.photo.updateMany({ where: { id: { in: ids } }, data: { semaineId } });

    // Photos PENDING : on relance la reconnaissance sur la nouvelle semaine.
    const pending = await prisma.photo.findMany({
      where: { id: { in: ids }, statut: 'PENDING' },
      select: { id: true },
    });
    const pendingIds = pending.map(p => p.id);
    if (pendingIds.length) {
      await prisma.$transaction([
        prisma.visage.deleteMany({ where: { photoId: { in: pendingIds }, confirme: false } }),
        prisma.photoTag.deleteMany({ where: { photoId: { in: pendingIds }, confirmeParHumain: false } }),
        prisma.photo.updateMany({ where: { id: { in: pendingIds } }, data: { iaTraitee: false } }),
      ]);
    }
    res.json({ ok: true, reassignees: ids.length, retraitees: pendingIds.length });
  } catch (err) {
    console.error('admin photos reassign error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/photos/delete { ids:[] } — supprime définitivement des photos
// (tags + notifications en cascade, puis fichiers original + miniature).
router.post('/photos/delete', ...adminOnly, async (req, res) => {
  try {
    const ids = parseIds(req.body);
    if (!ids) return res.status(400).json({ error: 'Liste de photos invalide.' });

    const photos = await prisma.photo.findMany({
      where: { id: { in: ids } },
      select: { id: true, fichierPath: true, thumbnailPath: true },
    });
    if (!photos.length) return res.status(404).json({ error: 'Aucune photo trouvée.' });

    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { photoId: { in: ids } } }),
      prisma.photoTag.deleteMany({ where: { photoId: { in: ids } } }),
      prisma.visage.deleteMany({ where: { photoId: { in: ids } } }),
      prisma.photo.deleteMany({ where: { id: { in: ids } } }),
    ]);

    // Suppression des fichiers (best effort — la DB est déjà cohérente) :
    // original + miniature + dérivé « medium » généré à la volée (même nom de fichier).
    const mediumDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'medium');
    for (const p of photos) {
      if (p.fichierPath) {
        fs.promises.unlink(p.fichierPath).catch(() => {});
        fs.promises.unlink(path.join(mediumDir, path.basename(p.fichierPath))).catch(() => {});
      }
      if (p.thumbnailPath) fs.promises.unlink(p.thumbnailPath).catch(() => {});
    }
    res.json({ ok: true, supprimees: photos.length });
  } catch (err) {
    console.error('admin photos delete error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

module.exports = router;
