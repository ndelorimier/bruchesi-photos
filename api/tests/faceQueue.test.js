// sharp n'est PAS simulé : les tests de repère (boîtes en fractions) passent par de
// vraies images, redimensionnées pour de vrai.
jest.mock('../src/services/compreface', () => ({
  reconnaitre: jest.fn(),
  ping: jest.fn(),
  estConfigure: jest.fn(),
}));
jest.mock('@prisma/client', () => {
  const mockPrisma = {
    photo: { findFirst: jest.fn(), update: jest.fn(), count: jest.fn() },
    campeur: { findMany: jest.fn() },
    visage: { deleteMany: jest.fn(), create: jest.fn() },
  };
  return { PrismaClient: jest.fn(() => mockPrisma) };
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const faceQueue = require('../src/services/faceQueue');
const { processPhoto, cycle, etatFile, MAX_TENTATIVES, DELAI_BASE_MS } = faceQueue;
const compreface = require('../src/services/compreface');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

let dossier, petite, grande;
const erreurHttp = (status, data = {}) => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status, data } });
const erreurReseau = (code) => Object.assign(new Error(code), { isAxiosError: true, code });

async function creerImage(nom, width, height) {
  const p = path.join(dossier, nom);
  await sharp({ create: { width, height, channels: 3, background: { r: 120, g: 140, b: 160 } } }).jpeg().toFile(p);
  return p;
}

beforeAll(async () => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'facequeue-'));
  process.env.PHOTOS_PATH = dossier;
  fs.mkdirSync(path.join(dossier, 'medium'));
  petite = await creerImage('petite.jpg', 1000, 800);
  grande = await creerImage('grande.jpg', 4000, 3000);
});

afterAll(() => {
  fs.rmSync(dossier, { recursive: true, force: true });
});

beforeEach(() => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  faceQueue._reinitialiser();
  compreface.estConfigure.mockReturnValue(true);
  compreface.ping.mockResolvedValue('ok');
  prisma.photo.update.mockResolvedValue({});
  prisma.photo.findFirst.mockResolvedValue(null);
  prisma.campeur.findMany.mockResolvedValue([]);
  prisma.visage.deleteMany.mockResolvedValue({});
  prisma.visage.create.mockResolvedValue({});
});

// Simule la table Photo pour findFirst (file PENDING non traitée, plus ancienne d'abord,
// en respectant le filtre id notIn) et applique les update.
function simulerFile(photos) {
  prisma.photo.findFirst.mockImplementation(async ({ where }) => {
    const exclus = (where.id && where.id.notIn) || [];
    return photos.find(p => p.statut === 'PENDING' && !p.iaTraitee && !exclus.includes(p.id)) || null;
  });
  prisma.photo.update.mockImplementation(async ({ where, data }) => {
    const p = photos.find(x => x.id === where.id);
    Object.assign(p, data);
    return p;
  });
}
const photo = (id, fichierPath, extra = {}) => ({ id, fichierPath, statut: 'PENDING', iaTraitee: false, iaTentatives: 0, iaErreur: null, ...extra });

describe('processPhoto — détections', () => {
  test('crée un visage reconnu (campeurId) si similarity >= 0.6, boîte en fractions 0..1', async () => {
    prisma.campeur.findMany.mockResolvedValue([{ id: 1, compreFaceSubjectId: 'theo-t' }]);
    compreface.reconnaitre.mockResolvedValue([
      { box: { x_min: 100, y_min: 80, x_max: 300, y_max: 400 }, subjects: [{ subject: 'theo-t', similarity: 0.92 }] },
    ]);

    await processPhoto(photo(42, petite), prisma);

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
    prisma.campeur.findMany.mockResolvedValue([{ id: 2, compreFaceSubjectId: 'emma-b' }]);
    compreface.reconnaitre.mockResolvedValue([
      { box: { x_min: 0, y_min: 0, x_max: 100, y_max: 100 }, subjects: [{ subject: 'emma-b', similarity: 0.55 }] },
    ]);

    await processPhoto(photo(43, petite), prisma);

    expect(prisma.visage.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ photoId: 43, campeurId: null }) })
    );
  });

  test('sans visage : iaTraitee=true, compteur et erreur remis à zéro', async () => {
    compreface.reconnaitre.mockResolvedValue([]);

    const r = await processPhoto(photo(44, petite, { iaTentatives: 2, iaErreur: 'délai dépassé' }), prisma);

    expect(r).toEqual({ retry: false });
    expect(prisma.photo.update).toHaveBeenCalledWith({
      where: { id: 44 }, data: { iaTraitee: true, iaTentatives: 0, iaErreur: null },
    });
  });
});

describe('processPhoto — image réduite et repère des boîtes', () => {
  test('grande image : envoi d\'un JPEG réduit (≤ 1280 px), boîtes ramenées au repère fractionnaire de l\'original', async () => {
    // CompreFace répond en pixels de l'image REÇUE (1280×960). Le visage occupe
    // x 25 %→50 %, y 10 %→40 % : soit 1000→2000 / 300→1200 px dans l'original 4000×3000.
    compreface.reconnaitre.mockResolvedValue([
      { box: { x_min: 320, y_min: 96, x_max: 640, y_max: 384 }, subjects: [] },
    ]);

    await processPhoto(photo(50, grande), prisma);

    const envoye = compreface.reconnaitre.mock.calls[0][0];
    expect(Buffer.isBuffer(envoye)).toBe(true);
    const meta = await sharp(envoye).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([1280, 960]);
    expect(envoye.length).toBeLessThan(fs.statSync(grande).size);

    const { xMin, yMin, xMax, yMax } = prisma.visage.create.mock.calls[0][0].data;
    expect(xMin).toBeCloseTo(0.25, 6);
    expect(yMin).toBeCloseTo(0.10, 6);
    expect(xMax).toBeCloseTo(0.50, 6);
    expect(yMax).toBeCloseTo(0.40, 6);
    // Recadrage d'apprentissage : fraction × dimensions de l'original = pixels de l'original.
    expect(Math.round(xMin * 4000)).toBe(1000);
    expect(Math.round(yMax * 3000)).toBe(1200);
  });

  test('variante medium présente sur le disque : c\'est elle qui est envoyée, même repère', async () => {
    const original = await creerImage('avecmedium.jpg', 3000, 2000);
    const medium = path.join(dossier, 'medium', 'avecmedium.jpg');
    await sharp(original).resize(1280, 1280, { fit: 'inside' }).jpeg({ quality: 80 }).toFile(medium);
    const ancien = new Date(Date.now() - 60000);
    fs.utimesSync(medium, ancien, ancien);
    const dims = await sharp(medium).metadata(); // 1280×853
    compreface.reconnaitre.mockResolvedValue([
      { box: { x_min: dims.width / 2, y_min: 0, x_max: dims.width, y_max: dims.height / 2 }, subjects: [] },
    ]);

    await processPhoto(photo(51, original), prisma);

    expect(compreface.reconnaitre.mock.calls[0][0].equals(fs.readFileSync(medium))).toBe(true);
    const { xMin, yMin, xMax, yMax } = prisma.visage.create.mock.calls[0][0].data;
    expect([xMin, yMin, xMax, yMax]).toEqual([0.5, 0, 1, 0.5]);
  });

  test('variante medium trop récente (peut-être en cours d\'écriture) : ignorée', async () => {
    const original = await creerImage('mediumfrais.jpg', 2000, 1000);
    const medium = path.join(dossier, 'medium', 'mediumfrais.jpg');
    fs.writeFileSync(medium, 'ecriture en cours');
    compreface.reconnaitre.mockResolvedValue([]);

    await processPhoto(photo(52, original), prisma);

    const meta = await sharp(compreface.reconnaitre.mock.calls[0][0]).metadata();
    expect([meta.width, meta.height]).toEqual([1280, 640]);
  });
});

describe('consentement biométrique', () => {
  test('la liste des candidats est relue en base à CHAQUE photo, avec le filtre de consentement', async () => {
    compreface.reconnaitre.mockResolvedValue([]);
    await processPhoto(photo(60, petite, { semaineId: 3 }), prisma);
    await processPhoto(photo(61, petite, { semaineId: 3 }), prisma);

    expect(prisma.campeur.findMany).toHaveBeenCalledTimes(2);
    for (const [arg] of prisma.campeur.findMany.mock.calls) {
      expect(arg.where).toEqual({
        compreFaceSubjectId: { not: null },
        parents: { some: { consentementBiometrie: true } },
        semaineId: 3,
      });
    }
  });

  test('consentement retiré entre deux photos : l\'enfant n\'est plus associé dès la photo suivante', async () => {
    const reponse = [{ box: { x_min: 0, y_min: 0, x_max: 100, y_max: 100 }, subjects: [{ subject: 'campeur-7', similarity: 0.99 }] }];
    compreface.reconnaitre.mockResolvedValue(reponse);
    prisma.campeur.findMany
      .mockResolvedValueOnce([{ id: 7, compreFaceSubjectId: 'campeur-7' }])
      .mockResolvedValueOnce([]); // retrait du consentement : la base ne le renvoie plus

    await processPhoto(photo(62, petite), prisma);
    await processPhoto(photo(63, petite), prisma);

    expect(prisma.visage.create.mock.calls[0][0].data).toMatchObject({ photoId: 62, campeurId: 7 });
    expect(prisma.visage.create.mock.calls[1][0].data).toMatchObject({ photoId: 63, campeurId: null, similarity: null });
  });
});

describe('cycle — échecs, délais, abandon', () => {
  test('file vide : aucun appel réseau', async () => {
    await cycle();
    await cycle();

    expect(prisma.photo.findFirst).toHaveBeenCalledTimes(2);
    expect(compreface.ping).not.toHaveBeenCalled();
    expect(compreface.reconnaitre).not.toHaveBeenCalled();
  });

  test('CompreFace non configuré : ni réseau ni base', async () => {
    compreface.estConfigure.mockReturnValue(false);
    await cycle();

    expect(prisma.photo.findFirst).not.toHaveBeenCalled();
    expect(compreface.ping).not.toHaveBeenCalled();
  });

  test('échec propre à une photo : iaTentatives incrémenté, iaErreur rempli, la suivante est traitée', async () => {
    const photos = [photo(1, petite), photo(2, petite)];
    simulerFile(photos);
    compreface.reconnaitre
      .mockRejectedValueOnce(erreurHttp(400, { code: 12, message: 'détail interne /data/photos/x.jpg' }))
      .mockResolvedValueOnce([]);

    await cycle();

    expect(photos[0]).toMatchObject({ iaTraitee: false, iaTentatives: 1, iaErreur: 'CompreFace HTTP 400 (code 12)' });
    expect(photos[1]).toMatchObject({ iaTraitee: true, iaTentatives: 0, iaErreur: null });
    expect(compreface.ping).not.toHaveBeenCalled(); // un 400 ne demande pas de sonde
  });

  test('fichier illisible : échec compté contre la photo, sans aucun appel à CompreFace', async () => {
    const photos = [photo(1, path.join(dossier, 'absente.jpg')), photo(2, petite)];
    simulerFile(photos);
    compreface.reconnaitre.mockResolvedValue([]);

    await cycle();

    expect(photos[0]).toMatchObject({ iaTraitee: false, iaTentatives: 1, iaErreur: 'image illisible ou fichier introuvable' });
    expect(photos[0].iaErreur).not.toContain('absente');
    expect(photos[1].iaTraitee).toBe(true);
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(1);
    expect(compreface.ping).not.toHaveBeenCalled();
  });

  test('une photo en échec attend de plus en plus longtemps avant d\'être réessayée', async () => {
    const photos = [photo(1, petite)];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurHttp(400));
    let maintenant = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => maintenant);

    await cycle();                                   // 1er échec → attente DELAI_BASE_MS
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(1);
    maintenant += DELAI_BASE_MS - 1; await cycle();  // trop tôt
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(1);
    maintenant += 1; await cycle();                  // 2e échec → attente 2 × DELAI_BASE_MS
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(2);
    maintenant += DELAI_BASE_MS; await cycle();      // l'ancien délai ne suffit plus
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(2);
    maintenant += DELAI_BASE_MS; await cycle();
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(3);
    expect(photos[0].iaTentatives).toBe(3);
  });

  test(`abandon après ${MAX_TENTATIVES} essais : iaTraitee=true, iaErreur conservé`, async () => {
    const photos = [photo(1, petite)];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurHttp(400, { code: 12 }));
    let maintenant = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => maintenant);

    for (let i = 0; i < MAX_TENTATIVES + 3; i++) { await cycle(); maintenant += 24 * 3600 * 1000; }

    expect(compreface.reconnaitre).toHaveBeenCalledTimes(MAX_TENTATIVES);
    expect(photos[0]).toMatchObject({ iaTraitee: true, iaTentatives: MAX_TENTATIVES, iaErreur: 'CompreFace HTTP 400 (code 12)' });
  });

  test('le compteur vit en base : après redémarrage, l\'abandon arrive au bon essai', async () => {
    const photos = [photo(1, petite, { iaTentatives: MAX_TENTATIVES - 1, iaErreur: 'délai dépassé' })];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurHttp(400));

    await cycle(); // état mémoire vierge (processus neuf), compteur lu en base

    expect(photos[0]).toMatchObject({ iaTraitee: true, iaTentatives: MAX_TENTATIVES });
    expect(photos[0].iaErreur).toBeTruthy();
  });

  test('photo abandonnée puis remise en file par l\'administration : budget d\'essais neuf', async () => {
    const photos = [photo(1, petite, { iaTentatives: MAX_TENTATIVES, iaErreur: 'délai dépassé' })];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurHttp(400));

    await cycle();

    expect(photos[0]).toMatchObject({ iaTraitee: false, iaTentatives: 1 });
  });

  test('un succès remet iaErreur à null et iaTentatives à 0', async () => {
    const photos = [photo(1, petite, { iaTentatives: 3, iaErreur: 'délai dépassé' })];
    simulerFile(photos);
    compreface.reconnaitre.mockResolvedValue([]);

    await cycle();

    expect(photos[0]).toMatchObject({ iaTraitee: true, iaTentatives: 0, iaErreur: null });
  });
});

describe('cycle — panne de CompreFace', () => {
  test('service injoignable : aucun compteur incrémenté, cycle interrompu, reprise ensuite', async () => {
    const photos = [photo(1, petite), photo(2, petite)];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurReseau('ECONNREFUSED'));
    compreface.ping.mockResolvedValue('injoignable');
    let maintenant = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => maintenant);

    await cycle();

    expect(prisma.photo.update).not.toHaveBeenCalled();
    expect(photos[0]).toMatchObject({ iaTraitee: false, iaTentatives: 0, iaErreur: null });
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(1); // la photo 2 n'est pas tentée

    // Pendant la pause : rien, ni sonde ni envoi.
    await cycle();
    expect(compreface.ping).toHaveBeenCalledTimes(1);
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(1);

    // À l'échéance, toujours en panne : une sonde, pas d'envoi, toujours aucun compteur.
    maintenant += 5000; await cycle();
    expect(compreface.ping).toHaveBeenCalledTimes(2);
    expect(compreface.reconnaitre).toHaveBeenCalledTimes(1);
    expect(prisma.photo.update).not.toHaveBeenCalled();

    // Rétablissement : les deux photos passent.
    compreface.ping.mockResolvedValue('ok');
    compreface.reconnaitre.mockResolvedValue([]);
    maintenant += 60000; await cycle();
    expect(photos.map(p => p.iaTraitee)).toEqual([true, true]);
    expect(photos.map(p => p.iaTentatives)).toEqual([0, 0]);
  });

  test('pendant une panne, file vidée entre-temps : aucune sonde', async () => {
    const photos = [photo(1, petite)];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurReseau('ECONNREFUSED'));
    compreface.ping.mockResolvedValue('injoignable');
    let maintenant = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => maintenant);
    await cycle();
    photos[0].statut = 'APPROVED'; // approuvée à la main entre-temps

    maintenant += 3600000; await cycle();

    expect(compreface.ping).toHaveBeenCalledTimes(1);
  });

  test('délai dépassé alors que le service répond à la sonde : compté contre la photo', async () => {
    const photos = [photo(1, petite)];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurReseau('ECONNABORTED'));
    compreface.ping.mockResolvedValue('ok');

    await cycle();

    expect(photos[0]).toMatchObject({ iaTraitee: false, iaTentatives: 1, iaErreur: 'délai dépassé' });
  });

  test('clé refusée (401) : traité comme une panne, pas comme un défaut de la photo', async () => {
    const photos = [photo(1, petite)];
    simulerFile(photos);
    compreface.reconnaitre.mockRejectedValue(erreurHttp(401));
    compreface.ping.mockResolvedValue('injoignable');

    await cycle();

    expect(prisma.photo.update).not.toHaveBeenCalled();
  });
});

describe('etatFile', () => {
  test('renvoie { enAttente, enErreur } à partir de comptes en base', async () => {
    prisma.photo.count.mockImplementation(async ({ where }) => (where.iaTraitee ? 2 : 7));

    await expect(etatFile()).resolves.toEqual({ enAttente: 7, enErreur: 2 });
    expect(prisma.photo.count).toHaveBeenCalledWith({ where: { statut: 'PENDING', iaTraitee: false } });
    expect(prisma.photo.count).toHaveBeenCalledWith({ where: { statut: 'PENDING', iaTraitee: true, iaErreur: { not: null } } });
  });
});
