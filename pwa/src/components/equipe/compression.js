// Compression côté client avant l'envoi : 1920 px au plus, JPEG 0,82, orientation EXIF
// appliquée. Un format que le navigateur ne sait pas décoder (HEIC sur Chrome) part tel quel.
const COTE_MAX = 1920;
const QUALITE = 0.82;

export async function compresser(fichier) {
  if (!fichier.type || !fichier.type.startsWith('image/')) return fichier;
  try {
    const bitmap = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
    const ratio = Math.min(1, COTE_MAX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', QUALITE));
    if (!blob || blob.size >= fichier.size) return fichier; // aucun gain : l'original part
    const nom = (fichier.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], nom, { type: 'image/jpeg' });
  } catch {
    return fichier;
  }
}
