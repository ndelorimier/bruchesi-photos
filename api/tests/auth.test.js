// api/tests/auth.test.js — lien magique des parents (routes/auth.js)
// Les tests du middleware (requireAuth / requireRole) sont dans authMiddleware.test.js.
const request = require('supertest');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-32-chars-minimum-xxxx';

jest.mock('@prisma/client', () => {
  const m = {
    parent: { findFirst: jest.fn(), updateMany: jest.fn() },
    magicLink: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
    $connect: jest.fn(),
    $disconnect: jest.fn(),
  };
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/email', () => ({ sendMagicLink: jest.fn(), sendInvitation: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock('../src/services/push', () => ({ sendToParents: jest.fn() }));
jest.mock('../src/services/faceQueue', () => ({ startWorker: jest.fn() }));

const { app } = require('../src/server');
const { PrismaClient } = require('@prisma/client');
const { sendMagicLink } = require('../src/services/email');
const prisma = new PrismaClient();

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
// Laisse s'exécuter le travail lancé après la réponse HTTP.
const apresReponse = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

beforeEach(() => {
  jest.resetAllMocks();
  prisma.magicLink.create.mockResolvedValue({ id: 1 });
  prisma.magicLink.delete.mockResolvedValue({});
  sendMagicLink.mockResolvedValue();
});

test('« Marie@Gmail.com » trouve le compte « marie@gmail.com » (trim + minuscules, sans égard à la casse)', async () => {
  prisma.parent.findFirst.mockResolvedValue({ id: 5, email: 'marie@gmail.com' });
  const res = await request(app).post('/api/auth/magic-link').send({ email: '  Marie@Gmail.com ' });
  await apresReponse();

  expect(res.status).toBe(200);
  expect(prisma.parent.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { email: { equals: 'marie@gmail.com', mode: 'insensitive' } } })
  );
  expect(sendMagicLink).toHaveBeenCalledWith('marie@gmail.com', expect.any(String));
});

test('le jeton envoyé est aléatoire (256 bits) et seul son SHA-256 est enregistré', async () => {
  prisma.parent.findFirst.mockResolvedValue({ id: 5, email: 'marie@gmail.com' });
  await request(app).post('/api/auth/magic-link').send({ email: 'marie@gmail.com' });
  await apresReponse();

  const jeton = sendMagicLink.mock.calls[0][1];
  expect(Buffer.from(jeton, 'base64url')).toHaveLength(32);
  const { data } = prisma.magicLink.create.mock.calls[0][0];
  expect(data.tokenHash).toBe(sha256(jeton));
  expect(data.token).toBeUndefined();
  expect(JSON.stringify(data)).not.toContain(jeton);
  // lien de connexion : 24 heures
  expect(data.expiresAt.getTime() - Date.now()).toBeGreaterThan(23.9 * 3600 * 1000);
  expect(data.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3600 * 1000);
});

test('même réponse pour un courriel inconnu et un courriel connu, sans attendre l\'envoi', async () => {
  // L'envoi ne se termine JAMAIS : si la route l'attendait, la requête resterait bloquée.
  sendMagicLink.mockReturnValue(new Promise(() => {}));
  prisma.parent.findFirst.mockResolvedValueOnce({ id: 5, email: 'marie@gmail.com' });
  const connu = await request(app).post('/api/auth/magic-link').send({ email: 'marie@gmail.com' });

  prisma.parent.findFirst.mockResolvedValueOnce(null);
  const inconnu = await request(app).post('/api/auth/magic-link').send({ email: 'personne@gmail.com' });
  await apresReponse();

  expect(connu.status).toBe(200);
  expect(inconnu.status).toBe(200);
  expect(inconnu.body).toEqual(connu.body);
  expect(prisma.magicLink.create).toHaveBeenCalledTimes(1);
  expect(sendMagicLink).toHaveBeenCalledTimes(1);
});

test('échec de l\'envoi : journalisé, jamais de 500, lien inutilisable retiré', async () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  sendMagicLink.mockRejectedValue(new Error('SMTP en panne'));
  prisma.parent.findFirst.mockResolvedValue({ id: 5, email: 'marie@gmail.com' });
  const res = await request(app).post('/api/auth/magic-link').send({ email: 'marie@gmail.com' });
  await apresReponse();

  expect(res.status).toBe(200);
  expect(err).toHaveBeenCalled();
  expect(prisma.magicLink.delete).toHaveBeenCalledWith({ where: { id: 1 } });
  err.mockRestore();
});

test('courriel absent ou mal formé → 400', async () => {
  expect((await request(app).post('/api/auth/magic-link').send({})).status).toBe(400);
  expect((await request(app).post('/api/auth/magic-link').send({ email: 'pas-un-courriel' })).status).toBe(400);
  expect((await request(app).post('/api/auth/magic-link').send({ email: { $ne: '' } })).status).toBe(400);
  expect(prisma.parent.findFirst).not.toHaveBeenCalled();
});

test('GET /verify — recherche par tokenHash, émet une session parent', async () => {
  prisma.magicLink.findUnique.mockResolvedValue({
    id: 1, usedAt: null, expiresAt: new Date(Date.now() + 3600000), parent: { id: 5, email: 'marie@gmail.com' },
  });
  const res = await request(app).get('/api/auth/verify').query({ token: 'jeton-recu-par-courriel' });

  expect(res.status).toBe(200);
  expect(prisma.magicLink.findUnique).toHaveBeenCalledWith(
    expect.objectContaining({ where: { tokenHash: sha256('jeton-recu-par-courriel') } })
  );
  expect(jwt.verify(res.body.token, process.env.JWT_SECRET)).toMatchObject({ email: 'marie@gmail.com', type: 'parent' });
  expect(prisma.magicLink.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { usedAt: expect.any(Date) } });
});

test('GET /verify — l\'ancien `token` en clair (cuid) ne valide pas', async () => {
  // Une ligne existe avec token = ce cuid ; elle ne doit être trouvée par AUCUNE requête.
  const cuid = 'clx0a1b2c3d4e5f6g7h8i9j0k';
  prisma.magicLink.findUnique.mockImplementation(async ({ where }) =>
    (where.token === cuid || where.tokenHash === cuid)
      ? { id: 1, usedAt: null, expiresAt: new Date(Date.now() + 3600000), parent: { id: 5, email: 'marie@gmail.com' } }
      : null);
  const res = await request(app).get('/api/auth/verify').query({ token: cuid });

  expect(res.status).toBe(401);
  expect(res.body.token).toBeUndefined();
  for (const [args] of prisma.magicLink.findUnique.mock.calls) {
    expect(Object.keys(args.where)).toEqual(['tokenHash']);
  }
});

test('GET /verify — lien expiré → 401', async () => {
  prisma.magicLink.findUnique.mockResolvedValue({
    id: 1, usedAt: null, expiresAt: new Date(Date.now() - 1000), parent: { id: 5, email: 'marie@gmail.com' },
  });
  expect((await request(app).get('/api/auth/verify').query({ token: 'x' })).status).toBe(401);
});

test('GET /verify — règle de réutilisation inchangée : accepté 59 min après le 1er usage, refusé après 61 min', async () => {
  const lien = (minutes) => ({
    id: 1, usedAt: new Date(Date.now() - minutes * 60000), expiresAt: new Date(Date.now() + 3600000),
    parent: { id: 5, email: 'marie@gmail.com' },
  });
  prisma.magicLink.findUnique.mockResolvedValue(lien(59));
  expect((await request(app).get('/api/auth/verify').query({ token: 'x' })).status).toBe(200);
  expect(prisma.magicLink.update).not.toHaveBeenCalled(); // usedAt n'est pas repoussé

  prisma.magicLink.findUnique.mockResolvedValue(lien(61));
  expect((await request(app).get('/api/auth/verify').query({ token: 'x' })).status).toBe(401);
});

test('GET /verify — jeton absent ou en tableau → 400', async () => {
  expect((await request(app).get('/api/auth/verify')).status).toBe(400);
  expect((await request(app).get('/api/auth/verify?token=a&token=b')).status).toBe(400);
  expect(prisma.magicLink.findUnique).not.toHaveBeenCalled();
});
