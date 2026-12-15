const os = require('os');
const fs = require('fs');
const path = require('path');

const PHOTOS = fs.mkdtempSync(path.join(os.tmpdir(), 'bruchesi-retention-'));
const PROFILES = path.join(PHOTOS, 'profiles');
process.env.PHOTOS_PATH = PHOTOS;

jest.mock('@prisma/client', () => {
  const table = () => ({
    findMany: jest.fn(), deleteMany: jest.fn(), update: jest.fn(), create: jest.fn(),
  });
  const m = {
    magicLink: table(), notification: table(), photo: table(), photoTag: table(), visage: table(),
    semaine: table(), campeur: table(), parent: table(), faceProfile: table(),
    pushSubscription: table(), auditLog: table(),
    consentementHistorique: table(),
    $transaction: jest.fn(async (ops) => Promise.all(ops)),
  };
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/gabarits', () => ({
  demanderSuppressionGabarit: jest.fn(),
  rejouerSuppressions: jest.fn(),
}));

const { executerRetention, purgerPhotos, purgerFinDeSaison } = require('../src/services/retention');
const { demanderSuppressionGabarit, rejouerSuppressions } = require('../src/services/gabarits');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const JOUR = 24 * 60 * 60 * 1000;
const ecrire = (nom) => { const f = path.join(PROFILES, nom); fs.writeFileSync(f, 'x'); return f; };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.RETENTION_DAYS;
  delete process.env.PURGE_SAISON_JOURS;
  fs.rmSync(PROFILES, { recursive: true, force: true });
  fs.mkdirSync(PROFILES, { recursive: true });
  for (const t of Object.values(prisma)) {
    if (t.findMany) {
      t.findMany.mockResolvedValue([]);
      t.deleteMany.mockResolvedValue({ count: 0 });
      t.update.mockResolvedValue({});
      t.create.mockResolvedValue({});
    }
  }
  demanderSuppressionGabarit.mockResolvedValue({ supprime: true, enFile: false });
  rejouerSuppressions.mockResolvedValue({ traitees: 0, echecs: 0, obsoletes: 0 });
});
afterAll(() => fs.rmSync(PHOTOS, { recursive: true, force: true }));

// ─── Cycle planifié ───────────────────────────────────────────────────────────────

test('sans aucune variable — ni photo, ni campeur, ni parent supprimé ; le rejeu des gabarits tourne', async () => {
  await executerRetention();

  expect(rejouerSuppressions).toHaveBeenCalledTimes(1);
  expect(prisma.photo.findMany).not.toHaveBeenCalled();
  expect(prisma.photo.deleteMany).not.toHaveBeenCalled();
  expect(prisma.semaine.findMany).not.toHaveBeenCalled();
  expect(prisma.campeur.deleteMany).not.toHaveBeenCalled();
  expect(prisma.parent.deleteMany).not.toHaveBeenCalled();
  expect(prisma.faceProfile.deleteMany).not.toHaveBeenCalled();
  expect(demanderSuppressionGabarit).not.toHaveBeenCalled();
});

test.each(['', '0', '-5', 'abc', '2.5'])('PURGE_SAISON_JOURS=« %s » — purge de saison désactivée', async (v) => {
  process.env.PURGE_SAISON_JOURS = v;
  await purgerFinDeSaison();
  expect(prisma.semaine.findMany).not.toHaveBeenCalled();
});

test('une étape en échec n\'empêche pas les suivantes', async () => {
  rejouerSuppressions.mockRejectedValue(new Error('base injoignable'));
  process.env.PURGE_SAISON_JOURS = '30';
  await executerRetention();
  expect(prisma.semaine.findMany).toHaveBeenCalled();
});

// ─── Purge des photos ─────────────────────────────────────────────────────────────

test('RETENTION_DAYS — la purge ne filtre pas sur le statut (REJECTED compris)', async () => {
  process.env.RETENTION_DAYS = '90';
  prisma.photo.findMany.mockResolvedValue([{ id: 5, fichierPath: null, thumbnailPath: null }]);
  await purgerPhotos();

  const { where } = prisma.photo.findMany.mock.calls[0][0];
  expect(where).toEqual({ uploadedAt: { lt: expect.any(Date) } });
  expect(where).not.toHaveProperty('statut');
  expect(prisma.photo.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [5] } } });
});

// ─── Purge de fin de saison ───────────────────────────────────────────────────────

const semaineExpiree = { id: 1, nom: 'Semaine 1', dateFin: new Date(Date.now() - 100 * JOUR) };

test('purge de saison — efface biométrie, campeur et parent d\'une semaine expirée, et journalise', async () => {
  process.env.PURGE_SAISON_JOURS = '30';
  const f1 = ecrire('10-SELFIE_STATION-1.jpg');
  const orphelin = ecrire('10-SELFIE_STATION-2.jpg'); // sans ligne FaceProfile
  const autre = ecrire('100-SELFIE_STATION-1.jpg');   // autre campeur (préfixe proche) : intouchable
  prisma.semaine.findMany.mockResolvedValue([semaineExpiree]);
  prisma.parent.findMany.mockResolvedValue([]); // aucun parent encore actif
  prisma.campeur.findMany.mockResolvedValue([{
    id: 10, compreFaceSubjectId: 'campeur-10',
    faceProfiles: [{ id: 900, fichierPath: f1 }],
    parents: [{ id: 50, email: 'ancien@parent.com' }],
    _count: { photoTags: 0, visages: 0 },
  }]);
  prisma.faceProfile.deleteMany.mockResolvedValue({ count: 1 });
  prisma.parent.deleteMany.mockResolvedValue({ count: 1 });
  prisma.campeur.deleteMany.mockResolvedValue({ count: 1 });

  await purgerFinDeSaison();

  // seules les semaines terminées avant la date limite sont visées
  expect(prisma.semaine.findMany.mock.calls[0][0].where).toEqual({ dateFin: { lt: expect.any(Date) } });
  expect(demanderSuppressionGabarit).toHaveBeenCalledWith('campeur-10');
  expect(fs.existsSync(f1)).toBe(false);
  expect(fs.existsSync(orphelin)).toBe(false);
  expect(fs.existsSync(autre)).toBe(true);
  expect(prisma.faceProfile.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [900] } } });
  expect(prisma.parent.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [50] } } });
  expect(prisma.campeur.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [10] } } });
  expect(prisma.consentementHistorique.deleteMany).not.toHaveBeenCalled();
  expect(prisma.auditLog.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      acteurType: 'SYSTEME', action: 'purge_saison', cibleType: 'Semaine', cibleId: 1,
      detail: expect.objectContaining({ gabaritsSupprimes: 1, fichiersReference: 2, faceProfiles: 1, campeurs: 1, parents: 1 }),
    }),
  });
});

test('purge de saison — ÉPARGNE le parent (et son campeur) qui a un autre enfant dans une semaine non expirée', async () => {
  process.env.PURGE_SAISON_JOURS = '30';
  const f = ecrire('10-SELFIE_STATION-1.jpg');
  prisma.semaine.findMany.mockResolvedValue([semaineExpiree]);
  // Même parent, autre enfant inscrit à une semaine en cours (casse du courriel différente).
  prisma.parent.findMany.mockResolvedValue([{ email: 'Famille@Parent.com ' }]);
  prisma.campeur.findMany.mockResolvedValue([
    {
      id: 10, compreFaceSubjectId: 'campeur-10',
      faceProfiles: [{ id: 900, fichierPath: f }],
      parents: [{ id: 50, email: 'famille@parent.com' }],
      _count: { photoTags: 0, visages: 0 },
    },
    {
      id: 11, compreFaceSubjectId: null, faceProfiles: [],
      parents: [{ id: 51, email: 'ancien@parent.com' }],
      _count: { photoTags: 0, visages: 0 },
    },
  ]);

  await purgerFinDeSaison();

  // la recherche des parents actifs vise bien les semaines NON expirées
  expect(prisma.parent.findMany.mock.calls[0][0].where).toEqual({
    campeur: { semaine: { dateFin: { gte: expect.any(Date) } } },
  });
  // la biométrie de l'enfant de la semaine expirée part quand même
  expect(demanderSuppressionGabarit).toHaveBeenCalledWith('campeur-10');
  expect(fs.existsSync(f)).toBe(false);
  // mais ni le parent 50 ni le campeur 10 ne sont supprimés ; le 51 / 11, si
  expect(prisma.parent.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [51] } } });
  expect(prisma.campeur.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [11] } } });
});

test('purge de saison — campeur encore lié à des photos : reporté, aucune ligne supprimée', async () => {
  process.env.PURGE_SAISON_JOURS = '30';
  prisma.semaine.findMany.mockResolvedValue([semaineExpiree]);
  prisma.campeur.findMany.mockResolvedValue([{
    id: 10, compreFaceSubjectId: null, faceProfiles: [],
    parents: [{ id: 50, email: 'ancien@parent.com' }],
    _count: { photoTags: 3, visages: 0 },
  }]);

  await purgerFinDeSaison();

  expect(prisma.parent.deleteMany).not.toHaveBeenCalled();
  expect(prisma.campeur.deleteMany).not.toHaveBeenCalled();
  expect(prisma.photoTag.deleteMany).not.toHaveBeenCalled();
  expect(prisma.auditLog.create).not.toHaveBeenCalled(); // rien supprimé → rien à tracer
});

test('purge de saison — photo de référence hors de profiles/ : rien effacé, campeur conservé', async () => {
  process.env.PURGE_SAISON_JOURS = '30';
  const ailleurs = path.join(PHOTOS, 'ailleurs.jpg');
  fs.writeFileSync(ailleurs, 'x');
  prisma.semaine.findMany.mockResolvedValue([semaineExpiree]);
  prisma.campeur.findMany.mockResolvedValue([{
    id: 10, compreFaceSubjectId: null,
    faceProfiles: [{ id: 900, fichierPath: ailleurs }],
    parents: [{ id: 50, email: 'ancien@parent.com' }],
    _count: { photoTags: 0, visages: 0 },
  }]);

  await purgerFinDeSaison();

  expect(fs.existsSync(ailleurs)).toBe(true);
  expect(prisma.faceProfile.deleteMany).not.toHaveBeenCalled();
  expect(prisma.campeur.deleteMany).not.toHaveBeenCalled();
  expect(prisma.parent.deleteMany).not.toHaveBeenCalled();
});

test('purge de saison — gabarit ni supprimé ni mis en file : campeur conservé avec son sujet', async () => {
  process.env.PURGE_SAISON_JOURS = '30';
  prisma.semaine.findMany.mockResolvedValue([semaineExpiree]);
  prisma.campeur.findMany.mockResolvedValue([{
    id: 10, compreFaceSubjectId: 'campeur-10', faceProfiles: [],
    parents: [], _count: { photoTags: 0, visages: 0 },
  }]);
  demanderSuppressionGabarit.mockRejectedValue(new Error('base injoignable'));

  await purgerFinDeSaison();

  expect(prisma.campeur.update).not.toHaveBeenCalled();
  expect(prisma.campeur.deleteMany).not.toHaveBeenCalled();
});
