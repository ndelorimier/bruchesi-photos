// api/tests/authMiddleware.test.js — révocation des sessions (middleware/auth.js)
const jwt = require('jsonwebtoken');
const SECRET = 'test-secret-32-chars-minimum-xxxx';
process.env.JWT_SECRET = SECRET;

jest.mock('@prisma/client', () => {
  const m = {
    employe: { findUnique: jest.fn() },
    parent: { findFirst: jest.fn() },
  };
  return { PrismaClient: jest.fn(() => m) };
});

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { requireAuth, requireRole, signerJetonEmploye } = require('../src/middleware/auth');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

async function appeler(token) {
  const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const res = mockRes();
  const next = jest.fn();
  await requireAuth(req, res, next);
  return { req, res, next };
}

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.JWT_EXPIRES_IN;
});

test('requireAuth refuse une requête sans jeton', async () => {
  const { res, next } = await appeler(null);
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
  expect(prisma.employe.findUnique).not.toHaveBeenCalled();
});

test('requireAuth refuse un jeton mal signé, sans lire la base', async () => {
  const { res, next } = await appeler(jwt.sign({ id: 1, type: 'employe' }, 'autre-secret'));
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
  expect(prisma.employe.findUnique).not.toHaveBeenCalled();
});

test('employé : jeton valide accepté, une seule lecture minimale en base', async () => {
  prisma.employe.findUnique.mockResolvedValue({ id: 7, role: 'ADMIN', tokenVersion: 2 });
  const { req, next } = await appeler(signerJetonEmploye({ id: 7, role: 'ADMIN', tokenVersion: 2 }));
  expect(next).toHaveBeenCalled();
  expect(req.user).toMatchObject({ id: 7, type: 'employe', role: 'ADMIN' });
  expect(prisma.employe.findUnique).toHaveBeenCalledTimes(1);
  expect(prisma.employe.findUnique).toHaveBeenCalledWith({
    where: { id: 7 },
    select: { id: true, role: true, tokenVersion: true },
  });
});

test('employé supprimé → 401 à la requête suivante', async () => {
  prisma.employe.findUnique.mockResolvedValue(null);
  const { res, next } = await appeler(signerJetonEmploye({ id: 7, role: 'ADMIN', tokenVersion: 0 }));
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
});

test('rôle rétrogradé en base → droits réduits tout de suite, malgré un ancien jeton ADMIN', async () => {
  prisma.employe.findUnique.mockResolvedValue({ id: 7, role: 'PHOTOGRAPHE', tokenVersion: 0 });
  const { req, next } = await appeler(signerJetonEmploye({ id: 7, role: 'ADMIN', tokenVersion: 0 }));
  expect(next).toHaveBeenCalled();
  expect(req.user.role).toBe('PHOTOGRAPHE');

  const res = mockRes();
  const suite = jest.fn();
  requireRole('ADMIN')(req, res, suite);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(suite).not.toHaveBeenCalled();
});

test('changement de mot de passe (tokenVersion incrémenté) → ancien jeton refusé', async () => {
  const ancien = signerJetonEmploye({ id: 7, role: 'ADMIN', tokenVersion: 0 });
  prisma.employe.findUnique.mockResolvedValue({ id: 7, role: 'ADMIN', tokenVersion: 1 });
  const { res, next } = await appeler(ancien);
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
});

test('jeton émis avant le déploiement (sans revendication) accepté tant que tokenVersion vaut 0', async () => {
  const ancien = jwt.sign({ id: 7, type: 'employe', role: 'APPROBATEUR' }, SECRET);
  prisma.employe.findUnique.mockResolvedValue({ id: 7, role: 'APPROBATEUR', tokenVersion: 0 });
  const ok = await appeler(ancien);
  expect(ok.next).toHaveBeenCalled();

  prisma.employe.findUnique.mockResolvedValue({ id: 7, role: 'APPROBATEUR', tokenVersion: 1 });
  const ko = await appeler(ancien);
  expect(ko.res.status).toHaveBeenCalledWith(401);
  expect(ko.next).not.toHaveBeenCalled();
});

test('parent : accepté si une ligne Parent existe encore (recherche par courriel)', async () => {
  prisma.parent.findFirst.mockResolvedValue({ id: 3 });
  const { req, next } = await appeler(jwt.sign({ email: 'marie@gmail.com', type: 'parent' }, SECRET));
  expect(next).toHaveBeenCalled();
  expect(req.user).toMatchObject({ email: 'marie@gmail.com', type: 'parent' });
  expect(prisma.parent.findFirst).toHaveBeenCalledWith({ where: { email: 'marie@gmail.com' }, select: { id: true } });
});

test('parent supprimé → 401', async () => {
  prisma.parent.findFirst.mockResolvedValue(null);
  const { res, next } = await appeler(jwt.sign({ email: 'marie@gmail.com', type: 'parent' }, SECRET));
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
});

test('parent : ancien jeton { id } → recherche par id', async () => {
  prisma.parent.findFirst.mockResolvedValue({ id: 42 });
  const { next } = await appeler(jwt.sign({ id: 42, type: 'parent' }, SECRET));
  expect(next).toHaveBeenCalled();
  expect(prisma.parent.findFirst).toHaveBeenCalledWith({ where: { id: 42 }, select: { id: true } });
});

test('jeton sans type connu → 401', async () => {
  const { res, next } = await appeler(jwt.sign({ id: 1, role: 'ADMIN' }, SECRET));
  expect(res.status).toHaveBeenCalledWith(401);
  expect(next).not.toHaveBeenCalled();
});

test('panne de base → 500, jamais d\'accès accordé', async () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  prisma.employe.findUnique.mockRejectedValue(new Error('db down'));
  const { res, next } = await appeler(signerJetonEmploye({ id: 7, role: 'ADMIN', tokenVersion: 0 }));
  expect(res.status).toHaveBeenCalledWith(500);
  expect(next).not.toHaveBeenCalled();
  err.mockRestore();
});

test('durée de session : 7 jours par défaut, réglable par JWT_EXPIRES_IN', () => {
  const duree = (t) => { const p = jwt.decode(t); return p.exp - p.iat; };
  expect(duree(signerJetonEmploye({ id: 1, role: 'ADMIN', tokenVersion: 0 }))).toBe(7 * 24 * 3600);
  process.env.JWT_EXPIRES_IN = '12h';
  expect(duree(signerJetonEmploye({ id: 1, role: 'ADMIN', tokenVersion: 0 }))).toBe(12 * 3600);
});

test('requireRole bloque un rôle non autorisé', () => {
  const res = mockRes();
  const next = jest.fn();
  requireRole('ADMIN')({ user: { type: 'parent' } }, res, next);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(next).not.toHaveBeenCalled();
});

test('requireRole laisse passer le bon rôle', () => {
  const next = jest.fn();
  requireRole('ADMIN')({ user: { type: 'employe', role: 'ADMIN' } }, mockRes(), next);
  expect(next).toHaveBeenCalled();
});
