jest.mock('../src/services/compreface', () => ({ supprimerSujet: jest.fn() }));
jest.mock('@prisma/client', () => {
  const m = {
    suppressionGabarit: { create: jest.fn(), findMany: jest.fn(), update: jest.fn() },
    campeur: { findFirst: jest.fn() },
  };
  return { PrismaClient: jest.fn(() => m) };
});

const { demanderSuppressionGabarit, rejouerSuppressions } = require('../src/services/gabarits');
const compreface = require('../src/services/compreface');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  prisma.suppressionGabarit.create.mockResolvedValue({});
  prisma.suppressionGabarit.update.mockResolvedValue({});
  prisma.campeur.findFirst.mockResolvedValue(null);
});

test('suppression réussie — rien en file', async () => {
  compreface.supprimerSujet.mockResolvedValue();
  const r = await demanderSuppressionGabarit('campeur-7');
  expect(compreface.supprimerSujet).toHaveBeenCalledWith('campeur-7');
  expect(prisma.suppressionGabarit.create).not.toHaveBeenCalled();
  expect(r).toEqual({ supprime: true, enFile: false });
});

test('échec CompreFace — une ligne SuppressionGabarit est inscrite, sans lever', async () => {
  compreface.supprimerSujet.mockRejectedValue(new Error('timeout of 10000ms exceeded'));
  const r = await demanderSuppressionGabarit('campeur-7');
  expect(prisma.suppressionGabarit.create).toHaveBeenCalledWith({
    data: { compreFaceSubjectId: 'campeur-7', tentatives: 1, derniereErreur: 'timeout of 10000ms exceeded' },
  });
  expect(r).toEqual({ supprime: false, enFile: true });
});

test('404 CompreFace (sujet déjà absent) — compte comme supprimé, rien en file', async () => {
  compreface.supprimerSujet.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }));
  const r = await demanderSuppressionGabarit('campeur-7');
  expect(prisma.suppressionGabarit.create).not.toHaveBeenCalled();
  expect(r.supprime).toBe(true);
});

test('mise en file impossible (base en panne) — lève, l\'appelant ne doit pas croire le gabarit effacé', async () => {
  compreface.supprimerSujet.mockRejectedValue(new Error('ECONNREFUSED'));
  prisma.suppressionGabarit.create.mockRejectedValue(new Error('base injoignable'));
  await expect(demanderSuppressionGabarit('campeur-7')).rejects.toThrow('base injoignable');
});

test('rejeu — succès : traiteAt posé ; échec : tentatives incrémentées et erreur notée', async () => {
  prisma.suppressionGabarit.findMany.mockResolvedValue([
    { id: 1, compreFaceSubjectId: 'campeur-1' },
    { id: 2, compreFaceSubjectId: 'campeur-2' },
  ]);
  compreface.supprimerSujet
    .mockResolvedValueOnce()
    .mockRejectedValueOnce(new Error('ECONNREFUSED'));

  const r = await rejouerSuppressions();

  expect(prisma.suppressionGabarit.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { traiteAt: null } })
  );
  expect(prisma.suppressionGabarit.update).toHaveBeenCalledWith({
    where: { id: 1 },
    data: { tentatives: { increment: 1 }, traiteAt: expect.any(Date), derniereErreur: null },
  });
  expect(prisma.suppressionGabarit.update).toHaveBeenCalledWith({
    where: { id: 2 },
    data: { tentatives: { increment: 1 }, derniereErreur: 'ECONNREFUSED' },
  });
  expect(r).toEqual({ traitees: 1, echecs: 1, obsoletes: 0 });
});

test('rejeu — sujet ré-enrôlé entre-temps : ligne close SANS supprimer le nouveau gabarit', async () => {
  prisma.suppressionGabarit.findMany.mockResolvedValue([{ id: 3, compreFaceSubjectId: 'campeur-3' }]);
  prisma.campeur.findFirst.mockResolvedValue({ id: 3 });

  const r = await rejouerSuppressions();

  expect(compreface.supprimerSujet).not.toHaveBeenCalled();
  expect(prisma.suppressionGabarit.update).toHaveBeenCalledWith({
    where: { id: 3 },
    data: { traiteAt: expect.any(Date), derniereErreur: expect.stringContaining('Obsolète') },
  });
  expect(r).toEqual({ traitees: 0, echecs: 0, obsoletes: 1 });
});
