const axios = require('axios');
const fs = require('fs');
const FormData = require('form-data');

const BASE = () => process.env.COMPREFACE_URL;
const KEY = () => process.env.COMPREFACE_API_KEY;

// Timeouts explicites : sans eux, un socket suspendu (Mac endormi / Wi-Fi coupé pendant
// la requête) laisse la promesse en attente pour toujours et gèle le worker de reconnaissance.
const TIMEOUT_MS = 30000;        // upload + reconnaissance
const TIMEOUT_COURT_MS = 10000;  // création / suppression de sujet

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

async function reconnaitre(imagePath, { limit = 5, detProbThreshold = 0.8 } = {}) {
  const form = new FormData();
  form.append('file', fs.createReadStream(imagePath));
  const res = await axios.post(
    `${BASE()}/api/v1/recognition/recognize?limit=${limit}&det_prob_threshold=${detProbThreshold}`,
    form,
    { headers: { ...form.getHeaders(), 'x-api-key': KEY() }, timeout: TIMEOUT_MS }
  );
  // Retourne tableau de { box, subjects: [{ subject, similarity }] }
  return res.data.result || [];
}

async function supprimerSujet(nom) {
  await axios.delete(
    `${BASE()}/api/v1/recognition/subjects/${encodeURIComponent(nom)}`,
    { headers: { 'x-api-key': KEY() }, timeout: TIMEOUT_COURT_MS }
  );
}

// Vérifie que CompreFace répond — 'ok' | 'non-configure' | 'injoignable'
async function ping() {
  if (!KEY() || KEY().startsWith('set-after') || KEY().startsWith('change')) return 'non-configure';
  try {
    await axios.get(`${BASE()}/api/v1/recognition/subjects`, {
      headers: { 'x-api-key': KEY() },
      timeout: 3000,
    });
    return 'ok';
  } catch {
    return 'injoignable';
  }
}

module.exports = { creerSujet, ajouterImage, ajouterImageBuffer, reconnaitre, supprimerSujet, ping };
