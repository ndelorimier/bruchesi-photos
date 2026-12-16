<template>
  <BaseModal v-model:open="open" size="lg" :title="titre" :persistent="!!enCours">
    <div v-if="loading" aria-busy="true">
      <span class="sr-only" role="status">Chargement de la photo</span>
      <Skeleton shape="photo" ratio="4 / 3" />
    </div>
    <ErrorState
      v-else-if="error"
      :heading-level="3"
      :message="introuvable ? 'Cette photo n\'existe plus.' : errorMessage"
      :retry="!introuvable"
      @retry="retry"
    />
    <div v-else-if="data" class="flex flex-col gap-4">
      <p class="m-0 flex flex-wrap items-center gap-2">
        <StatusBadge v-bind="STATUTS_PHOTO[data.photo.statut]" />
        <StatusBadge :tone="data.photo.semaine ? 'neutre' : 'attention'" icon="calendrier" :label="data.photo.semaine?.nom || 'Sans semaine'" />
        <StatusBadge v-if="data.photo.iaErreur" tone="attention" icon="alerte" label="Analyse échouée" />
      </p>
      <PhotoTagger :photo="data.photo" :campeurs="data.campeurs" @change="(ids) => (idsEnfants = ids)" />
      <p class="m-0 text-[15px] text-encre-60">La correction n'envoie pas de notification aux parents.</p>
      <p v-if="erreur" role="alert" class="m-0 font-bold text-feu-texte">{{ erreur }}</p>
    </div>

    <template #footer="{ close }">
      <BaseButton v-if="data && !error" variant="danger" icon="corbeille" class="sm:mr-auto" :loading="enCours === 'suppression'" :disabled="!!enCours" @click="supprimer">Supprimer la photo</BaseButton>
      <BaseButton variant="fantome" :disabled="!!enCours" @click="close()">Fermer</BaseButton>
      <BaseButton v-if="data && !error" :loading="enCours === 'noms'" :disabled="loading || !!enCours" @click="enregistrer">Enregistrer</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';
import BaseModal from '../base/BaseModal.vue';
import ErrorState from '../base/ErrorState.vue';
import Skeleton from '../base/Skeleton.vue';
import StatusBadge from '../base/StatusBadge.vue';
import PhotoTagger from '../PhotoTagger.vue';
import { messageErreur, useAsync } from '../../composables/useAsync';
import { useToast } from '../../composables/useToast';
import { STATUTS_PHOTO, jourHeure } from './formats';

const props = defineProps({
  photoId: { type: Number, default: null },
  /** `(ids) => Promise<boolean>` : confirme, supprime, annonce le résultat. */
  supprimerPhotos: { type: Function, required: true },
});
const emit = defineEmits(['modifiee']);
const open = defineModel('open', { type: Boolean, default: false });

const toast = useToast();
const idsEnfants = ref([]);
const enCours = ref(''); // '' | 'noms' | 'suppression'
const erreur = ref('');
let campeurs = null; // gardés d'une photo à l'autre

// Sans le détail, rien n'est enregistrable : une liste de noms incomplète effacerait les étiquettes.
const { data, loading, error, errorMessage, execute, retry } = useAsync(async (id) => {
  const [photo, liste] = await Promise.all([
    axios.get(`/api/admin/photos/${id}`).then((r) => r.data),
    campeurs || axios.get('/api/campeurs').then((r) => r.data),
  ]);
  campeurs = liste;
  return { photo, campeurs: liste };
}, { immediate: false, resetOnExecute: true });
const introuvable = computed(() => error.value?.response?.status === 404);
const titre = computed(() => (data.value ? `Photo du ${jourHeure(data.value.photo.uploadedAt)}` : 'Photo'));

watch([open, () => props.photoId], ([ouvert, id]) => {
  if (!ouvert || !id) return;
  erreur.value = '';
  idsEnfants.value = [];
  execute(id);
}, { immediate: true });

async function enregistrer() {
  enCours.value = 'noms';
  erreur.value = '';
  const { id } = data.value.photo;
  try {
    const { data: maj } = await axios.put(`/api/photos/${id}/tags`, { tags: idsEnfants.value.map((campeurId) => ({ campeurId })) });
    toast.success('Enfants mis à jour.');
    emit('modifiee', { id, tags: maj.tags });
    open.value = false;
  } catch (err) {
    erreur.value = messageErreur(err, "Les noms n'ont pas pu être enregistrés. Réessaie.");
  } finally {
    enCours.value = '';
  }
}

async function supprimer() {
  enCours.value = 'suppression';
  try {
    if (await props.supprimerPhotos([data.value.photo])) open.value = false;
  } finally {
    enCours.value = '';
  }
}
</script>
