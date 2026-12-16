// Demande de confirmation sous forme de promesse :
//   const confirm = useConfirm();
//   if (await confirm({ title: 'Supprimer la photo ?', confirmLabel: 'Supprimer la photo', destructive: true })) { … }
// `ConfirmHost`, monté une seule fois dans `App.vue`, affiche la fenêtre.
// Utilisable hors d'un composant. Les demandes simultanées passent l'une après l'autre.
import { shallowRef } from 'vue';

/** Demande affichée en ce moment : `{ options, resoudre }` ou `null`. Réservé à ConfirmHost. */
export const demandeCourante = shallowRef(null);
const attente = [];

function suivante() {
  demandeCourante.value = attente.shift() || null;
}

/**
 * @param {object} options
 * @param {string} options.title          La question, objet nommé.
 * @param {string} options.confirmLabel   Verbe de l'action (« Supprimer la photo »), jamais « OK ».
 * @param {string} [options.message]      Phrase d'explication.
 * @param {string[]} [options.consequences]  Conséquences, une par ligne.
 * @param {string} [options.cancelLabel]  « Annuler » par défaut.
 * @param {boolean} [options.destructive] Action irréversible.
 * @returns {Promise<boolean>} `true` si l'action est confirmée, `false` sinon (Annuler, Échap).
 */
function confirm(options) {
  return new Promise((resoudre) => {
    attente.push({ options, resoudre });
    if (!demandeCourante.value) suivante();
  });
}

/** Réservé à ConfirmHost : clôt la demande affichée et passe à la suivante. */
export function repondre(reponse) {
  const demande = demandeCourante.value;
  if (!demande) return;
  demande.resoudre(reponse);
  suivante();
}

export function useConfirm() {
  return confirm;
}
