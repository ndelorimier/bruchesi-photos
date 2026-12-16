// File de messages brefs (« Photo approuvée », « Photo rejetée — Annuler »).
// L'état est partagé par toute l'application ; `ToastHost`, monté une seule fois
// dans `App.vue`, l'affiche. Utilisable hors d'un composant (store, intercepteur).
import { reactive, readonly } from 'vue';

const MAX_VISIBLES = 3;
const DUREE = 5000; // message simple
const DUREE_ACTION = 8000; // message avec action : le temps de lire ET de réagir

const messages = reactive([]);
let compteur = 0;

function trouver(id) {
  return messages.find((m) => m.id === id);
}

function lancer(m) {
  if (m.duree <= 0 || m.minuterie || m.enPause) return;
  m.debut = Date.now();
  m.minuterie = setTimeout(() => retirer(m.id, 'delai'), m.reste);
}

// Seuls les messages visibles décomptent leur délai ; les autres attendent leur tour.
function synchroniser() {
  messages.slice(0, MAX_VISIBLES).forEach(lancer);
}

function retirer(id, raison) {
  const i = messages.findIndex((m) => m.id === id);
  if (i === -1) return;
  const [m] = messages.splice(i, 1);
  clearTimeout(m.minuterie);
  if (raison !== 'action') m.onExpire?.();
  m.resoudre?.(raison === 'action');
  synchroniser();
}

/**
 * Affiche un message. Renvoie son identifiant.
 * @param {object} options
 * @param {string} options.message  Texte court, une phrase.
 * @param {'info'|'succes'|'erreur'} [options.tone]
 * @param {number} [options.duration]  Millisecondes ; 0 = reste jusqu'à fermeture.
 * @param {{label: string, onClick: Function}} [options.action]  Bouton facultatif.
 * @param {Function} [options.onExpire]  Appelé si le message part SANS que l'action ait été activée.
 */
function show(options) {
  const o = typeof options === 'string' ? { message: options } : options;
  compteur += 1;
  const duree = o.duration ?? (o.action ? DUREE_ACTION : DUREE);
  messages.push({
    id: compteur,
    message: o.message,
    tone: o.tone || 'info',
    action: o.action || null,
    onExpire: o.onExpire || null,
    resoudre: o.resoudre || null,
    duree,
    reste: duree,
    debut: 0,
    minuterie: null,
    enPause: false,
  });
  synchroniser();
  return compteur;
}

/** Ferme un message (sans déclencher son action). */
function dismiss(id) {
  retirer(id, 'fermeture');
}

/** Active le bouton d'action d'un message, puis le retire. Réservé à ToastHost. */
function runAction(id) {
  const m = trouver(id);
  if (!m) return;
  const action = m.action;
  retirer(id, 'action');
  action?.onClick?.();
}

/** Survol ou focus : le délai s'arrête (WCAG 2.2.1). */
function pause(id) {
  const m = trouver(id);
  if (!m || m.enPause) return;
  m.enPause = true;
  if (m.minuterie) {
    clearTimeout(m.minuterie);
    m.minuterie = null;
    m.reste = Math.max(1500, m.reste - (Date.now() - m.debut));
  }
}

function resume(id) {
  const m = trouver(id);
  if (!m || !m.enPause) return;
  m.enPause = false;
  synchroniser();
}

/**
 * Message avec bouton « Annuler » et délai. La promesse rend `true` si la
 * personne a annulé, `false` si le délai est écoulé ou le message fermé.
 * À préférer : faire l'action tout de suite, puis la défaire si la promesse rend `true`
 * (une action remise à la fin du délai serait perdue si l'onglet se ferme entre-temps).
 */
function undoable(message, { delay = DUREE_ACTION, label = 'Annuler', tone = 'info' } = {}) {
  return new Promise((resoudre) => {
    show({ message, tone, duration: delay, action: { label }, resoudre });
  });
}

const api = {
  /** Liste réactive des messages (lecture seule), pour ToastHost. */
  toasts: readonly(messages),
  maxVisibles: MAX_VISIBLES,
  show,
  info: (message, options = {}) => show({ ...options, message, tone: 'info' }),
  success: (message, options = {}) => show({ ...options, message, tone: 'succes' }),
  error: (message, options = {}) => show({ ...options, message, tone: 'erreur', duration: options.duration ?? 8000 }),
  undoable,
  dismiss,
  clear: () => [...messages].forEach((m) => retirer(m.id, 'fermeture')),
  runAction,
  pause,
  resume,
};

export function useToast() {
  return api;
}
