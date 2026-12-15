const os = require('os');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');

process.env.NODE_ENV = 'test';
const PHOTOS = fs.mkdtempSync(path.join(os.tmpdir(), 'bruchesi-consentement-'));
process.env.PHOTOS_PATH = PHOTOS;

jest.mock('@prisma/client', () => {
  const m = {
    campeur: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    faceProfile: { create: jest.fn(), count: jest.fn() },
    parent: { findMany: jest.fn(), updateMany: jest.fn() },
    photo: { findMany: jest.fn() },
    notification: { findMany: jest.fn() },
    visage: { deleteMany: jest.fn() },
    consentementHistorique: { createMany: jest.fn() },
    $transaction: jest.fn(async (ops) => Promise.all(ops)),
  };
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/compreface', () => ({
  creerSujet: jest.fn(), ajouterImage: jest.fn(), supprimerSujet: jest.fn(),
}));
jest.mock('../src/services/gabarits', () => ({ demanderSuppressionGabarit: jest.fn() }));
// L'authentification relève d'un autre lot : ici l'identité vient d'un en-tête de test.
jest.mock('../src/middleware/auth', () => ({
  requireAuth: (req, res, next) => {
    if (!req.headers['x-test-user']) return res.status(401).json({ error: 'Token manquant' });
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireRole: (...roles) => (req, res, next) =>
    (roles.includes(req.user.role || req.user.type) ? next() : res.status(403).json({ error: 'Accès refusé' })),
}));

const compreface = require('../src/services/compreface');
const { demanderSuppressionGabarit } = require('../src/services/gabarits');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const app = express();
app.use(express.json());
app.use('/api/campeurs', require('../src/routes/campeurs'));
app.use('/api/parents', require('../src/routes/parents'));

const STAFF = JSON.stringify({ id: 1, type: 'employe', role: 'PHOTOGRAPHE' });
const PARENT = JSON.stringify({ email: 'moi@parent.com', type: 'parent' });
const IMAGE = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const profils = () => { try { return fs.readdirSync(path.join(PHOTOS, 'profiles')); } catch { return []; } };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  fs.rmSync(path.join(PHOTOS, 'profiles'), { recursive: true, force: true });
  prisma.faceProfile.create.mockResolvedValue({});
  prisma.faceProfile.count.mockResolvedValue(1);
  prisma.campeur.update.mockResolvedValue({});
  prisma.campeur.updateMany.mockResolvedValue({ count: 0 });
  prisma.parent.updateMany.mockResolvedValue({ count: 1 });
  prisma.visage.deleteMany.mockResolvedValue({ count: 0 });
  prisma.consentementHistorique.createMany.mockResolvedValue({ count: 1 });
  demanderSuppressionGabarit.mockResolvedValue({ supprime: true, enFile: false });
});
afterAll(() => fs.rmSync(PHOTOS, { recursive: true, force: true }));

const selfie = (type) => {
  const r = request(app).post('/api/campeurs/12/enroll-profile').set('x-test-user', STAFF);
  if (type !== undefined) r.field('type', type);
  return r.attach('file', IMAGE, { filename: 'selfie.jpg', contentType: 'image/jpeg' });
};

// ─── Station selfie ───────────────────────────────────────────────────────────────

test('selfie SANS consentement biométrique — photo enregistrée, AUCUN appel CompreFace', async () => {
  prisma.campeur.findUnique.mockResolvedValue({
    id: 12, statut: 'AUCUN', compreFaceSubjectId: null, parents: [{ consentementBiometrie: false }],
  });
  const res = await selfie('SELFIE_STATION');

  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true, statut: 'AUCUN', enrole: false, raison: 'consentement_absent' });
  expect(compreface.creerSujet).not.toHaveBeenCalled();
  expect(compreface.ajouterImage).not.toHaveBeenCalled();
  expect(prisma.campeur.update).not.toHaveBeenCalled(); // ni sujet, ni statut d'enrôlement
  expect(prisma.faceProfile.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ campeurId: 12, type: 'SELFIE_STATION' }),
  });
  expect(profils()).toHaveLength(1);
});

test('selfie d\'un campeur sans aucun parent — traité comme consentement absent', async () => {
  prisma.campeur.findUnique.mockResolvedValue({ id: 12, statut: 'AUCUN', compreFaceSubjectId: null, parents: [] });
  const res = await selfie('SELFIE_STATION');
  expect(res.body.enrole).toBe(false);
  expect(compreface.creerSujet).not.toHaveBeenCalled();
  expect(compreface.ajouterImage).not.toHaveBeenCalled();
});

test('selfie AVEC consentement — enrôlement CompreFace comme avant', async () => {
  prisma.campeur.findUnique.mockResolvedValue({
    id: 12, statut: 'AUCUN', compreFaceSubjectId: null,
    parents: [{ consentementBiometrie: false }, { consentementBiometrie: true }],
  });
  const res = await selfie('SELFIE_STATION');

  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true, statut: 'PARTIEL', enrole: true });
  expect(compreface.creerSujet).toHaveBeenCalledWith('campeur-12');
  expect(compreface.ajouterImage).toHaveBeenCalledWith('campeur-12', expect.stringContaining('12-SELFIE_STATION-'));
});

test('selfie avec consentement mais CompreFace en panne — 500 et aucune photo orpheline sur disque', async () => {
  prisma.campeur.findUnique.mockResolvedValue({
    id: 12, statut: 'AUCUN', compreFaceSubjectId: 'campeur-12', parents: [{ consentementBiometrie: true }],
  });
  compreface.ajouterImage.mockRejectedValue(new Error('ECONNREFUSED'));
  const res = await selfie('SELFIE_STATION');
  expect(res.status).toBe(500);
  expect(prisma.faceProfile.create).not.toHaveBeenCalled();
  expect(profils()).toHaveLength(0);
});

test.each(['../../etc/passwd', 'parent_submit', 'PARENT_SUBMIT', 'x/y'])(
  'type « %s » hors liste blanche — 400, rien écrit, rien lu en base',
  async (type) => {
    const res = await selfie(type);
    expect(res.status).toBe(400);
    expect(prisma.campeur.findUnique).not.toHaveBeenCalled();
    expect(compreface.ajouterImage).not.toHaveBeenCalled();
    expect(profils()).toHaveLength(0);
  }
);

test('type absent — vaut SELFIE_STATION', async () => {
  prisma.campeur.findUnique.mockResolvedValue({ id: 12, statut: 'AUCUN', parents: [] });
  const res = await selfie(undefined);
  expect(res.status).toBe(200);
  expect(profils()[0]).toMatch(/^12-SELFIE_STATION-\d+\.jpg$/);
});

// ─── Consentement du parent ───────────────────────────────────────────────────────

const consent = (valeur) =>
  request(app).put('/api/parents/consent').set('x-test-user', PARENT).send({ consent: valeur });

test('accord — une ligne ConsentementHistorique par enfant, consentementAt daté', async () => {
  prisma.parent.findMany.mockResolvedValue([
    { id: 50, campeurId: 1, email: 'moi@parent.com' },
    { id: 51, campeurId: 2, email: 'moi@parent.com' },
  ]);
  const res = await consent(true);

  expect(res.status).toBe(200);
  expect(res.body).toEqual({ ok: true, consentementBiometrie: true });
  expect(prisma.parent.updateMany).toHaveBeenCalledWith({
    where: { email: 'moi@parent.com' },
    data: { consentementBiometrie: true, consentementAt: expect.any(Date) },
  });
  expect(prisma.consentementHistorique.createMany).toHaveBeenCalledWith({
    data: [
      { parentId: 50, campeurId: 1, parentEmail: 'moi@parent.com', type: 'BIOMETRIE', valeur: true, origine: 'PARENT' },
      { parentId: 51, campeurId: 2, parentEmail: 'moi@parent.com', type: 'BIOMETRIE', valeur: true, origine: 'PARENT' },
    ],
  });
  expect(demanderSuppressionGabarit).not.toHaveBeenCalled();
});

test('retrait — historique écrit, gabarit passé à demanderSuppressionGabarit, enrôlement annulé', async () => {
  prisma.parent.findMany.mockResolvedValue([{ id: 50, campeurId: 1, email: 'moi@parent.com' }]);
  prisma.campeur.findMany.mockResolvedValue([{ id: 1, compreFaceSubjectId: 'campeur-1' }]);
  // CompreFace en panne : la suppression part en file, la requête réussit quand même.
  demanderSuppressionGabarit.mockResolvedValue({ supprime: false, enFile: true });

  const res = await consent(false);

  expect(res.status).toBe(200);
  expect(prisma.parent.updateMany).toHaveBeenCalledWith({
    where: { email: 'moi@parent.com' },
    data: { consentementBiometrie: false, consentementAt: null },
  });
  expect(prisma.consentementHistorique.createMany).toHaveBeenCalledWith({
    data: [{ parentId: 50, campeurId: 1, parentEmail: 'moi@parent.com', type: 'BIOMETRIE', valeur: false, origine: 'PARENT' }],
  });
  expect(demanderSuppressionGabarit).toHaveBeenCalledWith('campeur-1');
  expect(compreface.supprimerSujet).not.toHaveBeenCalled(); // plus d'appel direct qui avale l'erreur
  expect(prisma.campeur.updateMany).toHaveBeenCalledWith({
    where: { id: { in: [1] } }, data: { compreFaceSubjectId: null, statut: 'AUCUN' },
  });
});

test('retrait — si la mise en file échoue, 500 et le sujet reste attaché au campeur (réessai possible)', async () => {
  prisma.parent.findMany.mockResolvedValue([{ id: 50, campeurId: 1, email: 'moi@parent.com' }]);
  prisma.campeur.findMany.mockResolvedValue([{ id: 1, compreFaceSubjectId: 'campeur-1' }]);
  demanderSuppressionGabarit.mockRejectedValue(new Error('base injoignable'));

  const res = await consent(false);
  expect(res.status).toBe(500);
  expect(prisma.campeur.updateMany).not.toHaveBeenCalled();
});

// ─── Aucun chemin disque vers les parents ─────────────────────────────────────────

test('GET /me, /photos, /notifications — aucun chemin disque dans les réponses', async () => {
  prisma.parent.findMany.mockResolvedValue([{
    id: 50, campeurId: 1, email: 'moi@parent.com',
    campeur: { id: 1, prenom: 'Théo', faceProfiles: [{ id: 9, type: 'SELFIE_STATION', fichierPath: '/data/photos/profiles/1-x.jpg' }] },
  }]);
  prisma.photo.findMany.mockResolvedValue([
    { id: 7, statut: 'APPROVED', fichierPath: '/data/photos/approved/7.jpg', thumbnailPath: '/data/photos/thumbs/7.jpg', tags: [] },
  ]);
  prisma.notification.findMany.mockResolvedValue([
    { id: 3, photoId: 7, photo: { thumbnailPath: '/data/photos/thumbs/7.jpg' } },
  ]);

  const me = await request(app).get('/api/parents/me').set('x-test-user', PARENT);
  const photos = await request(app).get('/api/parents/photos').set('x-test-user', PARENT);
  const notifs = await request(app).get('/api/parents/notifications').set('x-test-user', PARENT);

  for (const r of [me, photos, notifs]) {
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('/data/photos');
  }
  expect(me.body[0].campeur.faceProfiles).toEqual([{ id: 9, type: 'SELFIE_STATION' }]);
  expect(photos.body[0]).toEqual({ id: 7, statut: 'APPROVED', tags: [] });
  expect(notifs.body[0].photo.thumbnailPath).toBe(true); // la PWA n'en teste que la présence
});
