const axios = require('axios');
const fs = require('fs');
const FormData = require('form-data');

const BASE = () => process.env.COMPREFACE_URL;
const KEY = () => process.env.COMPREFACE_API_KEY;

// Timeouts explicites : sans eux, un socket suspendu (Mac endormi / Wi-Fi coupé pendant
// la requête) laisse la promesse en attente pour toujours et gèle le worker de reconnaissance.
const TIMEOUT_MS = 30000;        // upload + reconnaissance
const TIMEOUT_COURT_MS = 10000;  // création / suppression de sujet
const TIMEOUT_PING_MS = 3000;    // sonde de disponibilité
const CODE_AUCUN_VISAGE = 28;    // code CompreFace « No face is found in the given image »

async function creerSujet(nom) {
  const res = await axios.post(
    `${BASE()}/api/v1/recognition/subjects`,
    { subject: nom },
    { headers: { 'x-api-key': KEY() }, timeout: TIMEOUT_COURT_MS }
  );
  return res.data.subject;
}

async function ajouterImage(subject, imagePath) {
  const form = new FormData();
  form.append('file', fs.createReadStream(imagePath));
  const res = await axios.post(
    `${BASE()}/api/v1/recognition/faces?subject=${encodeURIComponent(subject)}`,
    form,
    { headers: { ...form.getHeaders(), 'x-api-key': KEY() }, timeout: TIMEOUT_MS }
  );
  return res.data;
}

// Ajoute un exemple depuis un Buffer en mémoire (pas de fichier temporaire à écrire/purger
// — utile pour les recadrages de visages, données biométriques qu'on ne veut pas sur disque).
async function ajouterImageBuffer(subject, buffer) {
  const form = new FormData();
  form.append('file', buffer, { filename: 'face.jpg', contentType: 'image/jpeg' });
  const res = await axios.post(
    `${BASE()}/api/v1/recognition/faces?subject=${encodeURIComponent(subject)}`,
    form,
    { headers: { ...form.getHeaders(), 'x-api-key': KEY() }, timeout: TIMEOUT_MS }
  );
  return res.data;
}

// `image` : chemin d'un fichier OU Buffer JPEG déjà en mémoire (version réduite préparée
// par faceQueue). Les boîtes renvoyées sont en pixels DE L'IMAGE ENVOYÉE.
async function reconnaitre(image, { limit = 5, detProbThreshold = 0.8 } = {}) {
  const form = new FormData();
  if (Buffer.isBuffer(image)) {
    form.append('file', image, { filename: 'photo.jpg', contentType: 'image/jpeg' });
  } else {
    form.append('file', fs.createReadStream(image));
  }
  let res;
  try {
    res = await axios.post(
      `${BASE()}/api/v1/recognition/recognize?limit=${limit}&det_prob_threshold=${detProbThreshold}`,
      form,
      { headers: { ...form.getHeaders(), 'x-api-key': KEY() }, timeout: TIMEOUT_MS }
    );
  } catch (e) {
    // CompreFace répond 400 / code 28 quand l'image ne contient aucun visage : ce n'est
    // pas une erreur, c'est un résultat vide.
    if (e.response && e.response.status === 400 && e.response.data && e.response.data.code === CODE_AUCUN_VISAGE) {
      return [];
    }
    throw e;
  }
  // Retourne tableau de { box, subjects: [{ subject, similarity }] }
  return res.data.result || [];
}

async function supprimerSujet(nom) {
  await axios.delete(
    `${BASE()}/api/v1/recognition/subjects/${encodeURIComponent(nom)}`,
    { headers: { 'x-api-key': KEY() }, timeout: TIMEOUT_COURT_MS }
  );
}

// La clé est-elle renseignée ? (test local, aucun appel réseau)
function estConfigure() {
  const k = KEY();
  return !!BASE() && !!k && !k.startsWith('set-after') && !k.startsWith('change');
}

// Vérifie que CompreFace répond — 'ok' | 'non-configure' | 'injoignable'.
// Appel le plus léger qui valide à la fois le service et la clé : UNE entrée de la liste
// paginée des exemples (au lieu de la liste complète des sujets).
async function ping() {
  if (!estConfigure()) return 'non-configure';
  try {
    await axios.get(`${BASE()}/api/v1/recognition/faces`, {
      params: { page: 0, size: 1 },
      headers: { 'x-api-key': KEY() },
      timeout: TIMEOUT_PING_MS,
    });
    return 'ok';
  } catch {
    return 'injoignable';
  }
}

module.exports = { creerSujet, ajouterImage, ajouterImageBuffer, reconnaitre, supprimerSujet, ping, estConfigure };
