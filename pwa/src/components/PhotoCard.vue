<template>
  <button
    type="button"
    :aria-label="libelle"
    class="relative block w-full cursor-pointer rounded-vignette border-0 bg-transparent p-0 text-left"
    @click="$emit('click', photo)"
  >
    <VignettePhoto :photo-id="photo.id" :alt="libelle" />
    <StatusBadge v-if="nouvelle && grande" tone="accent" label="Nouveau" class="absolute left-2 top-2" />
    <span
      v-else-if="nouvelle" aria-hidden="true"
      class="absolute left-2 top-2 h-3.5 w-3.5 rounded-pastille border-filet border-creme bg-feu"
    />
    <span
      v-if="afficherNoms && prenoms.length"
      aria-hidden="true"
      class="absolute inset-x-1 bottom-1 flex"
    >
      <span class="truncate rounded-pastille bg-encre px-2 py-0.5 text-etiquette font-bold text-creme">{{ prenoms.join(', ') }}</span>
    </span>
  </button>
</template>

<script setup>
import { computed } from 'vue';
import StatusBadge from './base/StatusBadge.vue';
import VignettePhoto from './parents/VignettePhoto.vue';
import { datePhoto, enumerer, jourEnLettres, prenomsPhoto } from './parents/texte';

const props = defineProps({
  photo: { type: Object, required: true },
  /** Publiée depuis la dernière visite. */
  nouvelle: { type: Boolean, default: false },
  /** Grande vignette : la pastille « Nouveau » y tient en toutes lettres. */
  grande: { type: Boolean, default: false },
  /** Utile seulement quand la liste mêle plusieurs enfants. */
  afficherNoms: { type: Boolean, default: false },
});
defineEmits(['click']);

const prenoms = computed(() => prenomsPhoto(props.photo));
const libelle = computed(() => {
  const qui = prenoms.value.length ? `Photo de ${enumerer(prenoms.value)}` : 'Photo du camp';
  const jour = jourEnLettres(datePhoto(props.photo)).toLowerCase();
  return [qui, jour, props.nouvelle ? 'nouvelle' : ''].filter(Boolean).join(', ');
});
</script>
