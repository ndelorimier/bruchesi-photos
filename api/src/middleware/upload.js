const multer = require('multer');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const pendingDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'pending');
fs.mkdirSync(pendingDir, { recursive: true });

// Extension du fichier TEMPORAIRE reçu : jamais celle du nom d'origine (contrôlée par
// le client). Le fichier conservé est toujours un `.jpg` produit par normaliserEnJpeg.
const EXT_TEMPORAIRE = '.upload';

const photoStorage = multer.diskStorage({
  destination: pendingDir,
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    cb(null, unique + EXT_TEMPORAIRE);
  },
});

const memoryStorage = multer.memoryStorage();

const imageFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
  if (allowed.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Format non supporté. Utilisez JPG, PNG, WEBP ou HEIC.'), false);
  }
};

// Filtre fichiers de données (import campeurs) : CSV ou XLSX uniquement.
const dataFilter = (req, file, cb) => {
  const okMime = [
    'text/csv', 'application/csv', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream',
  ].includes(file.mimetype);
  const okExt = /\.(csv|xlsx)$/i.test(file.originalname || '');
  if (okMime || okExt) cb(null, true);
  else cb(new Error('Format non supporté. Déposez un fichier CSV ou XLSX.'), false);
};

// Formats que sharp doit avoir RÉELLEMENT reconnus dans le contenu (pas le type MIME
// déclaré ni l'extension). SVG, GIF, PDF, etc. sont refusés même si sharp sait les lire.
const FORMATS_ACCEPTES = new Set(['jpeg', 'png', 'webp', 'heif']);

class ImageIllisible extends Error {
  constructor(message) {
    super(message);
    this.code = 'IMAGE_ILLISIBLE';
  }
}

// Décode réellement l'image `source` et la réencode en JPEG (qualité 90, seule
// compression côté serveur de l'original conservé) :
// - orientation EXIF appliquée aux pixels puis retirée (repère unique pour CompreFace,
//   les boîtes et les recadrages) ;
// - AUCUNE métadonnée recopiée (sharp les retire par défaut) : ni GPS, ni EXIF, ni XMP.
// Renvoie { original: Buffer, miniature: Buffer|null }. Lève ImageIllisible si sharp ne
// décode pas le fichier ou si le format réel n'est pas accepté.
async function normaliserEnJpeg(source) {
  let original;
  try {
    const meta = await sharp(source, { failOn: 'error' }).metadata();
    if (!FORMATS_ACCEPTES.has(meta.format)) {
      throw new Error(`format réel non accepté (${meta.format})`);
    }
    original = await sharp(source, { failOn: 'error' }).rotate().jpeg({ quality: 90 }).toBuffer();
  } catch (err) {
    throw new ImageIllisible(err.message);
  }
  // Miniature tirée du fichier reçu (pas du JPEG réencodé). Best effort : une photo
  // sans miniature reste utilisable.
  let miniature = null;
  try {
    miniature = await sharp(source, { failOn: 'error' })
      .rotate().resize(400, 400, { fit: 'cover' }).jpeg().toBuffer();
  } catch (err) {
    console.error(`upload: miniature échouée: ${err.message}`);
  }
  return { original, miniature };
}

// Envoi de photos : pas de filtre sur le type MIME déclaré (non fiable) — c'est le
// décodage par sharp (normaliserEnJpeg) qui décide, dans la route.
module.exports = multer({ storage: photoStorage, limits: { fileSize: 20 * 1024 * 1024 } });
module.exports.memory = multer({ storage: memoryStorage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: imageFilter });
module.exports.single = (field) => multer({ storage: memoryStorage, limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: imageFilter }).single(field);
// Pour les imports de campeurs (CSV/XLSX) — pas de filtre image.
module.exports.dataFile = multer({ storage: memoryStorage, limits: { fileSize: 15 * 1024 * 1024 }, fileFilter: dataFilter });
module.exports.normaliserEnJpeg = normaliserEnJpeg;
module.exports.ImageIllisible = ImageIllisible;
module.exports.EXT_TEMPORAIRE = EXT_TEMPORAIRE;
