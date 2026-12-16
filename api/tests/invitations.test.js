process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-32-chars-minimum-xxxx';

jest.mock('@prisma/client', () => {
  const m = { magicLink: { create: jest.fn(), delete: jest.fn() } };
  return { PrismaClient: jest.fn(() => m) };
});
jest.mock('../src/services/email', () => ({ sendInvitation: jest.fn() }));

const { PrismaClient } = require('@prisma/client');
const { sendInvitation } = require('../src/services/email');
const { lancerInvitations, lireTache, CONCURRENCE } = require('../src/services/invitations');
const prisma = new PrismaClient();

const destinataires = (n) => Array.from({ length: n }, (_, i) => ({ email: `p${i}@exemple.ca`, parentId: i + 1 }));
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

beforeEach(() => {
  jest.resetAllMocks();
  let id = 0;
  prisma.magicLink.create.mockImplementation(async () => ({ id: ++id }));
  prisma.magicLink.delete.mockResolvedValue({});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => console.error.mockRestore());

test('progression consultable pendant l\'envoi, concurrence limitée, compte final', async () => {
  let enVol = 0, maxEnVol = 0;
  const liberer = [];
  sendInvitation.mockImplementation(() => new Promise((resolve) => {
    enVol++; maxEnVol = Math.max(maxEnVol, enVol);
    liberer.push(() => { enVol--; resolve(); });
  }));

  const { tache, fin, dejaEnCours } = lancerInvitations(destinataires(10));
  expect(dejaEnCours).toBe(false);
  expect(tache).toMatchObject({ statut: 'EN_COURS', total: 10, envoyees: 0, echecs: 0 });

  await tick();
  expect(sendInvitation).toHaveBeenCalledTimes(CONCURRENCE); // pas plus d'envois simultanés
  liberer.shift()();
  await tick();
  expect(lireTache(tache.tacheId)).toMatchObject({ statut: 'EN_COURS', envoyees: 1 });

  while (lireTache(tache.tacheId).statut === 'EN_COURS') { liberer.splice(0).forEach((f) => f()); await tick(); }
  const finale = await fin;
  expect(finale).toMatchObject({ statut: 'TERMINEE', total: 10, envoyees: 10, echecs: 0 });
  expect(finale.termineAt).toBeInstanceOf(Date);
  expect(maxEnVol).toBeLessThanOrEqual(CONCURRENCE);
  // Seul le hachage du jeton est enregistré ; le jeton en clair part dans le courriel.
  const { data } = prisma.magicLink.create.mock.calls[0][0];
  expect(data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  expect(data).not.toHaveProperty('token');
  expect(sendInvitation.mock.calls[0][1]).not.toBe(data.tokenHash);
});

test('un courriel qui échoue est compté, son lien est retiré, les autres partent', async () => {
  sendInvitation.mockImplementation(async (email) => { if (email === 'p1@exemple.ca') throw new Error('SMTP 550'); });
  const { fin } = lancerInvitations(destinataires(4));
  const finale = await fin;
  expect(finale).toMatchObject({ statut: 'TERMINEE', envoyees: 3, echecs: 1 });
  expect(prisma.magicLink.delete).toHaveBeenCalledTimes(1);
  // Le journal d'erreur ne contient pas le courriel.
  expect(console.error.mock.calls.flat().join(' ')).not.toMatch(/exemple\.ca/);
});

test('une seule tâche à la fois : un second lancement renvoie la tâche en cours', async () => {
  let ouvrir;
  const porte = new Promise((r) => { ouvrir = r; });
  sendInvitation.mockImplementation(() => porte);
  const premiere = lancerInvitations(destinataires(5));
  const seconde = lancerInvitations(destinataires(5));
  expect(seconde.dejaEnCours).toBe(true);
  expect(seconde.tache.tacheId).toBe(premiere.tache.tacheId);
  ouvrir();
  await premiere.fin;
  expect(sendInvitation).toHaveBeenCalledTimes(5);
  const suivante = lancerInvitations(destinataires(1));
  expect(suivante.dejaEnCours).toBe(false);
  await suivante.fin;
});

test('tâche inconnue → null', () => {
  expect(lireTache('inconnue')).toBeNull();
});
