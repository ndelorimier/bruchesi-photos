// Repère des « nouvelles » photos : celles publiées après la dernière visite.
// Deux mémoires : `localStorage` retient la photo la plus récente déjà vue ;
// `sessionStorage` fige le repère pour toute la visite, sinon les pastilles
// « Nouveau » disparaîtraient en passant par Alertes ou Profil.
import { ref } from 'vue';
import { datePhoto } from './texte';

const CLE_VUE = 'bruchesi_derniere_photo_vue';
const CLE_REPERE = 'bruchesi_repere_visite';

const instant = (photo) => new Date(datePhoto(photo) || 0).getTime();

export function useDerniereVisite() {
  /** Instant de référence ; `null` à la toute première visite (rien n'est marqué « nouveau »). */
  const repere = ref(null);

  function noterVisite(photos) {
    try {
      let fige = sessionStorage.getItem(CLE_REPERE);
      if (fige === null) {
        fige = localStorage.getItem(CLE_VUE) ?? '';
        sessionStorage.setItem(CLE_REPERE, fige);
      }
      repere.value = fige === '' ? null : Number(fige);
      const plusRecente = photos.reduce((max, p) => Math.max(max, instant(p)), 0);
      localStorage.setItem(CLE_VUE, String(Math.max(plusRecente, Number(localStorage.getItem(CLE_VUE)) || 0)));
    } catch {
      repere.value = null; // stockage indisponible : aucune pastille
    }
  }

  const estNouvelle = (photo) => repere.value !== null && instant(photo) > repere.value;

  return { noterVisite, estNouvelle };
}
