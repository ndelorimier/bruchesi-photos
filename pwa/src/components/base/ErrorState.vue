<template>
  <div role="alert" class="flex flex-col items-center gap-3 rounded-bloc bg-dispo-presque-fond px-6 py-8 text-center text-encre">
    <BaseIcon name="alerte" :size="30" class="text-feu-texte" />
    <component :is="`h${headingLevel}`" class="m-0 text-xl font-extrabold tracking-titre">{{ title }}</component>
    <div v-if="message || $slots.default" class="max-w-prose text-base leading-normal">
      <slot>{{ message }}</slot>
    </div>
    <div v-if="retry || $slots.action" class="mt-2 flex flex-wrap items-center justify-center gap-3">
      <BaseButton v-if="retry" variant="encre" size="sm" icon="recharger" :loading="retrying" @click="emit('retry')">
        {{ retryLabel }}
      </BaseButton>
      <slot name="action" />
    </div>
  </div>
</template>

<script setup>
import BaseIcon from './BaseIcon.vue';
import BaseButton from './BaseButton.vue';

defineProps({
  /** Ce qui n'a pas fonctionné. Le texte par défaut ne tutoie ni ne vouvoie. */
  title: { type: String, default: 'Le chargement a échoué' },
  /** Détail lisible (jamais un code d'erreur brut). Remplaçable par l'emplacement par défaut. */
  message: { type: String, default: '' },
  /** Affiche le bouton de relance. */
  retry: { type: Boolean, default: true },
  retryLabel: { type: String, default: 'Réessayer' },
  /** La relance est en cours : le bouton tourne. */
  retrying: { type: Boolean, default: false },
  headingLevel: { type: [Number, String], default: 2 },
});

const emit = defineEmits(['retry']);
</script>
