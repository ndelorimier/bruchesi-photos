const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const prisma = require('../db');
const { requireAuth, requireRole, genererJeton } = require('../middleware/auth');
const { isNonEmptyString, isEmail, isValidDate, isId } = require('../middleware/validate');
const { sendInvitation } = require('../services/email');
const compreface = require('../services/compreface');
const upload = require('../middleware/upload');
const { parseCamperXlsx } = require('../services/camperImport');
const { journaliser } = require('../services/audit');
const { lancerInvitations, lireTache, SEUIL_ARRIERE_PLAN } = require('../services/invitations');
const { demanderSuppressionGabarit } = require('../services/gabarits');
const faceQueue = require('../services/faceQueue');

const adminOnly = [requireAuth, requireRole('ADMIN')];
const ROLES = ['PHOTOGRAPHE', 'APPROBATEUR', 'ADMIN'];
const DEUX_JOURS_MS = 2 * 24 * 60 * 60 * 1000;

// Trace d'audit d'une action faite par l'employé connecté. Ne lève jamais.
const tracer = (req, action, cibleType, cibleId, detail) =>
  journaliser({ acteurType: 'EMPLOYE', acteurId: req.user.id, action, cibleType, cibleId, detail });

// Pagination FACULTATIVE : active seulement si le client envoie `page` ou `limite`.
// Retourne null sinon (la route garde alors sa réponse d'origine).
function lirePagination(query, { defaut = 100, max = 200 } = {}) {
  if (query.page === undefined && query.limite === undefined) return null;
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limite = Math.min(max, Math.max(1, parseInt(query.limite, 10) || defaut));
  return { page, limite, skip: (page - 1) * limite };
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

// Date de la dernière sauvegarde réussie : fichier témoin écrit par scripts/backup.sh
// (une ligne, date ISO UTC). null si le fichier est absent ou illisible.
async function lireDerniereSauvegarde() {
  try {
    const fichier = path.join(process.env.BACKUP_DIR || '/backups', 'LAST_SUCCESS');
    const date = new Date((await fs.promises.readFile(fichier, 'utf8')).trim());
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  } catch {
    return null;
  }
}

// État de la file de reconnaissance : { enAttente, enErreur }, null si illisible.
async function lireFileIa() {
  try {
    return await faceQueue.etatFile();
  } catch {
    return null;
  }
}

async function lireDisque() {
  try {
    const st = await fs.promises.statfs(process.env.PHOTOS_PATH || '/data/photos');
    return {
      libreGo: Math.round((st.bavail * st.bsize) / 1e9 * 10) / 10,
      totalGo: Math.round((st.blocks * st.bsize) / 1e9 * 10) / 10,
    };
  } catch {
    return null; // statfs indisponible — on n'affiche rien
  }
}

// GET /api/admin/dashboard — stats globales, par semaine, activité récente, santé.
// Requêtes regroupées : les comptes par statut, par semaine et par parent sont
// calculés à partir de trois lectures agrégées au lieu d'une série de `count`.
router.get('/dashboard', ...adminOnly, async (req, res) => {
  try {
    const maintenant = new Date();
    const [photosParStatut, campeurs, parentsParCampeur, semaines, activite,
           photosEnErreurIa, signalementsOuverts, campeursSansPhotoRecente,
           etatCompreface, disque, derniereSauvegarde, fileIa] = await Promise.all([
      prisma.photo.groupBy({ by: ['statut'], _count: { _all: true } }),
      prisma.campeur.findMany({ select: { id: true, semaineId: true, statut: true } }),
      prisma.parent.groupBy({ by: ['campeurId', 'compteActif'], _count: { _all: true } }),
      prisma.semaine.findMany({ orderBy: { dateDebut: 'asc' } }),
      // Activité récente — 10 dernières photos
      prisma.photo.findMany({
        take: 10,
        orderBy: { uploadedAt: 'desc' },
        select: {
          id: true, statut: true, uploadedAt: true, approuveAt: true,
          uploadedBy: { select: { prenom: true, nom: true } },
          approuvePar: { select: { prenom: true, nom: true } },
          _count: { select: { tags: true } },
        },
      }),
      prisma.photo.count({ where: { iaErreur: { not: null } } }),
      prisma.signalement.count({ where: { statut: 'OUVERT' } }),
      // Campeurs d'une semaine EN COURS sans aucune photo approuvée dans les 2 derniers jours.
      prisma.campeur.count({
        where: {
          semaine: { dateDebut: { lte: maintenant }, dateFin: { gte: maintenant } },
          photoTags: { none: { photo: { statut: 'APPROVED', approuveAt: { gte: new Date(maintenant.getTime() - DEUX_JOURS_MS) } } } },
        },
      }),
      compreface.ping(),
      lireDisque(),
      lireDerniereSauvegarde(),
      lireFileIa(),
    ]);

    // Photos distinctes par semaine (au moins un campeur de la semaine étiqueté) :
    // un `count` par semaine, lancés ensemble. Pas d'agrégat Prisma équivalent.
    const photosParSemaine = await Promise.all(semaines.map((s) =>
      prisma.photo.count({ where: { tags: { some: { campeur: { semaineId: s.id } } } } })));

    const nbPhotosStatut = (statut) => photosParStatut.find((g) => g.statut === statut)?._count._all || 0;
    const totalPhotos = photosParStatut.reduce((n, g) => n + g._count._all, 0);

    const vide = () => ({ nbCampeurs: 0, nbConfirmes: 0, nbPartiels: 0, nbParents: 0, nbParentsActifs: 0 });
    const stats = new Map(semaines.map((s) => [s.id, vide()]));
    const semaineDuCampeur = new Map();
    for (const c of campeurs) {
      semaineDuCampeur.set(c.id, c.semaineId);
      const st = stats.get(c.semaineId);
      if (!st) continue;
      st.nbCampeurs++;
      if (c.statut === 'CONFIRME') st.nbConfirmes++;
      if (c.statut === 'PARTIEL') st.nbPartiels++;
    }
    let totalParents = 0, parentsActifs = 0;
    for (const g of parentsParCampeur) {
      const n = g._count._all;
      totalParents += n;
      if (g.compteActif) parentsActifs += n;
      const st = stats.get(semaineDuCampeur.get(g.campeurId));
      if (!st) continue;
      st.nbParents += n;
      if (g.compteActif) st.nbParentsActifs += n;
    }
    const parSemaine = semaines.map((s, i) => ({ ...s, ...stats.get(s.id), nbPhotos: photosParSemaine[i] }));

    const smtpConfigure = Boolean(process.env.SMTP_USER) && !process.env.SMTP_USER.includes('changeme');

    res.json({
      totaux: {
        photos: totalPhotos, pending: nbPhotosStatut('PENDING'), approved: nbPhotosStatut('APPROVED'), rejected: nbPhotosStatut('REJECTED'),
        campeurs: campeurs.length, parents: totalParents, parentsActifs,
      },
      semaines: parSemaine,
      activite,
      sante: { compreface: etatCompreface, smtp: smtpConfigure, disque },
      // Ajouts (vague 2) — l'ancienne interface les ignore.
      photosEnErreurIa,
      signalementsOuverts,
      campeursSansPhotoRecente,
      derniereSauvegarde,
      fileIa,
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
// Import (fichier CampBrain .xlsx)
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

    if (commit) {
      await tracer(req, 'IMPORT_CAMPEURS', 'Semaine', semaineId, {
        lignes: rapport.total, campeursCrees: rapport.campeursCrees, campeursExistants: rapport.campeursExistants,
        parentsLies: rapport.parentsLies, nouveauxParents: rapport.nouveauxParents, ignorees: rapport.ignorees.length,
      });
    }

    // L'import N'ENVOIE PAS d'invitation : les liens d'accès sont envoyés
    // séparément depuis l'onglet Parents (individuel ou « invitations en attente »).
    res.json(rapport);
  } catch (err) {
    console.error('import-xlsx error:', err);
    res.status(500).json({ error: 'Erreur serveur — vérifiez le fichier.' });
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
    await tracer(req, 'EMPLOYE_CREE', 'Employe', employe.id, { role: employe.role });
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
    let ancienRole = null; // renseigné seulement si le rôle change réellement
    if (role !== undefined) {
      if (!ROLES.includes(role)) return res.status(400).json({ error: 'Rôle invalide.' });
      const cible = await prisma.employe.findUnique({ where: { id } });
      if (!cible) return res.status(404).json({ error: 'Employé introuvable' });
      // Garde-fou : un admin ne change pas son propre rôle (il se retirerait ses
      // droits par mégarde). Renvoyer son rôle actuel inchangé reste permis.
      if (id === req.user.id && role !== cible.role) {
        return res.status(409).json({ error: 'Tu ne peux pas changer ton propre rôle. Demande à un autre admin.' });
      }
      if (role !== cible.role) ancienRole = cible.role;
      // Garde-fou : ne pas retirer le dernier ADMIN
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
    if (ancienRole || data.passwordHash !== undefined) data.tokenVersion = { increment: 1 };

    const employe = await prisma.employe.update({ where: { id }, data });
    if (ancienRole) await tracer(req, 'EMPLOYE_ROLE_MODIFIE', 'Employe', id, { ancienRole, nouveauRole: employe.role });
    if (data.passwordHash !== undefined) await tracer(req, 'EMPLOYE_MOT_DE_PASSE_MODIFIE', 'Employe', id);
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
    await tracer(req, 'EMPLOYE_SUPPRIME', 'Employe', id, { role: cible.role });
    res.json({ ok: true });
  } catch (err) {
    console.error('delete employe error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Parents
// ---------------------------------------------------------------------------

// Courriels à inviter : jamais invités (aucun lien sur aucune de leurs lignes) et
// pas encore actifs. Un seul destinataire par courriel → [{ email, parentId }].
async function courrielsAInviter() {
  const parents = await prisma.parent.findMany({
    select: { id: true, email: true, compteActif: true, _count: { select: { magicLinks: true } } },
    orderBy: { id: 'asc' },
  });
  const parEmail = new Map(); // email -> { parentId, invite, actif }
  for (const p of parents) {
    const e = parEmail.get(p.email) || { parentId: p.id, invite: false, actif: false };
    if (p._count.magicLinks > 0) e.invite = true;
    if (p.compteActif) e.actif = true;
    parEmail.set(p.email, e);
  }
  const aInviter = [];
  for (const [email, info] of parEmail) {
    if (!info.invite && !info.actif) aInviter.push({ email, parentId: info.parentId });
  }
  return aInviter;
}

// Un même parent (même courriel) a une ligne Parent PAR ENFANT, mais ses abonnements
// push, son historique de notifications et ses liens ne sont rattachés qu'à UNE de ces
// lignes. Supprimer cette ligne-là (retrait d'un enfant) lui faisait perdre ses
// notifications pour ses AUTRES enfants. Avant de supprimer `lignes` ([{ id, email }]),
// on rattache donc ces données à une ligne restante du même courriel.
// Retourne des opérations Prisma à placer EN TÊTE de la transaction de suppression.
// Sans ligne restante pour un courriel : rien à transférer, tout est supprimé comme avant.
async function transfertsVersFratrie(lignes) {
  if (!lignes.length) return [];
  const idsSupprimes = lignes.map((l) => l.id);
  const restantes = await prisma.parent.findMany({
    where: { email: { in: [...new Set(lignes.map((l) => l.email))] }, id: { notIn: idsSupprimes } },
    select: { id: true, email: true, campeurId: true },
    orderBy: { id: 'asc' },
  });
  if (!restantes.length) return [];

  const destParEmail = new Map();      // email -> id de la ligne qui reçoit
  const campeursParEmail = new Map();  // email -> enfants restants
  for (const r of restantes) {
    if (!destParEmail.has(r.email)) destParEmail.set(r.email, r.id);
    campeursParEmail.set(r.email, (campeursParEmail.get(r.email) || new Set()).add(r.campeurId));
  }
  const aTransferer = lignes.filter((l) => destParEmail.has(l.email));
  if (!aTransferer.length) return [];
  const emailDeLigne = new Map(aTransferer.map((l) => [l.id, l.email]));
  const idsDest = [...new Set(aTransferer.map((l) => destParEmail.get(l.email)))];

  // Historique : on ne garde que les notifications de photos où un enfant RESTANT est
  // étiqueté, sans doublon (parentId + photoId est unique). Le reste est supprimé
  // par la transaction, comme avant.
  const [dejaLa, candidates] = await Promise.all([
    prisma.notification.findMany({ where: { parentId: { in: idsDest } }, select: { parentId: true, photoId: true } }),
    prisma.notification.findMany({
      where: { parentId: { in: aTransferer.map((l) => l.id) } },
      select: { id: true, parentId: true, photoId: true, photo: { select: { tags: { select: { campeurId: true } } } } },
    }),
  ]);
  const prises = new Set(dejaLa.map((n) => `${n.parentId}:${n.photoId}`));
  const notifsParDest = new Map();
  for (const n of candidates) {
    const email = emailDeLigne.get(n.parentId);
    const dest = destParEmail.get(email);
    const restants = campeursParEmail.get(email);
    if (!n.photo.tags.some((t) => restants.has(t.campeurId))) continue;
    const cle = `${dest}:${n.photoId}`;
    if (prises.has(cle)) continue;
    prises.add(cle);
    notifsParDest.set(dest, [...(notifsParDest.get(dest) || []), n.id]);
  }

  const ops = [];
  for (const l of aTransferer) {
    const dest = destParEmail.get(l.email);
    ops.push(prisma.pushSubscription.updateMany({ where: { parentId: l.id }, data: { parentId: dest } }));
    // Les liens suivent aussi : le parent reste « invité » et un lien déjà envoyé reste valable.
    ops.push(prisma.magicLink.updateMany({ where: { parentId: l.id }, data: { parentId: dest } }));
  }
  for (const [dest, ids] of notifsParDest) {
    ops.push(prisma.notification.updateMany({ where: { id: { in: ids } }, data: { parentId: dest } }));
  }
  return ops;
}

// GET /api/admin/parents — liste avec campeur + semaine + statut d'invitation.
// Sans paramètre : tableau complet (forme d'origine).
// Avec ?page= et/ou ?limite= (défaut 100, max 200), et ?q= facultatif (courriel ou
// nom/prénom de l'enfant) : { parents, total, page, limite, pages, enAttente }.
router.get('/parents', ...adminOnly, async (req, res) => {
  try {
    const include = { campeur: { include: { semaine: true } }, _count: { select: { magicLinks: true } } };
    const pagination = lirePagination(req.query);

    if (!pagination) {
      const parents = await prisma.parent.findMany({ include, orderBy: { createdAt: 'asc' } });
      // invite = ce parent (ou un homonyme par courriel) a déjà reçu un lien
      const invitParEmail = new Set(parents.filter((p) => p._count.magicLinks > 0).map((p) => p.email));
      return res.json(parents.map((p) => ({ ...p, invite: invitParEmail.has(p.email) })));
    }

    const where = {};
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (q) {
      where.OR = [
        { email: { contains: q, mode: 'insensitive' } },
        { campeur: { prenom: { contains: q, mode: 'insensitive' } } },
        { campeur: { nom: { contains: q, mode: 'insensitive' } } },
      ];
    }
    const [parents, total, aInviter] = await Promise.all([
      prisma.parent.findMany({
        where, include,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: pagination.skip, take: pagination.limite,
      }),
      prisma.parent.count({ where }),
      courrielsAInviter(),
    ]);
    // « invite » se décide par COURRIEL, toutes lignes confondues (pas seulement la page).
    const emails = [...new Set(parents.map((p) => p.email))];
    const invites = emails.length
      ? await prisma.parent.findMany({ where: { email: { in: emails }, magicLinks: { some: {} } }, select: { email: true } })
      : [];
    const invitParEmail = new Set(invites.map((p) => p.email));
    res.json({
      parents: parents.map((p) => ({ ...p, invite: invitParEmail.has(p.email) })),
      total,
      page: pagination.page,
      limite: pagination.limite,
      pages: Math.ceil(total / pagination.limite),
      enAttente: aInviter.length, // courriels jamais invités et pas encore actifs (toute la base)
    });
  } catch (err) {
    console.error('parents GET error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/parents/invite-pending — envoie une invitation à chaque COURRIEL
// jamais invité (et pas encore actif). Un seul envoi par courriel.
// L'envoi se fait en tâche de fond (services/invitations.js) :
// - petit lot (moins de SEUIL_ARRIERE_PLAN) : la route attend la fin → 200 avec le
//   compte final, comme avant ({ ok, envoyees, echecs }) ;
// - au-delà : 202 tout de suite avec enCours:true ; `envoyees` / `echecs` sont alors
//   les comptes À CET INSTANT ; la suite se lit par GET /parents/invitations/:tacheId.
// Une seule tâche à la fois : un second appel pendant l'envoi renvoie la tâche en cours.
router.post('/parents/invite-pending', ...adminOnly, async (req, res) => {
  try {
    const aInviter = await courrielsAInviter();
    if (!aInviter.length) {
      return res.json({ ok: true, envoyees: 0, echecs: 0, total: 0, enCours: false, tacheId: null });
    }
    const { tache, fin, dejaEnCours } = lancerInvitations(aInviter);
    if (!dejaEnCours) {
      // Trace écrite à la fin de l'envoi, que la réponse soit déjà partie ou non.
      fin.then((f) => tracer(req, 'INVITATIONS_ENVOYEES', 'Parent', null, { total: f.total, envoyees: f.envoyees, echecs: f.echecs }));
    }
    if (!dejaEnCours && tache.total < SEUIL_ARRIERE_PLAN) {
      const f = await fin;
      return res.json({ ok: true, envoyees: f.envoyees, echecs: f.echecs, total: f.total, enCours: false, tacheId: f.tacheId });
    }
    res.status(202).json({
      ok: true, envoyees: tache.envoyees, echecs: tache.echecs, total: tache.total,
      enCours: true, tacheId: tache.tacheId, dejaEnCours,
    });
  } catch (err) {
    console.error('invite-pending error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/admin/parents/invitations/:tacheId — progression d'un envoi en lot.
// { tacheId, statut: EN_COURS|TERMINEE, total, envoyees, echecs, creeAt, termineAt }
// 404 si la tâche est inconnue : terminée depuis plus d'une heure, ou API redémarrée
// (l'état est en mémoire du processus).
router.get('/parents/invitations/:tacheId', ...adminOnly, (req, res) => {
  const tache = lireTache(req.params.tacheId);
  if (!tache) return res.status(404).json({ error: 'Envoi introuvable (terminé depuis longtemps, ou serveur redémarré).' });
  res.json(tache);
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
    await tracer(req, 'INVITATION_RENVOYEE', 'Parent', parent.id);
    res.json({ ok: true, message: `Lien envoyé à ${parent.email}.` });
  } catch (err) {
    console.error('resend-link error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// DELETE /api/admin/parents/:id — cascade manuelle (liens, push, notifications).
// Si le même courriel a une autre ligne (autre enfant), ses abonnements push, ses
// liens et son historique utile y sont d'abord rattachés (voir transfertsVersFratrie).
router.delete('/parents/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const id = Number(req.params.id);
    const parent = await prisma.parent.findUnique({ where: { id } });
    if (!parent) return res.status(404).json({ error: 'Parent introuvable' });

    const transferts = await transfertsVersFratrie([{ id, email: parent.email }]);
    await prisma.$transaction([
      ...transferts,
      prisma.notification.deleteMany({ where: { parentId: id } }),
      prisma.pushSubscription.deleteMany({ where: { parentId: id } }),
      prisma.magicLink.deleteMany({ where: { parentId: id } }),
      prisma.parent.delete({ where: { id } }),
    ]);
    await tracer(req, 'PARENT_SUPPRIME', 'Parent', id, { campeurId: parent.campeurId, autreLigneConservee: transferts.length > 0 });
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

    // Gabarit facial (CompreFace) AVANT la transaction : si CompreFace ne répond pas,
    // la suppression est mise en file et rejouée par le cycle de rétention ; si même la
    // mise en file échoue (base injoignable), on s'arrête ici sans rien avoir supprimé,
    // plutôt que de perdre la trace d'un gabarit encore présent (Loi 25).
    const gabarit = await demanderSuppressionGabarit(campeur.compreFaceSubjectId);

    // Parents qui ont un AUTRE enfant : leurs abonnements push, liens et historique
    // utile sont rattachés à leur autre ligne au lieu d'être supprimés.
    const lignesParents = await prisma.parent.findMany({ where: { campeurId: id }, select: { id: true, email: true } });
    const transferts = await transfertsVersFratrie(lignesParents);

    await prisma.$transaction([
      ...transferts,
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

    await tracer(req, 'CAMPEUR_SUPPRIME', 'Campeur', id, {
      semaineId: campeur.semaineId, parentsSupprimes: lignesParents.length, profilsSupprimes: profils.length,
      gabaritSupprime: gabarit.supprime, gabaritEnFile: gabarit.enFile,
    });
    // `gabarit` est un ajout : { supprime, enFile } (enFile = CompreFace injoignable, rejeu automatique).
    res.json({ ok: true, gabarit });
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

    await tracer(req, 'ENROLEMENT_FACIAL', 'Campeur', null, {
      semaineId: s.id, demandes: eligibles.length, enroles, imagesAjoutees, erreurs: erreurs.length,
    });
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
// Filtre facultatif ?iaErreur=1 : seulement les photos dont l'analyse a échoué.
// Sans pagination : les 500 plus récentes → { photos, total, tronque } (forme d'origine).
// Avec ?page= et/ou ?limite= (défaut 100, max 200) : mêmes clés + { page, limite, pages } ;
// `tronque` vaut alors « il reste des pages après celle-ci ».
router.get('/photos', ...adminOnly, async (req, res) => {
  try {
    const where = {};
    if (req.query.semaineId === 'none') where.semaineId = null;
    else if (req.query.semaineId && isId(req.query.semaineId)) where.semaineId = Number(req.query.semaineId);
    if (['PENDING', 'APPROVED', 'REJECTED'].includes(req.query.statut)) where.statut = req.query.statut;
    if (req.query.iaErreur === '1' || req.query.iaErreur === 'true') where.iaErreur = { not: null };

    const pagination = lirePagination(req.query);
    const [photos, total] = await Promise.all([
      prisma.photo.findMany({
        where,
        include: {
          semaine: { select: { id: true, nom: true } },
          tags: { include: { campeur: { select: { prenom: true, nom: true } } } },
        },
        // id en second critère : ordre stable d'une page à l'autre
        orderBy: pagination ? [{ uploadedAt: 'desc' }, { id: 'desc' }] : { uploadedAt: 'desc' },
        ...(pagination ? { skip: pagination.skip, take: pagination.limite } : { take: 500 }),
      }),
      prisma.photo.count({ where }),
    ]);
    if (!pagination) return res.json({ photos, total, tronque: total > photos.length });
    res.json({
      photos, total,
      tronque: pagination.skip + photos.length < total,
      page: pagination.page, limite: pagination.limite, pages: Math.ceil(total / pagination.limite),
    });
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
    await tracer(req, 'PHOTOS_SUPPRIMEES', 'Photo', photos.length === 1 ? photos[0].id : null, {
      nombre: photos.length, ids: photos.map((p) => p.id),
    });
    res.json({ ok: true, supprimees: photos.length });
  } catch (err) {
    console.error('admin photos delete error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------------
// Signalements (photos signalées par les parents)
// ---------------------------------------------------------------------------

const STATUTS_SIGNALEMENT = ['OUVERT', 'TRAITE', 'REJETE'];

// GET /api/admin/signalements?statut=<OUVERT|TRAITE|REJETE>
// → { signalements, total } ; chaque signalement porte sa photo (avec les enfants
// étiquetés) et le parent qui l'a fait (null si son compte a été supprimé).
// Sans pagination : les 200 plus récents. Avec ?page= / ?limite= : + { page, limite, pages }.
router.get('/signalements', ...adminOnly, async (req, res) => {
  try {
    const where = {};
    if (req.query.statut !== undefined) {
      if (!STATUTS_SIGNALEMENT.includes(req.query.statut)) return res.status(400).json({ error: 'Statut invalide.' });
      where.statut = req.query.statut;
    }
    const pagination = lirePagination(req.query);
    const [signalements, total] = await Promise.all([
      prisma.signalement.findMany({
        where,
        include: {
          parent: { select: { id: true, prenom: true, nom: true, email: true } },
          photo: {
            select: {
              id: true, statut: true, uploadedAt: true, semaineId: true,
              tags: { select: { campeurId: true, campeur: { select: { id: true, prenom: true, nom: true } } } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(pagination ? { skip: pagination.skip, take: pagination.limite } : { take: 200 }),
      }),
      prisma.signalement.count({ where }),
    ]);
    if (!pagination) return res.json({ signalements, total });
    res.json({
      signalements, total,
      page: pagination.page, limite: pagination.limite, pages: Math.ceil(total / pagination.limite),
    });
  } catch (err) {
    console.error('signalements GET error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// PUT /api/admin/signalements/:id  { statut: 'TRAITE' | 'REJETE' }
// Enregistre qui a tranché et quand. Un signalement déjà tranché peut être corrigé
// (TRAITE ↔ REJETE) ; il ne peut pas être rouvert. La photo elle-même n'est PAS
// touchée : la retirer ou corriger ses étiquettes se fait par les routes de photos.
router.put('/signalements/:id', ...adminOnly, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Id invalide' });
    const id = Number(req.params.id);
    const statut = req.body?.statut;
    if (statut !== 'TRAITE' && statut !== 'REJETE') return res.status(400).json({ error: 'Statut invalide : TRAITE ou REJETE.' });

    const avant = await prisma.signalement.findUnique({ where: { id } });
    if (!avant) return res.status(404).json({ error: 'Signalement introuvable' });

    const signalement = await prisma.signalement.update({
      where: { id },
      data: { statut, traiteParId: req.user.id, traiteAt: new Date() },
    });
    await tracer(req, 'SIGNALEMENT_TRANCHE', 'Signalement', id, {
      statut, ancienStatut: avant.statut, photoId: avant.photoId, motif: avant.motif,
    });
    res.json(signalement);
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Signalement introuvable' });
    console.error('signalement PUT error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

module.exports = router;
