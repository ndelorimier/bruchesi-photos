// File d'envoi des photos de l'équipe.
// - L'état vit dans ce module : l'envoi continue si la personne change d'écran.
// - Les photos pas encore envoyées sont gardées dans IndexedDB, par compte employé :
//   fermer l'application ou perdre le réseau ne fait rien perdre.
// - Une photo est effacée de l'appareil dès que le serveur l'a acceptée, à la déconnexion
//   volontaire (`effacerDeLAppareil`) et, si elle est abandonnée, après 7 jours : ce sont
//   des photos d'enfants, souvent sur un téléphone personnel. Une session simplement
//   expirée n'efface rien.
import { computed, reactive } from 'vue';
import axios from 'axios';
import { useAuthStore } from '../../stores/auth';
import { useToast } from '../../composables/useToast';
import { compresser } from './compression';

const DELAI_ENVOI = 120000;
const CONSERVATION_MS = 7 * 24 * 3600 * 1000;
const toast = useToast();

// Statuts d'un élément :
//   pret (choisie, envoi pas demandé) · attente (envoi demandé, partira dès que possible)
//   compression · envoi · fait · echec
export const file = reactive({
  elements: [], // { id, nom, fichier, taille, url, statut, progression, erreur, reseau }
  semaineId: '',
  enCours: false,
  enLigne: navigator.onLine,
  /** IndexedDB utilisable : sinon les photos ne survivent pas à la fermeture de la page. */
  gardee: true,
  /** Nombre de photos retrouvées au dernier chargement. */
  retrouvees: 0,
});

const compter = (...statuts) => file.elements.filter((e) => statuts.includes(e.statut)).length;
export const nbFaits = computed(() => compter('fait'));
export const nbEchecs = computed(() => compter('echec'));
export const nbPrets = computed(() => compter('pret'));
export const nbEnAttente = computed(() => compter('attente'));
export const nbNonEnvoyees = computed(() => file.elements.length - nbFaits.value);
export const progressionGlobale = computed(() => {
  const total = file.elements.length;
  if (!total) return 0;
  const somme = file.elements.reduce((s, e) => s + (e.statut === 'fait' ? 100 : e.statut === 'envoi' ? e.progression : 0), 0);
  return Math.round(somme / total);
});

// ---------------------------------------------------------------- IndexedDB

const BASE = 'bruchesi-envois';
const MAGASIN = 'photos';
let ouverture = null;

function ouvrirBase() {
  if (!ouverture) {
    ouverture = new Promise((resoudre, rejeter) => {
      const r = indexedDB.open(BASE, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(MAGASIN, { keyPath: 'id' });
      r.onsuccess = () => resoudre(r.result);
      r.onerror = () => rejeter(r.error);
    });
    ouverture.catch(() => { ouverture = null; });
  }
  return ouverture;
}

async function enBase(mode, operation) {
  const base = await ouvrirBase();
  return new Promise((resoudre, rejeter) => {
    const tx = base.transaction(MAGASIN, mode);
    const r = operation(tx.objectStore(MAGASIN));
    tx.oncomplete = () => resoudre(r.result);
    tx.onerror = () => rejeter(tx.error);
    tx.onabort = () => rejeter(tx.error);
  });
}

// Écritures d'un même élément l'une après l'autre (une suppression ne double jamais l'ajout).
const ecritures = new Map(); // id -> dernière promesse
function enchainer(id, operation) {
  const p = (ecritures.get(id) || Promise.resolve()).then(operation).catch(() => { file.gardee = false; });
  ecritures.set(id, p);
  return p;
}

function garder(e) {
  const compte = proprietaire;
  const demande = e.statut !== 'pret' && e.statut !== 'echec';
  return enchainer(e.id, async () => {
    // Déconnexion entre-temps : ne rien réécrire sur l'appareil.
    if (compte === null || compte !== proprietaire) return;
    await enBase('readwrite', (m) => m.put({ id: e.id, compte, nom: e.nom, fichier: e.fichier, demande }));
    e.enBase = true;
  });
}

function oublier(e) {
  return enchainer(e.id, () => enBase('readwrite', (m) => m.delete(e.id)));
}

// Faux si un autre onglet a déjà envoyé (ou retiré) cette photo.
async function encoreAEnvoyer(e) {
  await ecritures.get(e.id);
  if (!e.enBase) return true;
  try { return (await enBase('readonly', (m) => m.count(e.id))) > 0; } catch { return true; }
}

/** Nombre de photos non envoyées gardées sur l'appareil pour la personne connectée. */
export async function compterGardees() {
  const compte = compteCourant();
  try {
    return (await enBase('readonly', (m) => m.getAll())).filter((g) => g.compte === compte).length;
  } catch {
    return compte === proprietaire ? nbNonEnvoyees.value : 0;
  }
}

/** Efface de l'appareil toutes les photos gardées. Rend `false` si l'effacement a échoué. */
export async function effacerDeLAppareil() {
  const enCours = [...ecritures.values()];
  file.elements.forEach((e) => URL.revokeObjectURL(e.url));
  file.elements = [];
  file.retrouvees = 0;
  proprietaire = null;
  try {
    await Promise.all(enCours);
    await enBase('readwrite', (m) => m.clear());
    return true;
  } catch {
    return typeof indexedDB === 'undefined';
  }
}

// L'id commence par la date d'ajout (voir `ajouter`).
async function effacerPerimees() {
  const limite = Date.now() - CONSERVATION_MS;
  const cles = await enBase('readonly', (m) => m.getAllKeys());
  for (const id of cles) {
    if (Number(String(id).split('-')[0]) < limite) await enBase('readwrite', (m) => m.delete(id));
  }
}

// ---------------------------------------------------------------- Contenu de la file

let proprietaire = null; // identifiant de l'employé à qui appartient la file en mémoire
let compteur = 0;

const compteCourant = () => {
  const u = useAuthStore().user;
  return u && u.type === 'employe' ? u.id : null;
};
const cleSemaine = () => `bruchesi_envoi_semaine_${proprietaire}`;

function creer({ id, nom, fichier, statut }) {
  return {
    id, nom, fichier, statut,
    taille: fichier.size,
    url: URL.createObjectURL(fichier),
    progression: 0, erreur: '', reseau: false, enBase: false,
  };
}

/** À appeler à l'ouverture de l'écran : retrouve la file de la personne connectée. */
export async function ouvrirFile() {
  const compte = compteCourant();
  if (compte === null || compte === proprietaire) { reprendre(); return; }
  // Autre personne sur le même appareil : sa file n'est pas celle d'avant.
  file.elements.forEach((e) => URL.revokeObjectURL(e.url));
  file.elements = [];
  file.semaineId = '';
  file.retrouvees = 0;
  proprietaire = compte;
  try {
    await effacerPerimees();
    const gardees = (await enBase('readonly', (m) => m.getAll())).filter((g) => g.compte === compte);
    if (proprietaire !== compte || !gardees.length) return;
    gardees.sort((a, b) => (a.id < b.id ? -1 : 1));
    const restaurees = gardees.map((g) => ({
      ...creer({ ...g, statut: g.demande ? 'attente' : 'pret' }), enBase: true,
    }));
    file.elements = [...restaurees, ...file.elements];
    file.retrouvees = restaurees.length;
    if (!file.semaineId) file.semaineId = Number(localStorage.getItem(cleSemaine())) || '';
  } catch {
    file.gardee = false;
  }
  reprendre();
}

export function choisirSemaine(id) {
  file.semaineId = id;
  try { localStorage.setItem(cleSemaine(), id); } catch { /* stockage plein ou bloqué */ }
}

export function ajouter(fichiers) {
  for (const f of fichiers) {
    compteur += 1;
    const id = `${Date.now()}-${String(compteur).padStart(5, '0')}-${Math.random().toString(36).slice(2, 8)}`;
    file.elements.push(creer({ id, nom: f.name || 'photo.jpg', fichier: f, statut: 'pret' }));
    garder(file.elements[file.elements.length - 1]); // la version réactive
  }
}

export function retirer(e) {
  if (e.statut === 'compression' || e.statut === 'envoi') return;
  file.elements = file.elements.filter((x) => x.id !== e.id);
  URL.revokeObjectURL(e.url);
  oublier(e);
}

export function vider() {
  if (file.enCours) return;
  [...file.elements].forEach(retirer);
}

/** Retire de la liste les photos déjà envoyées. */
export function retirerEnvoyees() {
  file.elements.filter((e) => e.statut === 'fait').forEach(retirer);
}

// ---------------------------------------------------------------- Envoi

function mettreEnAttente(elements) {
  for (const e of elements) {
    e.statut = 'attente';
    e.erreur = '';
    e.reseau = false;
    e.progression = 0;
    garder(e);
  }
}

/** Demande l'envoi des photos prêtes. Les échecs ont leur propre relance (`reessayer`). */
export function envoyer() {
  if (!file.semaineId) return;
  mettreEnAttente(file.elements.filter((e) => e.statut === 'pret'));
  reprendre();
}

/** Relance seulement les échecs (ou un seul, si un élément est donné). */
export function reessayer(element) {
  if (!file.semaineId) return;
  mettreEnAttente(element ? [element] : file.elements.filter((e) => e.statut === 'echec'));
  reprendre();
}

async function reprendre() {
  if (file.enCours || !file.enLigne || !file.semaineId || !nbEnAttente.value) return;
  file.enCours = true;
  const avant = nbFaits.value;
  try {
    // Un seul onglet envoie à la fois : jamais la même photo deux fois.
    if (navigator.locks) await navigator.locks.request('bruchesi-envoi', boucle);
    else await boucle();
  } finally {
    file.enCours = false;
  }
  const parties = nbFaits.value - avant;
  if (nbEchecs.value) {
    toast.error(`${pluriel(parties, 'photo envoyée', 'photos envoyées')}, ${nbEchecs.value} en échec.`);
  } else if (parties > 0 && !nbEnAttente.value) {
    toast.success(`${pluriel(parties, 'photo envoyée', 'photos envoyées')}, en attente d'approbation.`);
  }
  // Le réseau est revenu pendant que la boucle s'arrêtait : on repart.
  if (navigator.onLine && nbEnAttente.value && compteCourant() === proprietaire) reprendre();
}

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

// Une photo à la fois : un échec ne perd pas les autres.
async function boucle() {
  for (;;) {
    const e = file.elements.find((x) => x.statut === 'attente');
    if (!e || !file.enLigne || compteCourant() !== proprietaire) return;
    e.statut = 'compression';
    if (!(await encoreAEnvoyer(e))) {
      file.elements = file.elements.filter((x) => x.id !== e.id);
      URL.revokeObjectURL(e.url);
      continue;
    }
    if (!(await envoyerUne(e))) return;
  }
}

/** Rend `false` s'il faut arrêter la boucle (réseau coupé, session finie). */
async function envoyerUne(e) {
  const compte = proprietaire;
  try {
    const f = await compresser(e.fichier);
    if (compteCourant() !== compte) { e.statut = 'attente'; return false; }
    e.statut = 'envoi';
    e.progression = 0;
    const formulaire = new FormData();
    formulaire.append('semaineId', file.semaineId);
    formulaire.append('photos', f, f.name || e.nom);
    const { data } = await axios.post('/api/photos/upload', formulaire, {
      timeout: DELAI_ENVOI,
      onUploadProgress: (p) => { if (p.total) e.progression = Math.min(100, Math.round((p.loaded / p.total) * 100)); },
    });
    if (data?.refuses?.length) {
      echouer(e, raisonLisible(data.refuses[0].raison));
      return true;
    }
    e.statut = 'fait';
    await oublier(e);
    return true;
  } catch (err) {
    const statut = err.response?.status;
    if (statut === 401) { e.statut = 'attente'; return false; } // l'intercepteur renvoie à la connexion
    if (!err.response) {
      // Tout était parti mais la réponse s'est perdue : la photo est peut-être arrivée.
      // Pas de reprise automatique, pour ne pas créer de doublon.
      if (e.progression >= 100) {
        echouer(e, 'Réponse non reçue. La photo est peut-être arrivée : la renvoyer peut créer un doublon.');
        return navigator.onLine;
      }
      if (!navigator.onLine) { e.statut = 'attente'; e.progression = 0; return false; }
      echouer(e, 'Réseau trop faible.');
      e.reseau = true;
      return true;
    }
    if (statut === 415) echouer(e, raisonLisible(err.response.data?.refuses?.[0]?.raison || 'IMAGE_ILLISIBLE'));
    else if (statut === 413) echouer(e, 'Fichier trop lourd (20 Mo au plus).');
    else if (statut === 403) echouer(e, 'Ton compte ne permet pas d\'envoyer des photos.');
    else echouer(e, 'Le serveur n\'a pas pu enregistrer la photo.');
    return true;
  }
}

function echouer(e, message) {
  e.statut = 'echec';
  e.erreur = message;
  garder(e);
}

function raisonLisible(raison) {
  return raison === 'IMAGE_ILLISIBLE' ? 'Format non lisible, essaie en JPEG.' : 'Photo refusée par le serveur.';
}

window.addEventListener('offline', () => { file.enLigne = false; });
window.addEventListener('online', () => {
  file.enLigne = true;
  if (compteCourant() !== proprietaire) return;
  mettreEnAttente(file.elements.filter((e) => e.statut === 'echec' && e.reseau));
  reprendre();
});
