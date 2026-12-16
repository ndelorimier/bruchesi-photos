// États d'un appel asynchrone : chargement, erreur, données, relance.
//   const { data, loading, error, errorMessage, retry } = useAsync(() => axios.get('/api/photos').then((r) => r.data));
// Si deux appels se chevauchent, seul le résultat du DERNIER lancé est retenu.
import { computed, ref, shallowRef } from 'vue';

const MESSAGE_PAR_DEFAUT = 'Une erreur est survenue. La connexion est peut-être coupée.';

/** Message lisible tiré d'une erreur axios (`{ error: '…' }` côté API) ou d'une erreur ordinaire. */
export function messageErreur(err, defaut = MESSAGE_PAR_DEFAUT) {
  if (!err) return '';
  const corps = err.response?.data;
  if (corps && typeof corps.error === 'string' && corps.error) return corps.error;
  if (corps && typeof corps.message === 'string' && corps.message) return corps.message;
  // Pas de message de l'API (hors ligne, délai dépassé, bogue) : le message technique n'est jamais montré.
  return defaut;
}

/**
 * @param {(...args: any[]) => Promise<any>} fn  La fonction à lancer ; ce qu'elle rend devient `data`.
 * @param {object} [options]
 * @param {boolean} [options.immediate=true]  Lancer tout de suite (sans argument).
 * @param {any} [options.initialData=null]    Valeur de `data` avant le premier résultat.
 * @param {boolean} [options.resetOnExecute=false]  Remettre `data` à sa valeur initiale à chaque lancement.
 * @param {string} [options.defaultMessage]   Message quand l'API n'en fournit pas.
 * @param {(err: any) => void} [options.onError]
 */
export function useAsync(fn, options = {}) {
  const { immediate = true, initialData = null, resetOnExecute = false, defaultMessage = MESSAGE_PAR_DEFAUT, onError } = options;

  const data = shallowRef(initialData);
  const error = shallowRef(null);
  const loading = ref(false);
  /** Au moins un appel a réussi. */
  const loaded = ref(false);
  let dernierAppel = 0;
  let derniersArguments = [];

  /** Lance l'appel. Rend les données, ou `undefined` en cas d'erreur (l'erreur est dans `error`, elle n'est pas relancée). */
  async function execute(...args) {
    dernierAppel += 1;
    const appel = dernierAppel;
    derniersArguments = args;
    loading.value = true;
    error.value = null;
    if (resetOnExecute) data.value = initialData;
    try {
      const resultat = await fn(...args);
      if (appel !== dernierAppel) return undefined;
      data.value = resultat;
      loaded.value = true;
      return resultat;
    } catch (err) {
      if (appel !== dernierAppel) return undefined;
      error.value = err;
      onError?.(err);
      return undefined;
    } finally {
      if (appel === dernierAppel) loading.value = false;
    }
  }

  /** Relance avec les mêmes arguments que le dernier appel. */
  function retry() {
    return execute(...derniersArguments);
  }

  /** Revient à l'état de départ et ignore tout appel encore en cours. */
  function reset() {
    dernierAppel += 1;
    data.value = initialData;
    error.value = null;
    loading.value = false;
    loaded.value = false;
  }

  const errorMessage = computed(() => messageErreur(error.value, defaultMessage));
  /** 'idle' | 'loading' | 'error' | 'success' — un seul état à la fois, pour un `v-if` en cascade. */
  const status = computed(() => (loading.value ? 'loading' : error.value ? 'error' : loaded.value ? 'success' : 'idle'));

  if (immediate) execute();

  return { data, error, errorMessage, loading, loaded, status, execute, retry, reset };
}
