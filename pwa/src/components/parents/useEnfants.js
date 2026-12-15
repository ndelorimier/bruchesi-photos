// Dossier du parent connecté : une ligne par enfant (`GET /api/parents/me`).
import { computed } from 'vue';
import axios from 'axios';
import { useAsync } from '../../composables/useAsync';

export function useEnfants() {
  const { data: lignes, error, loading, loaded, retry } = useAsync(
    () => axios.get('/api/parents/me').then((r) => r.data),
    { initialData: [] },
  );

  const enfants = computed(() => lignes.value.map((p) => p.campeur).filter(Boolean));

  // Les deux fonctions suivantes reportent à l'écran ce que le serveur vient
  // d'enregistrer, sans recharger le dossier.
  function noterConsentement(consent) {
    lignes.value = lignes.value.map((p) => ({
      ...p,
      consentementBiometrie: consent,
      // Au retrait, le serveur annule aussi l'enrôlement de chaque enfant.
      campeur: p.campeur && !consent ? { ...p.campeur, statut: 'AUCUN' } : p.campeur,
    }));
  }

  function noterPhotoReference(campeurId) {
    lignes.value = lignes.value.map((p) => (p.campeur?.id !== campeurId ? p : {
      ...p,
      campeur: { ...p.campeur, faceProfiles: [...(p.campeur.faceProfiles || []), { type: 'PARENT_SUBMIT' }] },
    }));
  }

  return { lignes, enfants, error, loading, loaded, retry, noterConsentement, noterPhotoReference };
}
