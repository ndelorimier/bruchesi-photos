const request = require('supertest');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-32-chars-minimum-xxxx';

jest.mock('@prisma/client', () => {
  const m = {
    employe: { findUnique: jest.fn(), update: jest.fn() },
    parent: { findFirst: jest.fn() },
    passwordReset: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn((arr) => Promise.all(arr)),
    $connect: jest.fn(),
    $disconnect: jest.fn(),
  };
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/email', () => ({ sendMagicLink: jest.fn(), sendPasswordReset: jest.fn() }));
jest.mock('../src/services/push', () => ({ sendToParents: jest.fn() }));
jest.mock('../src/services/faceQueue', () => ({ startWorker: jest.fn() }));

const { app } = require('../src/server');
const { PrismaClient } = require('@prisma/client');
const { sendPasswordReset } = require('../src/services/email');
const prisma = new PrismaClient();

const SECRET = process.env.JWT_SECRET;
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
// Laisse s'exécuter le travail lancé après la réponse HTTP.
const apresReponse = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
// Coût bcrypt réduit : seul le format compte pour bcrypt.compare.
const HASH_ANCIEN = bcrypt.hashSync('ancien-mdp', 4);

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((arr) => Promise.all(arr));
  prisma.passwordReset.create.mockResolvedValue({ id: 1 });
  sendPasswordReset.mockResolvedValue();
});

// ---------------------------------------------------------------- connexion

test('POST /login — « Admin@X.ca » trouve « admin@x.ca » ; le jeton porte tokenVersion', async () => {
  prisma.employe.findUnique.mockResolvedValue({ id: 9, email: 'admin@x.ca', prenom: 'Ada', role: 'ADMIN', tokenVersion: 3, passwordHash: HASH_ANCIEN });
  const res = await request(app).post('/api/employes/login').send({ email: '  Admin@X.ca ', password: 'ancien-mdp' });

  expect(res.status).toBe(200);
  expect(prisma.employe.findUnique).toHaveBeenCalledWith({ where: { email: 'admin@x.ca' } });
  expect(res.body).toMatchObject({ role: 'ADMIN', prenom: 'Ada' });
  const payload = jwt.verify(res.body.token, SECRET);
  expect(payload).toMatchObject({ id: 9, type: 'employe', role: 'ADMIN', tokenVersion: 3 });
  expect(payload.exp - payload.iat).toBe(7 * 24 * 3600); // durée de session inchangée
});

test('POST /login — compte inconnu et mauvais mot de passe : même 401', async () => {
  prisma.employe.findUnique.mockResolvedValue(null);
  const inconnu = await request(app).post('/api/employes/login').send({ email: 'x@x.ca', password: 'peu-importe' });
  prisma.employe.findUnique.mockResolvedValue({ id: 9, email: 'admin@x.ca', role: 'ADMIN', tokenVersion: 0, passwordHash: HASH_ANCIEN });
  const mauvais = await request(app).post('/api/employes/login').send({ email: 'admin@x.ca', password: 'mauvais' });

  expect(inconnu.status).toBe(401);
  expect(mauvais.status).toBe(401);
  expect(inconnu.body).toEqual(mauvais.body);
});

// ------------------------------------------------- changement de mot de passe

test('PUT /password — incrémente tokenVersion, l\'ancien jeton tombe, le nouveau jeton renvoyé fonctionne', async () => {
  const ancienJeton = jwt.sign({ id: 9, type: 'employe', role: 'ADMIN', tokenVersion: 0 }, SECRET);
  let enBase = { id: 9, role: 'ADMIN', tokenVersion: 0, passwordHash: HASH_ANCIEN };
  prisma.employe.findUnique.mockImplementation(async () => enBase);
  prisma.employe.update.mockImplementation(async ({ data }) => {
    expect(data.tokenVersion).toEqual({ increment: 1 });
    enBase = { ...enBase, passwordHash: data.passwordHash, tokenVersion: enBase.tokenVersion + 1 };
    return enBase;
  });

  const res = await request(app).put('/api/employes/password')
    .set('Authorization', `Bearer ${ancienJeton}`)
    .send({ currentPassword: 'ancien-mdp', newPassword: 'nouveau-mdp-123' });
  expect(res.status).toBe(200);
  expect(jwt.verify(res.body.token, SECRET)).toMatchObject({ id: 9, type: 'employe', tokenVersion: 1 });

  // Ancien jeton : refusé dès la requête suivante.
  const refuse = await request(app).put('/api/employes/password')
    .set('Authorization', `Bearer ${ancienJeton}`)
    .send({ currentPassword: 'nouveau-mdp-123', newPassword: 'encore-un-autre' });
  expect(refuse.status).toBe(401);

  // Nouveau jeton : passe l'authentification (400 = validation du corps, pas 401).
  const accepte = await request(app).put('/api/employes/password')
    .set('Authorization', `Bearer ${res.body.token}`)
    .send({});
  expect(accepte.status).toBe(400);
}, 20000);

test('PUT /password — employé supprimé → 401', async () => {
  prisma.employe.findUnique.mockResolvedValue(null);
  const jeton = jwt.sign({ id: 9, type: 'employe', role: 'ADMIN', tokenVersion: 0 }, SECRET);
  const res = await request(app).put('/api/employes/password')
    .set('Authorization', `Bearer ${jeton}`)
    .send({ currentPassword: 'ancien-mdp', newPassword: 'nouveau-mdp-123' });
  expect(res.status).toBe(401);
  expect(prisma.employe.update).not.toHaveBeenCalled();
});

test('PUT /password — un jeton de parent est refusé (403)', async () => {
  prisma.parent.findFirst.mockResolvedValue({ id: 3 });
  const jeton = jwt.sign({ email: 'marie@gmail.com', type: 'parent' }, SECRET);
  const res = await request(app).put('/api/employes/password')
    .set('Authorization', `Bearer ${jeton}`)
    .send({ currentPassword: 'a', newPassword: 'nouveau-mdp-123' });
  expect(res.status).toBe(403);
});

// --------------------------------------------------------- mot de passe oublié

test('POST /forgot-password — compte connu : jeton aléatoire envoyé, seul son SHA-256 enregistré', async () => {
  prisma.employe.findUnique.mockResolvedValue({ id: 9, email: 'admin@x.ca' });
  const res = await request(app).post('/api/employes/forgot-password').send({ email: ' Admin@X.ca ' });
  await apresReponse();

  expect(res.status).toBe(200);
  expect(prisma.employe.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'admin@x.ca' } }));
  expect(sendPasswordReset).toHaveBeenCalledWith('admin@x.ca', expect.any(String));
  const jeton = sendPasswordReset.mock.calls[0][1];
  expect(Buffer.from(jeton, 'base64url')).toHaveLength(32);
  const { data } = prisma.passwordReset.create.mock.calls[0][0];
  expect(data.tokenHash).toBe(sha256(jeton));
  expect(data.token).toBeUndefined();
  expect(data.employeId).toBe(9);
});

test('POST /forgot-password — même réponse pour un courriel inconnu et connu, sans attendre l\'envoi', async () => {
  // L'envoi ne se termine JAMAIS : si la route l'attendait, la requête resterait bloquée.
  sendPasswordReset.mockReturnValue(new Promise(() => {}));
  prisma.employe.findUnique.mockResolvedValueOnce({ id: 9, email: 'admin@x.ca' });
  const connu = await request(app).post('/api/employes/forgot-password').send({ email: 'admin@x.ca' });

  prisma.employe.findUnique.mockResolvedValueOnce(null);
  const inconnu = await request(app).post('/api/employes/forgot-password').send({ email: 'inconnu@x.ca' });
  await apresReponse();

  expect(connu.status).toBe(200);
  expect(inconnu.status).toBe(200);
  expect(inconnu.body).toEqual(connu.body);
  expect(prisma.passwordReset.create).toHaveBeenCalledTimes(1);
});

test('POST /forgot-password — échec de l\'envoi : journalisé, jamais de 500', async () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  sendPasswordReset.mockRejectedValue(new Error('SMTP en panne'));
  prisma.employe.findUnique.mockResolvedValue({ id: 9, email: 'admin@x.ca' });
  const res = await request(app).post('/api/employes/forgot-password').send({ email: 'admin@x.ca' });
  await apresReponse();

  expect(res.status).toBe(200);
  expect(err).toHaveBeenCalled();
  err.mockRestore();
});

// ------------------------------------------------------------ réinitialisation

test('POST /reset-password — jeton invalide → 400', async () => {
  prisma.passwordReset.findUnique.mockResolvedValue(null);
  const res = await request(app).post('/api/employes/reset-password').send({ token: 'bad', newPassword: 'nouveau123' });
  expect(res.status).toBe(400);
  expect(prisma.employe.update).not.toHaveBeenCalled();
});

test('POST /reset-password — l\'ancien `token` en clair (cuid) ne valide pas', async () => {
  // Une ligne existe avec token = ce cuid ; elle ne doit être trouvée par AUCUNE requête.
  const cuid = 'clx0a1b2c3d4e5f6g7h8i9j0k';
  prisma.passwordReset.findUnique.mockImplementation(async ({ where }) =>
    (where.token === cuid || where.tokenHash === cuid)
      ? { id: 1, employeId: 9, usedAt: null, expiresAt: new Date(Date.now() + 3600000) }
      : null);
  const res = await request(app).post('/api/employes/reset-password').send({ token: cuid, newPassword: 'nouveau123' });

  expect(res.status).toBe(400);
  expect(prisma.employe.update).not.toHaveBeenCalled();
  for (const [args] of prisma.passwordReset.findUnique.mock.calls) {
    expect(Object.keys(args.where)).toEqual(['tokenHash']);
  }
});

test('POST /reset-password — jeton expiré → 400', async () => {
  prisma.passwordReset.findUnique.mockResolvedValue({ id: 1, employeId: 9, usedAt: null, expiresAt: new Date(Date.now() - 1000) });
  const res = await request(app).post('/api/employes/reset-password').send({ token: 'old', newPassword: 'nouveau123' });
  expect(res.status).toBe(400);
  expect(prisma.employe.update).not.toHaveBeenCalled();
});

test('POST /reset-password — jeton déjà utilisé → 400 (usage unique)', async () => {
  prisma.passwordReset.findUnique.mockResolvedValue({ id: 1, employeId: 9, usedAt: new Date(), expiresAt: new Date(Date.now() + 3600000) });
  const res = await request(app).post('/api/employes/reset-password').send({ token: 'deja', newPassword: 'nouveau123' });
  expect(res.status).toBe(400);
  expect(prisma.employe.update).not.toHaveBeenCalled();
});

test('POST /reset-password — jeton valide → 200, recherche par tokenHash, mot de passe et tokenVersion mis à jour', async () => {
  prisma.passwordReset.findUnique.mockResolvedValue({ id: 1, employeId: 9, usedAt: null, expiresAt: new Date(Date.now() + 3600000) });
  prisma.employe.update.mockResolvedValue({});
  prisma.passwordReset.update.mockResolvedValue({});
  prisma.passwordReset.updateMany.mockResolvedValue({});

  const res = await request(app).post('/api/employes/reset-password').send({ token: 'good', newPassword: 'nouveau123' });
  expect(res.status).toBe(200);
  expect(prisma.passwordReset.findUnique).toHaveBeenCalledWith({ where: { tokenHash: sha256('good') } });
  expect(prisma.employe.update).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 9 },
      data: expect.objectContaining({ passwordHash: expect.any(String), tokenVersion: { increment: 1 } }),
    })
  );
});

test('POST /reset-password — mot de passe trop court → 400', async () => {
  const res = await request(app).post('/api/employes/reset-password').send({ token: 'good', newPassword: 'court' });
  expect(res.status).toBe(400);
});
