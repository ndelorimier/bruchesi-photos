const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-32-chars-minimum-xxxx';
// Dossier jetable : cette suite écrit de vrais fichiers (sharp réel, pas de simulation).
const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'bruchesi-upload-'));
process.env.PHOTOS_PATH = racine;

jest.mock('@prisma/client', () => {
  const m = {
    photo: { create: jest.fn() },
    parent: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    employe: { findUnique: jest.fn().mockResolvedValue({ id: 99, role: 'PHOTOGRAPHE', tokenVersion: 0 }) },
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

const token = jwt.sign({ id: 99, type: 'employe', role: 'PHOTOGRAPHE' }, 'test-secret-32-chars-minimum-xxxx');
const pendingDir = path.join(racine, 'pending');
const envoyer = () => request(app).post('/api/photos/upload').set('Authorization', `Bearer ${token}`).field('semaineId', '3');

let n = 0;
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  prisma.photo.create.mockImplementation(async ({ data }) => ({ id: ++n, ...data }));
  for (const f of fs.readdirSync(pendingDir)) fs.rmSync(path.join(pendingDir, f));
});
afterEach(() => console.warn.mockRestore());
afterAll(() => fs.rmSync(racine, { recursive: true, force: true }));

test('fichier non image déclaré image/jpeg → 415, rien sur le disque, rien en base', async () => {
  const res = await envoyer().attach('photos', Buffer.from('<?php echo "pas une image"; ?>'), {
    filename: 'photo.jpg', contentType: 'image/jpeg',
  });
  expect(res.status).toBe(415);
  expect(res.body.refuses).toEqual([{ nom: 'photo.jpg', raison: 'IMAGE_ILLISIBLE' }]);
  expect(prisma.photo.create).not.toHaveBeenCalled();
  expect(fs.readdirSync(pendingDir)).toEqual([]);
});

test('SVG refusé même si sharp sait le lire → 415', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  const res = await envoyer().attach('photos', svg, { filename: 'a.svg', contentType: 'image/png' });
  expect(res.status).toBe(415);
  expect(fs.readdirSync(pendingDir)).toEqual([]);
});

test('image réencodée en JPEG : extension .jpg imposée, GPS retiré, orientation appliquée', async () => {
  // JPEG 40×20 portant l'orientation EXIF 6 (à afficher en 20×40) et une position GPS.
  const source = await sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 30, b: 30 } } })
    .jpeg()
    .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '45/1 30/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '73/1 34/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const avant = await sharp(source).metadata();
  expect(avant.orientation).toBe(6); // préconditions : la source porte bien ces métadonnées
  expect(avant.exif).toBeTruthy();

  // Nom et type déclarés trompeurs : seul le contenu compte.
  const res = await envoyer().attach('photos', source, { filename: 'vacances.php', contentType: 'application/octet-stream' });
  expect(res.status).toBe(201);
  expect(res.body.uploaded).toBe(1);
  expect(res.body.ids).toHaveLength(1);
  expect(res.body.refuses).toEqual([]);

  const { data } = prisma.photo.create.mock.calls[0][0];
  expect(data.statut).toBe('PENDING');
  expect(data.semaineId).toBe(3);
  expect(path.extname(data.fichierPath)).toBe('.jpg');
  expect(path.extname(data.thumbnailPath)).toBe('.jpg');
  // Seul le JPEG réencodé reste dans pending/ (le fichier reçu est supprimé).
  expect(fs.readdirSync(pendingDir)).toEqual([path.basename(data.fichierPath)]);

  const apres = await sharp(data.fichierPath).metadata();
  expect(apres.format).toBe('jpeg');
  expect(apres.exif).toBeUndefined();          // plus aucune donnée EXIF, donc plus de GPS
  expect(apres.orientation).toBeUndefined();   // orientation appliquée aux pixels…
  expect([apres.width, apres.height]).toEqual([20, 40]); // …et non perdue

  const mini = await sharp(data.thumbnailPath).metadata();
  expect([mini.format, mini.width, mini.height]).toEqual(['jpeg', 400, 400]);
});

test('lot mixte : l\'image passe, le fichier illisible est listé dans refuses', async () => {
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).png().toBuffer();
  const res = await envoyer()
    .attach('photos', png, { filename: 'ok.png', contentType: 'image/png' })
    .attach('photos', Buffer.from('rien'), { filename: 'faux.png', contentType: 'image/png' });
  expect(res.status).toBe(201);
  expect(res.body.uploaded).toBe(1);
  expect(res.body.refuses).toEqual([{ nom: 'faux.png', raison: 'IMAGE_ILLISIBLE' }]);
  expect(fs.readdirSync(pendingDir)).toHaveLength(1);
});

test('aucun fichier → 400', async () => {
  const res = await envoyer();
  expect(res.status).toBe(400);
});
