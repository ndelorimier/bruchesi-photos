process.env.NODE_ENV = 'test';

jest.mock('@prisma/client', () => {
  const m = { auditLog: { create: jest.fn() } };
  return { PrismaClient: jest.fn(() => m) };
});

const { PrismaClient } = require('@prisma/client');
const { journaliser, nettoyerDetail } = require('../src/services/audit');
const prisma = new PrismaClient();

beforeEach(() => {
  jest.resetAllMocks();
  prisma.auditLog.create.mockResolvedValue({ id: 1 });
});

test('journaliser écrit acteur, action, cible et détail', async () => {
  const ok = await journaliser({
    acteurType: 'EMPLOYE', acteurId: 7, action: 'CAMPEUR_SUPPRIME', cibleType: 'Campeur', cibleId: 12,
    detail: { semaineId: 3, parentsSupprimes: 2, gabaritEnFile: false },
  });
  expect(ok).toBe(true);
  expect(prisma.auditLog.create).toHaveBeenCalledWith({
    data: {
      acteurType: 'EMPLOYE', acteurId: 7, action: 'CAMPEUR_SUPPRIME', cibleType: 'Campeur', cibleId: 12,
      detail: { semaineId: 3, parentsSupprimes: 2, gabaritEnFile: false },
    },
  });
});

test("journaliser n'échoue jamais vers l'appelant (base en panne, arguments manquants)", async () => {
  const erreurs = jest.spyOn(console, 'error').mockImplementation(() => {});
  prisma.auditLog.create.mockRejectedValue(new Error('base injoignable'));
  await expect(journaliser({ acteurType: 'EMPLOYE', acteurId: 1, action: 'X', cibleType: 'Photo' })).resolves.toBe(false);
  await expect(journaliser({ acteurType: 'INCONNU', action: 'X', cibleType: 'Photo' })).resolves.toBe(false);
  await expect(journaliser()).resolves.toBe(false);
  expect(erreurs).toHaveBeenCalledTimes(3);
  erreurs.mockRestore();
});

test('le détail est débarrassé de tout renseignement personnel', async () => {
  await journaliser({
    acteurType: 'EMPLOYE', acteurId: 1, action: 'X', cibleType: 'Parent', cibleId: 4,
    detail: {
      email: 'maman@exemple.ca',          // clé interdite
      courrielParent: 'papa@exemple.ca',  // clé interdite
      prenom: 'Léa', nom: 'Tremblay',     // clés interdites
      enfantNom: 'Tremblay',              // « Nom » en fin de clé
      note: 'écrire à maman@exemple.ca',  // valeur contenant un courriel
      libre: 'Léa Tremblay',              // texte libre (espace) refusé
      objet: { a: 1 },                    // imbriqué refusé
      nombre: 3, role: 'ADMIN', ids: [1, 2, 3], actif: true,
    },
  });
  const { detail } = prisma.auditLog.create.mock.calls[0][0].data;
  expect(detail).toEqual({ nombre: 3, role: 'ADMIN', ids: [1, 2, 3], actif: true });
  expect(JSON.stringify(detail)).not.toMatch(/exemple|Tremblay|Léa/);
});

test('détail vide ou invalide : la colonne reste absente', async () => {
  expect(nettoyerDetail(null)).toBeNull();
  expect(nettoyerDetail('texte')).toBeNull();
  expect(nettoyerDetail({ email: 'a@b.ca' })).toBeNull();
  await journaliser({ acteurType: 'SYSTEME', action: 'X', cibleType: 'Photo', detail: { email: 'a@b.ca' } });
  expect(prisma.auditLog.create.mock.calls[0][0].data).not.toHaveProperty('detail');
});
