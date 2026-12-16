const request = require('supertest');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-32-chars-minimum-xxxx';
process.env.PHOTOS_PATH = '/tmp/test-photos';

jest.mock('@prisma/client', () => {
  const modele = () => ({
    findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), count: jest.fn(), groupBy: jest.fn(),
    create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), delete: jest.fn(), deleteMany: jest.fn(),
  });
  const m = {
    photo: modele(), photoTag: modele(), visage: modele(), campeur: modele(), parent: modele(),
    employe: modele(), semaine: modele(), notification: modele(), pushSubscription: modele(),
    magicLink: modele(), faceProfile: modele(), passwordReset: modele(), signalement: modele(),
    auditLog: modele(),
    $connect: jest.fn(),
    $disconnect: jest.fn(),
  };
  m.$transaction = jest.fn(async (arg) => (typeof arg === 'function' ? arg(m) : Promise.all(arg)));
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/push', () => ({ sendToParents: jest.fn() }));
jest.mock('../src/services/faceQueue', () => ({ startWorker: jest.fn(), etatFile: jest.fn() }));
jest.mock('../src/services/email', () => ({ sendInvitation: jest.fn(), sendMagicLink: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock('../src/services/compreface', () => ({ ping: jest.fn() }));
jest.mock('../src/services/gabarits', () => ({ demanderSuppressionGabarit: jest.fn() }));

const { app } = require('../src/server');
const { PrismaClient } = require('@prisma/client');
const { sendInvitation } = require('../src/services/email');
const { etatFile } = require('../src/services/faceQueue');
const compreface = require('../src/services/compreface');
const { demanderSuppressionGabarit } = require('../src/services/gabarits');
const { SEUIL_ARRIERE_PLAN } = require('../src/services/invitations');
const prisma = new PrismaClient();

const ADMIN_ID = 1;
const adminToken = jwt.sign({ id: ADMIN_ID, type: 'employe', role: 'ADMIN' }, 'test-secret-32-chars-minimum-xxxx');
const auth = (r) => r.set('Authorization', `Bearer ${adminToken}`);
const tick = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate); };

// Employés connus de la simulation : l'admin connecté (relu par requireAuth) et un collègue.
const EMPLOYES = {
  1: { id: 1, email: 'admin@exemple.ca', prenom: 'Ada', nom: 'Admin', role: 'ADMIN', tokenVersion: 0 },
  2: { id: 2, email: 'photo@exemple.ca', prenom: 'Paul', nom: 'Photo', role: 'PHOTOGRAPHE', tokenVersion: 0 },
};

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation(async (arg) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg)));
  prisma.employe.findUnique.mockImplementation(async ({ where }) => EMPLOYES[where.id] || null);
  prisma.auditLog.create.mockResolvedValue({ id: 1 });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

const traces = () => prisma.auditLog.create.mock.calls.map((c) => c[0].data);

// ---------------------------------------------------------------------------
// Journalisation
// ---------------------------------------------------------------------------

describe('suppression de campeur', () => {
  beforeEach(() => {
    prisma.campeur.findUnique.mockResolvedValue({ id: 5, prenom: 'Léa', nom: 'Tremblay', semaineId: 2, compreFaceSubjectId: 'campeur-5' });
    prisma.faceProfile.findMany.mockResolvedValue([]);
    demanderSuppressionGabarit.mockResolvedValue({ supprime: true, enFile: false });
  });

  test('journalisée, sans donnée personnelle, gabarit demandé par le service', async () => {
    prisma.parent.findMany
      .mockResolvedValueOnce([{ id: 7, email: 'maman@exemple.ca' }]) // lignes du campeur
      .mockResolvedValueOnce([]);                                    // aucune autre ligne du même courriel

    const res = await auth(request(app).delete('/api/admin/campeurs/5'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, gabarit: { supprime: true, enFile: false } });
    expect(demanderSuppressionGabarit).toHaveBeenCalledWith('campeur-5');
    expect(prisma.pushSubscription.updateMany).not.toHaveBeenCalled();

    expect(traces()).toHaveLength(1);
    const trace = traces()[0];
    expect(trace).toMatchObject({ acteurType: 'EMPLOYE', acteurId: ADMIN_ID, action: 'CAMPEUR_SUPPRIME', cibleType: 'Campeur', cibleId: 5 });
    expect(trace.detail).toMatchObject({ semaineId: 2, parentsSupprimes: 1, gabaritSupprime: true });
    const texte = JSON.stringify(trace);
    expect(texte).not.toMatch(/Léa|Tremblay|exemple\.ca|@/);
  });

  test('parent ayant un autre enfant : abonnements, liens et historique utile rattachés à son autre ligne', async () => {
    prisma.parent.findMany
      .mockResolvedValueOnce([{ id: 7, email: 'maman@exemple.ca' }])
      .mockResolvedValueOnce([{ id: 8, email: 'maman@exemple.ca', campeurId: 6 }]);
    prisma.notification.findMany
      .mockResolvedValueOnce([{ parentId: 8, photoId: 100 }]) // déjà sur la ligne conservée
      .mockResolvedValueOnce([
        { id: 1, parentId: 7, photoId: 100, photo: { tags: [{ campeurId: 6 }] } }, // doublon : écartée
        { id: 2, parentId: 7, photoId: 101, photo: { tags: [{ campeurId: 6 }] } }, // autre enfant : gardée
        { id: 3, parentId: 7, photoId: 102, photo: { tags: [{ campeurId: 5 }] } }, // enfant supprimé seul : écartée
      ]);

    const res = await auth(request(app).delete('/api/admin/campeurs/5'));
    expect(res.status).toBe(200);
    expect(prisma.pushSubscription.updateMany).toHaveBeenCalledWith({ where: { parentId: 7 }, data: { parentId: 8 } });
    expect(prisma.magicLink.updateMany).toHaveBeenCalledWith({ where: { parentId: 7 }, data: { parentId: 8 } });
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({ where: { id: { in: [2] } }, data: { parentId: 8 } });
  });

  test('une trace qui ne s\'écrit pas ne fait pas échouer la suppression', async () => {
    prisma.parent.findMany.mockResolvedValue([]);
    prisma.auditLog.create.mockRejectedValue(new Error('base indisponible'));
    const res = await auth(request(app).delete('/api/admin/campeurs/5'));
    expect(res.status).toBe(200);
    expect(prisma.campeur.delete).toHaveBeenCalledWith({ where: { id: 5 } });
  });
});

// ---------------------------------------------------------------------------
// Invitations en lot
// ---------------------------------------------------------------------------

describe('invitations en attente', () => {
  const jamaisInvites = (n) => Array.from({ length: n }, (_, i) => ({
    id: i + 1, email: `p${i}@exemple.ca`, compteActif: false, _count: { magicLinks: 0 },
  }));
  beforeEach(() => {
    let id = 0;
    prisma.magicLink.create.mockImplementation(async () => ({ id: ++id }));
    prisma.magicLink.delete.mockResolvedValue({});
  });

  test('petit lot : réponse finale dans la requête, forme d\'origine conservée', async () => {
    prisma.parent.findMany.mockResolvedValue(jamaisInvites(3));
    sendInvitation.mockResolvedValueOnce().mockRejectedValueOnce(new Error('SMTP')).mockResolvedValueOnce();

    const res = await auth(request(app).post('/api/admin/parents/invite-pending'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, envoyees: 2, echecs: 1, total: 3, enCours: false });
    await tick();
    expect(traces()).toEqual([expect.objectContaining({
      action: 'INVITATIONS_ENVOYEES', detail: { total: 3, envoyees: 2, echecs: 1 },
    })]);
  });

  test('au-delà du seuil : réponse immédiate, puis progression par la route GET', async () => {
    const n = SEUIL_ARRIERE_PLAN + 5;
    prisma.parent.findMany.mockResolvedValue(jamaisInvites(n));
    const liberer = [];
    sendInvitation.mockImplementation(() => new Promise((resolve) => liberer.push(resolve)));

    const res = await auth(request(app).post('/api/admin/parents/invite-pending'));
    expect(res.status).toBe(202); // les envois sont encore bloqués : la route n'a pas attendu
    expect(res.body).toMatchObject({ ok: true, enCours: true, total: n, envoyees: 0, echecs: 0 });
    expect(typeof res.body.tacheId).toBe('string');
    const url = `/api/admin/parents/invitations/${res.body.tacheId}`;

    let prog = await auth(request(app).get(url));
    expect(prog.status).toBe(200);
    expect(prog.body).toMatchObject({ statut: 'EN_COURS', total: n, envoyees: 0, echecs: 0 });

    // Un second lancement pendant l'envoi ne double rien : il renvoie la tâche en cours.
    const bis = await auth(request(app).post('/api/admin/parents/invite-pending'));
    expect(bis.status).toBe(202);
    expect(bis.body).toMatchObject({ tacheId: res.body.tacheId, dejaEnCours: true });

    // On libère les envois au fur et à mesure jusqu'à la fin.
    for (let i = 0; i < n + 5 && sendInvitation.mock.calls.length <= n; i++) {
      while (liberer.length) liberer.shift()();
      await tick();
    }
    prog = await auth(request(app).get(url));
    expect(prog.body).toMatchObject({ statut: 'TERMINEE', total: n, envoyees: n, echecs: 0 });
    expect(sendInvitation).toHaveBeenCalledTimes(n);
    await tick();
    const trace = traces().find((t) => t.action === 'INVITATIONS_ENVOYEES');
    expect(trace.detail).toEqual({ total: n, envoyees: n, echecs: 0 });
    expect(JSON.stringify(traces())).not.toMatch(/exemple\.ca/);
  });

  test('tâche inconnue → 404', async () => {
    const res = await auth(request(app).get('/api/admin/parents/invitations/inconnue'));
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Pagination facultative
// ---------------------------------------------------------------------------

describe('pagination facultative', () => {
  test('/photos sans pagination : { photos, total, tronque }, 500 au plus', async () => {
    prisma.photo.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    prisma.photo.count.mockResolvedValue(2);
    const res = await auth(request(app).get('/api/admin/photos?statut=PENDING'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ photos: [{ id: 1 }, { id: 2 }], total: 2, tronque: false });
    const args = prisma.photo.findMany.mock.calls[0][0];
    expect(args.take).toBe(500);
    expect(args.skip).toBeUndefined();
    expect(args.where).toEqual({ statut: 'PENDING' });
  });

  test('/photos avec page et limite : total et pages en plus', async () => {
    prisma.photo.findMany.mockResolvedValue([{ id: 11 }]);
    prisma.photo.count.mockResolvedValue(25);
    const res = await auth(request(app).get('/api/admin/photos?page=2&limite=10'));
    expect(res.body).toEqual({ photos: [{ id: 11 }], total: 25, tronque: true, page: 2, limite: 10, pages: 3 });
    expect(prisma.photo.findMany.mock.calls[0][0]).toMatchObject({ skip: 10, take: 10 });
  });

  test('/parents sans pagination : tableau, avec `invite` par courriel', async () => {
    prisma.parent.findMany.mockResolvedValue([
      { id: 1, email: 'a@exemple.ca', _count: { magicLinks: 1 } },
      { id: 2, email: 'a@exemple.ca', _count: { magicLinks: 0 } },
      { id: 3, email: 'b@exemple.ca', _count: { magicLinks: 0 } },
    ]);
    const res = await auth(request(app).get('/api/admin/parents'));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.map((p) => p.invite)).toEqual([true, true, false]);
    expect(prisma.parent.findMany.mock.calls[0][0].take).toBeUndefined();
  });

  test('/parents avec pagination : { parents, total, page, limite, pages, enAttente }', async () => {
    prisma.parent.findMany
      .mockResolvedValueOnce([{ id: 3, email: 'b@exemple.ca', _count: { magicLinks: 0 } }])              // la page
      .mockResolvedValueOnce([{ id: 3, email: 'b@exemple.ca', compteActif: false, _count: { magicLinks: 0 } }]) // à inviter
      .mockResolvedValueOnce([]);                                                                       // courriels invités
    prisma.parent.count.mockResolvedValue(41);
    const res = await auth(request(app).get('/api/admin/parents?page=1&limite=20'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 41, page: 1, limite: 20, pages: 3, enAttente: 1 });
    expect(res.body.parents).toEqual([expect.objectContaining({ id: 3, invite: false })]);
    expect(prisma.parent.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 20 });
  });
});

// ---------------------------------------------------------------------------
// Signalements
// ---------------------------------------------------------------------------

describe('signalements', () => {
  test('liste filtrée par statut, avec la photo et les enfants étiquetés', async () => {
    prisma.signalement.findMany.mockResolvedValue([{ id: 3, statut: 'OUVERT', photo: { id: 9, tags: [] } }]);
    prisma.signalement.count.mockResolvedValue(1);
    const res = await auth(request(app).get('/api/admin/signalements?statut=OUVERT'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ signalements: [{ id: 3, statut: 'OUVERT', photo: { id: 9, tags: [] } }], total: 1 });
    const args = prisma.signalement.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ statut: 'OUVERT' });
    expect(args.include.photo.select.tags).toBeDefined();

    expect((await auth(request(app).get('/api/admin/signalements?statut=BIDON'))).status).toBe(400);
  });

  test('traité : statut, traiteParId, traiteAt, trace sans le commentaire du parent', async () => {
    prisma.signalement.findUnique.mockResolvedValue({
      id: 3, statut: 'OUVERT', photoId: 9, motif: 'PAS_MON_ENFANT', commentaire: 'Ce n\'est pas Léa Tremblay',
    });
    prisma.signalement.update.mockImplementation(async ({ where, data }) => ({ id: where.id, photoId: 9, ...data }));

    const res = await auth(request(app).put('/api/admin/signalements/3').send({ statut: 'TRAITE' }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 3, statut: 'TRAITE', traiteParId: ADMIN_ID });
    const { data } = prisma.signalement.update.mock.calls[0][0];
    expect(data).toMatchObject({ statut: 'TRAITE', traiteParId: ADMIN_ID });
    expect(data.traiteAt).toBeInstanceOf(Date);

    expect(traces()).toEqual([expect.objectContaining({
      acteurId: ADMIN_ID, action: 'SIGNALEMENT_TRANCHE', cibleType: 'Signalement', cibleId: 3,
      detail: { statut: 'TRAITE', ancienStatut: 'OUVERT', photoId: 9, motif: 'PAS_MON_ENFANT' },
    })]);
    expect(JSON.stringify(traces())).not.toMatch(/Léa|Tremblay/);
  });

  test('statut autre que TRAITE ou REJETE → 400 ; signalement inconnu → 404', async () => {
    let res = await auth(request(app).put('/api/admin/signalements/3').send({ statut: 'OUVERT' }));
    expect(res.status).toBe(400);
    prisma.signalement.findUnique.mockResolvedValue(null);
    res = await auth(request(app).put('/api/admin/signalements/3').send({ statut: 'REJETE' }));
    expect(res.status).toBe(404);
    expect(prisma.signalement.update).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Employés
// ---------------------------------------------------------------------------

describe('PUT /employes/:id', () => {
  beforeEach(() => {
    prisma.employe.update.mockImplementation(async ({ where, data }) => ({ ...EMPLOYES[where.id], ...(data.role ? { role: data.role } : {}) }));
    prisma.employe.count.mockResolvedValue(2);
  });

  test('un admin ne change pas son propre rôle → 409, rien n\'est écrit', async () => {
    const res = await auth(request(app).put(`/api/admin/employes/${ADMIN_ID}`).send({ role: 'PHOTOGRAPHE' }));
    expect(res.status).toBe(409);
    expect(prisma.employe.update).not.toHaveBeenCalled();
    expect(traces()).toHaveLength(0);
  });

  test('son propre nom, ou son rôle renvoyé inchangé, reste permis', async () => {
    const res = await auth(request(app).put(`/api/admin/employes/${ADMIN_ID}`).send({ prenom: 'Adèle', role: 'ADMIN' }));
    expect(res.status).toBe(200);
    expect(prisma.employe.update.mock.calls[0][0].data.tokenVersion).toBeUndefined();
  });

  test('rôle d\'un autre employé : sessions fermées (tokenVersion) et trace', async () => {
    const res = await auth(request(app).put('/api/admin/employes/2').send({ role: 'APPROBATEUR' }));
    expect(res.status).toBe(200);
    expect(prisma.employe.update.mock.calls[0][0].data).toMatchObject({ role: 'APPROBATEUR', tokenVersion: { increment: 1 } });
    expect(traces()).toEqual([expect.objectContaining({
      action: 'EMPLOYE_ROLE_MODIFIE', cibleId: 2, detail: { ancienRole: 'PHOTOGRAPHE', nouveauRole: 'APPROBATEUR' },
    })]);
  });

  test('mot de passe : sessions fermées et trace sans le mot de passe', async () => {
    const res = await auth(request(app).put('/api/admin/employes/2').send({ password: 'un-secret-long' }));
    expect(res.status).toBe(200);
    expect(prisma.employe.update.mock.calls[0][0].data.tokenVersion).toEqual({ increment: 1 });
    expect(traces()).toEqual([expect.objectContaining({ action: 'EMPLOYE_MOT_DE_PASSE_MODIFIE', cibleId: 2 })]);
    expect(JSON.stringify(traces())).not.toMatch(/un-secret-long/);
  });
});

// ---------------------------------------------------------------------------
// Tableau de bord
// ---------------------------------------------------------------------------

describe('tableau de bord', () => {
  let dossier;
  const ancienBackupDir = process.env.BACKUP_DIR;
  beforeEach(() => {
    dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'sauvegardes-'));
    process.env.BACKUP_DIR = dossier;
    prisma.photo.groupBy.mockResolvedValue([
      { statut: 'PENDING', _count: { _all: 4 } }, { statut: 'APPROVED', _count: { _all: 10 } },
    ]);
    prisma.campeur.findMany.mockResolvedValue([
      { id: 1, semaineId: 1, statut: 'CONFIRME' }, { id: 2, semaineId: 1, statut: 'PARTIEL' },
    ]);
    prisma.parent.groupBy.mockResolvedValue([
      { campeurId: 1, compteActif: true, _count: { _all: 2 } }, { campeurId: 2, compteActif: false, _count: { _all: 1 } },
    ]);
    prisma.semaine.findMany.mockResolvedValue([{ id: 1, nom: 'Semaine 1' }]);
    prisma.photo.findMany.mockResolvedValue([]);
    prisma.photo.count.mockImplementation(async ({ where }) => (where.iaErreur ? 3 : 12));
    prisma.signalement.count.mockResolvedValue(2);
    prisma.campeur.count.mockResolvedValue(6);
    compreface.ping.mockResolvedValue('ok');
    etatFile.mockResolvedValue({ enAttente: 7, enErreur: 1 });
  });
  afterEach(() => {
    fs.rmSync(dossier, { recursive: true, force: true });
    if (ancienBackupDir === undefined) delete process.env.BACKUP_DIR; else process.env.BACKUP_DIR = ancienBackupDir;
  });

  test('forme d\'origine conservée, nouvelles clés ajoutées', async () => {
    fs.writeFileSync(path.join(dossier, 'LAST_SUCCESS'), '2026-07-14T03:00:12Z\n');
    const res = await auth(request(app).get('/api/admin/dashboard'));
    expect(res.status).toBe(200);
    expect(res.body.totaux).toEqual({ photos: 14, pending: 4, approved: 10, rejected: 0, campeurs: 2, parents: 3, parentsActifs: 2 });
    expect(res.body.semaines).toEqual([{
      id: 1, nom: 'Semaine 1', nbCampeurs: 2, nbConfirmes: 1, nbPartiels: 1, nbParents: 3, nbParentsActifs: 2, nbPhotos: 12,
    }]);
    expect(res.body.activite).toEqual([]);
    expect(res.body.sante).toMatchObject({ compreface: 'ok' });
    expect(res.body).toMatchObject({
      photosEnErreurIa: 3,
      signalementsOuverts: 2,
      campeursSansPhotoRecente: 6,
      derniereSauvegarde: '2026-07-14T03:00:12.000Z',
      fileIa: { enAttente: 7, enErreur: 1 },
    });
  });

  test('témoin de sauvegarde absent → null ; file illisible → null, sans erreur', async () => {
    etatFile.mockRejectedValue(new Error('base indisponible'));
    const res = await auth(request(app).get('/api/admin/dashboard'));
    expect(res.status).toBe(200);
    expect(res.body.derniereSauvegarde).toBeNull();
    expect(res.body.fileIa).toBeNull();
  });
});
