jest.mock('../src/services/compreface', () => ({
  reconnaitre: jest.fn(),
}));
jest.mock('sharp', () => jest.fn(() => ({
  metadata: jest.fn().mockResolvedValue({ width: 1000, height: 800 }),
})));
jest.mock('@prisma/client', () => {
  const mockPrisma = {
    photo: { findFirst: jest.fn(), update: jest.fn() },
    campeur: { findMany: jest.fn() },
    visage: { deleteMany: jest.fn(), create: jest.fn() },
  };
  return { PrismaClient: jest.fn(() => mockPrisma) };
});

const { processPhoto } = require('../src/services/faceQueue');
const compreface = require('../src/services/compreface');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

beforeEach(() => {
  jest.clearAllMocks();
  prisma.photo.update.mockResolvedValue({});
  prisma.campeur.findMany.mockResolvedValue([]);
  prisma.visage.deleteMany.mockResolvedValue({});
  prisma.visage.create.mockResolvedValue({});
});

test('crée un visage reconnu (campeurId) si similarity >= 0.6, boîte en fractions 0..1', async () => {
  prisma.campeur.findMany.mockResolvedValue([
    { id: 1, compreFaceSubjectId: 'theo-t', prenom: 'Théo' },
  ]);
  compreface.reconnaitre.mockResolvedValue([
    { box: { x_min: 100, y_min: 80, x_max: 300, y_max: 400 }, subjects: [{ subject: 'theo-t', similarity: 0.92 }] },
  ]);

  await processPhoto({ id: 42, fichierPath: '/data/photos/pending/test.jpg' }, prisma);

  expect(prisma.visage.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        photoId: 42, campeurId: 1, similarity: 0.92,
        xMin: 0.1, yMin: 0.1, xMax: 0.3, yMax: 0.5,
      }),
    })
  );
});

test('crée un visage NON reconnu (campeurId null) si similarity < 0.6', async () => {
  prisma.campeur.findMany.mockResolvedValue([
    { id: 2, compreFaceSubjectId: 'emma-b', prenom: 'Emma' },
  ]);
  compreface.reconnaitre.mockResolvedValue([
    { box: { x_min: 0, y_min: 0, x_max: 100, y_max: 100 }, subjects: [{ subject: 'emma-b', similarity: 0.55 }] },
  ]);

  await processPhoto({ id: 43, fichierPath: '/data/photos/pending/test2.jpg' }, prisma);

  expect(prisma.visage.create).toHaveBeenCalledWith(
    expect.objectContaining({ data: expect.objectContaining({ photoId: 43, campeurId: null }) })
  );
});

test('marque la photo iaTraitee=true même sans visage détecté', async () => {
  compreface.reconnaitre.mockResolvedValue([]);

  await processPhoto({ id: 44, fichierPath: '/data/photos/pending/test3.jpg' }, prisma);

  expect(prisma.photo.update).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: 44 }, data: { iaTraitee: true } })
  );
});
