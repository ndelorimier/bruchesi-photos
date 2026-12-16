const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-32-chars-minimum-xxxx';
process.env.PHOTOS_PATH = '/tmp/test-photos';

jest.mock('@prisma/client', () => {
  const m = {
    photo: { create: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    photoTag: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    visage: { findMany: jest.fn(), update: jest.fn() },
    campeur: { findMany: jest.fn() },
    notification: { create: jest.fn(), createMany: jest.fn() },
    parent: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    // relecture de l'employé par requireAuth (existence, rôle, version de jeton)
    employe: { findUnique: jest.fn().mockResolvedValue({ id: 99, role: 'APPROBATEUR', tokenVersion: 0 }) },
    pushSubscription: { findMany: jest.fn() },
    $connect: jest.fn(),
    $disconnect: jest.fn(),
  };
  // Transaction interactive : la fonction reçoit le client lui-même.
  m.$transaction = jest.fn(async (arg) => (typeof arg === 'function' ? arg(m) : Promise.all(arg)));
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/push', () => ({ sendToParents: jest.fn() }));
jest.mock('../src/services/faceQueue', () => ({ startWorker: jest.fn() }));

const { app } = require('../src/server');
const { PrismaClient } = require('@prisma/client');
const { sendToParents } = require('../src/services/push');
const prisma = new PrismaClient();

const approbateurToken = jwt.sign({ id: 99, type: 'employe', role: 'APPROBATEUR' }, 'test-secret-32-chars-minimum-xxxx');
const auth = (r) => r.set('Authorization', `Bearer ${approbateurToken}`);

// Laisse se terminer le travail lancé après la réponse HTTP (notifications).
const apresReponse = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.photo.findMany.mockResolvedValue([]);
  prisma.photo.updateMany.mockResolvedValue({ count: 1 });
  prisma.photoTag.deleteMany.mockResolvedValue({ count: 0 });
  prisma.photoTag.createMany.mockResolvedValue({ count: 0 });
  prisma.campeur.findMany.mockResolvedValue([]);
  prisma.parent.findMany.mockResolvedValue([]);
  prisma.notification.create.mockResolvedValue({});
  sendToParents.mockResolvedValue({ envoyees: 0, echecs: 0, supprimes: 0 });
});

test('GET /api/photos/pending retourne la file d\'approbation', async () => {
  prisma.photo.findMany.mockResolvedValue([
    { id: 1, fichierPath: '/photos/pending/a.jpg', statut: 'PENDING', tags: [] },
  ]);
  const res = await auth(request(app).get('/api/photos/pending'));
  expect(res.status).toBe(200);
  expect(res.body).toHaveLength(1);
});

test('reject : une photo en attente est rejetée, gardée par le statut', async () => {
  const res = await auth(request(app).post('/api/photos/1/reject'));
  expect(res.status).toBe(200);
  expect(prisma.photo.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 1, statut: 'PENDING' },
    data: expect.objectContaining({ statut: 'REJECTED', approuveParId: 99 }),
  }));
});

test('reject : 409 si un collègue a déjà approuvé, 404 si la photo n\'existe pas', async () => {
  prisma.photo.updateMany.mockResolvedValue({ count: 0 });
  prisma.photo.findUnique.mockResolvedValueOnce({ statut: 'APPROVED' }).mockResolvedValueOnce(null);
  const deja = await auth(request(app).post('/api/photos/1/reject'));
  expect(deja.status).toBe(409);
  expect(deja.body.statut).toBe('APPROVED');
  const absente = await auth(request(app).post('/api/photos/2/reject'));
  expect(absente.status).toBe(404);
});

test('POST /api/photos/:id/approve met à jour le statut', async () => {
  prisma.photo.findUnique
    .mockResolvedValueOnce({ id: 1, statut: 'PENDING' })
    .mockResolvedValueOnce({ id: 1, statut: 'APPROVED', tags: [] });

  const res = await auth(request(app).post('/api/photos/1/approve'));
  expect(res.status).toBe(200);
  expect(res.body.statut).toBe('APPROVED');
  // Passage gardé par le statut : seule une photo PENDING est approuvée.
  expect(prisma.photo.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 1, statut: 'PENDING' },
    data: expect.objectContaining({ statut: 'APPROVED', approuveParId: 99 }),
  }));
  // Sans `tags` dans le corps, les étiquettes de l'IA ne sont pas touchées.
  expect(prisma.photoTag.deleteMany).not.toHaveBeenCalled();
  await apresReponse();
});

test('approve : étiquettes remplacées et statut changé dans UNE transaction', async () => {
  prisma.photo.findUnique
    .mockResolvedValueOnce({ id: 1, statut: 'PENDING' })
    .mockResolvedValueOnce({ id: 1, statut: 'APPROVED', tags: [] });
  prisma.campeur.findMany.mockResolvedValue([{ id: 5 }, { id: 6 }]);

  const res = await auth(request(app).post('/api/photos/1/approve'))
    .send({ tags: [{ campeurId: 5, confidence: 1 }, { campeurId: 6 }, { campeurId: 5, confidence: 0.4 }] });
  expect(res.status).toBe(200);
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  expect(prisma.photoTag.deleteMany).toHaveBeenCalledWith({ where: { photoId: 1 } });
  // dédoublonné par campeur ; confiance absente → 1
  expect(prisma.photoTag.createMany).toHaveBeenCalledWith({
    data: [
      { photoId: 1, campeurId: 5, confidence: 0.4, confirmeParHumain: true },
      { photoId: 1, campeurId: 6, confidence: 1, confirmeParHumain: true },
    ],
  });
  await apresReponse();
});

test('approve : campeurId inexistant → 400 et étiquettes intactes', async () => {
  prisma.photo.findUnique.mockResolvedValue({ id: 1, statut: 'PENDING' });
  prisma.campeur.findMany.mockResolvedValue([{ id: 5 }]); // 777 n'existe pas

  const res = await auth(request(app).post('/api/photos/1/approve'))
    .send({ tags: [{ campeurId: 5, confidence: 1 }, { campeurId: 777, confidence: 1 }] });
  expect(res.status).toBe(400);
  expect(res.body.campeurIdsInvalides).toEqual([777]);
  expect(prisma.$transaction).not.toHaveBeenCalled();
  expect(prisma.photoTag.deleteMany).not.toHaveBeenCalled();
  expect(prisma.photoTag.createMany).not.toHaveBeenCalled();
  expect(prisma.photo.updateMany).not.toHaveBeenCalled();
});

test('approve : ré-approbation d\'une photo déjà approuvée → 409', async () => {
  prisma.photo.findUnique.mockResolvedValue({ id: 1, statut: 'APPROVED' });
  const res = await auth(request(app).post('/api/photos/1/approve')).send({ tags: [] });
  expect(res.status).toBe(409);
  expect(res.body.statut).toBe('APPROVED');
  expect(prisma.$transaction).not.toHaveBeenCalled();
  expect(prisma.photoTag.deleteMany).not.toHaveBeenCalled();
});

test('approve : photo traitée entre la lecture et l\'écriture → 409, rien d\'écrit', async () => {
  prisma.photo.findUnique.mockResolvedValue({ id: 1, statut: 'PENDING' });
  prisma.photo.updateMany.mockResolvedValue({ count: 0 });
  const res = await auth(request(app).post('/api/photos/1/approve')).send({ tags: [] });
  expect(res.status).toBe(409);
  expect(prisma.photoTag.deleteMany).not.toHaveBeenCalled();
});

test('approve : push envoyé après la réponse, seulement pour un couple (parent, photo) nouveau', async () => {
  const approuvee = {
    id: 1, statut: 'APPROVED',
    tags: [{ campeur: { prenom: 'Léa', parents: [{ id: 10, email: 'p@x.ca' }] } }],
  };
  prisma.photo.findUnique
    .mockResolvedValueOnce({ id: 1, statut: 'PENDING' })
    .mockResolvedValueOnce(approuvee);
  prisma.photo.findMany.mockResolvedValue([approuvee]);
  prisma.parent.findMany.mockResolvedValue([{ id: 10, email: 'p@x.ca' }, { id: 11, email: 'p@x.ca' }]);
  // Le push ne se termine jamais : la réponse HTTP ne doit pas l'attendre.
  sendToParents.mockReturnValue(new Promise(() => {}));

  const res = await auth(request(app).post('/api/photos/1/approve'));
  expect(res.status).toBe(200);
  await apresReponse();
  expect(prisma.notification.create).toHaveBeenCalledWith({ data: { parentId: 10, photoId: 1, type: 'new_photo' } });
  expect(sendToParents).toHaveBeenCalledTimes(1);
  expect(sendToParents).toHaveBeenCalledWith([10, 11], expect.objectContaining({ photoId: 1 }));
});

test('approve : couple (parent, photo) déjà notifié (contrainte unique) → aucun push', async () => {
  const approuvee = {
    id: 1, statut: 'APPROVED',
    tags: [{ campeur: { prenom: 'Léa', parents: [{ id: 10, email: 'p@x.ca' }] } }],
  };
  prisma.photo.findUnique
    .mockResolvedValueOnce({ id: 1, statut: 'PENDING' })
    .mockResolvedValueOnce(approuvee);
  prisma.photo.findMany.mockResolvedValue([approuvee]);
  prisma.parent.findMany.mockResolvedValue([{ id: 10, email: 'p@x.ca' }]);
  prisma.notification.create.mockRejectedValue(Object.assign(new Error('Unique constraint'), { code: 'P2002' }));

  const res = await auth(request(app).post('/api/photos/1/approve'));
  expect(res.status).toBe(200);
  await apresReponse();
  expect(prisma.notification.create).toHaveBeenCalledTimes(1);
  expect(sendToParents).not.toHaveBeenCalled();
});

test('approve-bulk : id inexistant et photo REJECTED ignorés, les autres approuvées', async () => {
  // 1 et 2 PENDING, 3 REJECTED, 4 déjà APPROVED, 999 inexistante
  prisma.photo.findMany.mockResolvedValueOnce([
    { id: 1, statut: 'PENDING' }, { id: 2, statut: 'PENDING' },
    { id: 3, statut: 'REJECTED' }, { id: 4, statut: 'APPROVED' },
  ]);
  prisma.campeur.findMany.mockResolvedValue([{ id: 5 }]);
  prisma.photo.findUnique.mockResolvedValue({ id: 0, statut: 'APPROVED', tags: [] });

  const res = await auth(request(app).post('/api/photos/approve-bulk')).send({
    items: [
      { id: 1, campeurIds: [5] },
      { id: 999, campeurIds: [5] },
      { id: 3, campeurIds: [5] },
      { id: 4, campeurIds: [5] },
      { id: 'abc', campeurIds: [5] },
      { id: 2, campeurIds: [5] },
    ],
  });
  expect(res.status).toBe(200);
  expect(res.body.ok).toBe(true);
  expect(res.body.approuvees).toBe(2); // champ d'origine : un nombre
  expect(res.body.approuveesIds).toEqual([1, 2]);
  expect(res.body.ignorees).toEqual(expect.arrayContaining([
    { id: 999, raison: 'INTROUVABLE' },
    { id: 3, raison: 'REJETEE' },
    { id: 4, raison: 'DEJA_APPROUVEE' },
    { id: 'abc', raison: 'ID_INVALIDE' },
  ]));
  expect(res.body.ignorees).toHaveLength(4);
  // Seules les photos 1 et 2 ont été écrites.
  const ecrites = prisma.photo.updateMany.mock.calls.map(c => c[0].where);
  expect(ecrites).toEqual([{ id: 1, statut: 'PENDING' }, { id: 2, statut: 'PENDING' }]);
  expect(prisma.photoTag.deleteMany.mock.calls.map(c => c[0].where.photoId)).toEqual([1, 2]);
  await apresReponse();
});

test('approve-bulk : campeur inexistant → photo ignorée, le lot continue', async () => {
  prisma.photo.findMany.mockResolvedValueOnce([{ id: 1, statut: 'PENDING' }, { id: 2, statut: 'PENDING' }]);
  prisma.campeur.findMany.mockResolvedValue([{ id: 5 }]);
  prisma.photo.findUnique.mockResolvedValue({ id: 0, statut: 'APPROVED', tags: [] });

  const res = await auth(request(app).post('/api/photos/approve-bulk')).send({
    items: [{ id: 1, campeurIds: [5, 777] }, { id: 2, campeurIds: [5] }],
  });
  expect(res.status).toBe(200);
  expect(res.body.approuveesIds).toEqual([2]);
  expect(res.body.ignorees).toEqual([{ id: 1, raison: 'CAMPEUR_INVALIDE' }]);
  await apresReponse();
});

test('service des fichiers : Cache-Control privé, lié au jeton', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruchesi-cache-'));
  const fichier = path.join(dir, 'a.jpg');
  fs.writeFileSync(fichier, 'contenu');
  prisma.photo.findUnique.mockResolvedValue({ id: 1, statut: 'APPROVED', fichierPath: fichier, thumbnailPath: fichier, tags: [] });

  const res = await auth(request(app).get('/api/photos/file/1/thumb'));
  expect(res.status).toBe(200);
  expect(res.headers['cache-control']).toBe('private, max-age=3600');
  expect(res.headers.vary).toMatch(/Authorization/);
  expect(res.headers.etag || res.headers['last-modified']).toBeTruthy();
  fs.rmSync(dir, { recursive: true, force: true });
});
