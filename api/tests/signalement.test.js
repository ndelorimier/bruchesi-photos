const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-32-chars-minimum-xxxx';
process.env.PHOTOS_PATH = '/tmp/test-photos';

jest.mock('@prisma/client', () => {
  const m = {
    photo: { findUnique: jest.fn() },
    signalement: { findFirst: jest.fn(), create: jest.fn() },
    parent: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue({ id: 10 }) },
    employe: { findUnique: jest.fn().mockResolvedValue({ id: 99, role: 'APPROBATEUR', tokenVersion: 0 }) },
    $connect: jest.fn(),
    $disconnect: jest.fn(),
  };
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/push', () => ({ sendToParents: jest.fn() }));
jest.mock('../src/services/faceQueue', () => ({ startWorker: jest.fn() }));

const { app } = require('../src/server');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const SECRET = 'test-secret-32-chars-minimum-xxxx';
const parentToken = jwt.sign({ type: 'parent', email: 'moi@x.ca' }, SECRET);
const employeToken = jwt.sign({ id: 99, type: 'employe', role: 'APPROBATEUR' }, SECRET);
const signaler = (id, corps, token = parentToken) =>
  request(app).post(`/api/photos/${id}/signalement`).set('Authorization', `Bearer ${token}`).send(corps);

// Photo approuvée où l'enfant du parent connecté (ligne Parent 10) est étiqueté.
const photoDeMonEnfant = {
  id: 7, statut: 'APPROVED',
  tags: [{ campeur: { prenom: 'Léa', parents: [{ id: 10, email: 'moi@x.ca' }] } }],
};
const photoDunAutre = {
  id: 8, statut: 'APPROVED',
  tags: [{ campeur: { prenom: 'Tom', parents: [{ id: 20, email: 'autre@x.ca' }] } }],
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.parent.findMany.mockResolvedValue([{ id: 10 }]);
  prisma.signalement.findFirst.mockResolvedValue(null);
  prisma.signalement.create.mockImplementation(async ({ data }) => ({
    id: 1, statut: 'OUVERT', createdAt: new Date('2027-07-01T12:00:00Z'), ...data,
  }));
});

test('signalement créé pour une photo de son enfant', async () => {
  prisma.photo.findUnique.mockResolvedValue(photoDeMonEnfant);
  const res = await signaler(7, { motif: 'PAS_MON_ENFANT', commentaire: '  Ce n\'est pas elle.  ' });
  expect(res.status).toBe(201);
  expect(res.body).toEqual({
    id: 1, photoId: 7, motif: 'PAS_MON_ENFANT', commentaire: 'Ce n\'est pas elle.',
    statut: 'OUVERT', createdAt: '2027-07-01T12:00:00.000Z', dejaSignale: false,
  });
  expect(prisma.signalement.create).toHaveBeenCalledWith({
    data: { photoId: 7, parentId: 10, motif: 'PAS_MON_ENFANT', commentaire: 'Ce n\'est pas elle.' },
  });
});

test('signalement refusé si la photo n\'est pas celle de son enfant → 403', async () => {
  prisma.photo.findUnique.mockResolvedValue(photoDunAutre);
  const res = await signaler(8, { motif: 'DEMANDE_RETRAIT' });
  expect(res.status).toBe(403);
  expect(prisma.signalement.create).not.toHaveBeenCalled();
});

test('signalement refusé si la photo n\'est pas approuvée ou n\'existe pas → 404', async () => {
  prisma.photo.findUnique.mockResolvedValue({ ...photoDeMonEnfant, statut: 'PENDING' });
  expect((await signaler(7, { motif: 'AUTRE' })).status).toBe(404);
  prisma.photo.findUnique.mockResolvedValue(null);
  expect((await signaler(7, { motif: 'AUTRE' })).status).toBe(404);
  expect(prisma.signalement.create).not.toHaveBeenCalled();
});

test('signalement en double → l\'existant est renvoyé, pas de seconde ligne', async () => {
  prisma.photo.findUnique.mockResolvedValue(photoDeMonEnfant);
  prisma.signalement.findFirst.mockResolvedValue({
    id: 3, photoId: 7, parentId: 10, motif: 'PAS_MON_ENFANT', commentaire: null,
    statut: 'OUVERT', createdAt: new Date('2027-07-01T12:00:00Z'),
  });
  const res = await signaler(7, { motif: 'AUTRE', commentaire: 'encore' });
  expect(res.status).toBe(200);
  expect(res.body.id).toBe(3);
  expect(res.body.dejaSignale).toBe(true);
  expect(res.body.motif).toBe('PAS_MON_ENFANT');
  expect(prisma.signalement.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { photoId: 7, parentId: { in: [10] }, statut: 'OUVERT' },
  }));
  expect(prisma.signalement.create).not.toHaveBeenCalled();
});

test('motif hors énumération ou commentaire trop long → 400', async () => {
  prisma.photo.findUnique.mockResolvedValue(photoDeMonEnfant);
  expect((await signaler(7, { motif: 'N_IMPORTE_QUOI' })).status).toBe(400);
  expect((await signaler(7, {})).status).toBe(400);
  expect((await signaler(7, { motif: { in: ['AUTRE'] } })).status).toBe(400);
  expect((await signaler(7, { motif: 'AUTRE', commentaire: 'x'.repeat(501) })).status).toBe(400);
  expect((await signaler(7, { motif: 'AUTRE', commentaire: 'x'.repeat(500) })).status).toBe(201);
  expect(prisma.signalement.create).toHaveBeenCalledTimes(1);
});

test('route réservée aux parents', async () => {
  const res = await signaler(7, { motif: 'AUTRE' }, employeToken);
  expect(res.status).toBe(403);
  expect((await request(app).post('/api/photos/7/signalement').send({ motif: 'AUTRE' })).status).toBe(401);
});
