jest.mock('../src/services/compreface', () => ({
  ping: jest.fn(),
  ajouterImageBuffer: jest.fn(),
}));
jest.mock('@prisma/client', () => {
  const mockPrisma = {
    visage: { findMany: jest.fn(), count: jest.fn(), update: jest.fn() },
    campeur: { findUnique: jest.fn(), update: jest.fn() },
  };
  return { PrismaClient: jest.fn(() => mockPrisma) };
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { apprendreVisages, vautApprentissage } = require('../src/services/apprentissage');
const compreface = require('../src/services/compreface');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

let dossier, image;

beforeAll(async () => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'apprentissage-'));
  image = path.join(dossier, 'photo.jpg');
  await sharp({ create: { width: 1000, height: 800, channels: 3, background: { r: 90, g: 90, b: 90 } } }).jpeg().toFile(image);
});
afterAll(() => fs.rmSync(dossier, { recursive: true, force: true }));

const visage = (parents) => ({
  id: 5, xMin: 0.2, yMin: 0.2, xMax: 0.5, yMax: 0.6,
  photo: { fichierPath: image },
  campeur: { id: 9, statut: 'CONFIRME', compreFaceSubjectId: 'campeur-9', parents },
});

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  compreface.ping.mockResolvedValue('ok');
  compreface.ajouterImageBuffer.mockResolvedValue({});
  prisma.visage.count.mockResolvedValue(0);
  prisma.visage.update.mockResolvedValue({});
});

test('consentement actif : le recadrage est envoyé au sujet et le visage marqué appris', async () => {
  prisma.visage.findMany.mockResolvedValue([visage([{ consentementBiometrie: true }])]);
  prisma.campeur.findUnique.mockResolvedValue({ compreFaceSubjectId: 'campeur-9', parents: [{ consentementBiometrie: true }] });

  await apprendreVisages([5]);

  expect(compreface.ajouterImageBuffer).toHaveBeenCalledTimes(1);
  const [sujet, tampon] = compreface.ajouterImageBuffer.mock.calls[0];
  expect(sujet).toBe('campeur-9');
  const meta = await sharp(tampon).metadata(); // boîte 300×320 px + marge 40 %
  expect([meta.width, meta.height]).toEqual([540, 576]);
  expect(prisma.visage.update).toHaveBeenCalledWith({ where: { id: 5 }, data: { appris: true } });
});

test('consentement déjà retiré : aucun envoi', async () => {
  prisma.visage.findMany.mockResolvedValue([visage([{ consentementBiometrie: false }])]);

  await apprendreVisages([5]);

  expect(compreface.ajouterImageBuffer).not.toHaveBeenCalled();
  expect(prisma.visage.update).not.toHaveBeenCalled();
});

test('consentement retiré pendant le recadrage (revérification juste avant l\'envoi) : aucun envoi', async () => {
  prisma.visage.findMany.mockResolvedValue([visage([{ consentementBiometrie: true }])]);
  prisma.campeur.findUnique.mockResolvedValue({ compreFaceSubjectId: 'campeur-9', parents: [{ consentementBiometrie: false }] });

  await apprendreVisages([5]);

  expect(prisma.campeur.findUnique).toHaveBeenCalledTimes(1);
  expect(compreface.ajouterImageBuffer).not.toHaveBeenCalled();
  expect(prisma.visage.update).not.toHaveBeenCalled();
});

test('sujet supprimé entre-temps (désenrôlement) : aucun envoi', async () => {
  prisma.visage.findMany.mockResolvedValue([visage([{ consentementBiometrie: true }])]);
  prisma.campeur.findUnique.mockResolvedValue({ compreFaceSubjectId: null, parents: [{ consentementBiometrie: true }] });

  await apprendreVisages([5]);

  expect(compreface.ajouterImageBuffer).not.toHaveBeenCalled();
});

test('CompreFace injoignable : aucun envoi, aucune lecture en base', async () => {
  compreface.ping.mockResolvedValue('injoignable');

  await apprendreVisages([5]);

  expect(prisma.visage.findMany).not.toHaveBeenCalled();
  expect(compreface.ajouterImageBuffer).not.toHaveBeenCalled();
});

test('vautApprentissage : seulement les cas difficiles', () => {
  expect(vautApprentissage({ campeurId: null }, 9)).toBe(true);
  expect(vautApprentissage({ campeurId: 4, similarity: 0.99 }, 9)).toBe(true);
  expect(vautApprentissage({ campeurId: 9, similarity: 0.7 }, 9)).toBe(true);
  expect(vautApprentissage({ campeurId: 9, similarity: 0.97 }, 9)).toBe(false);
  expect(vautApprentissage({ campeurId: null }, null)).toBe(false);
});
