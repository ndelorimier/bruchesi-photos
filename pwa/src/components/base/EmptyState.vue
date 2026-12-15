<template>
  <div class="flex flex-col items-center gap-3 px-6 py-10 text-center">
    <span v-if="icon" class="flex h-16 w-16 items-center justify-center rounded-pastille bg-sable text-encre">
      <BaseIcon :name="icon" :size="30" />
    </span>
    <component :is="`h${headingLevel}`" class="m-0 text-xl font-extrabold tracking-titre text-encre">{{ title }}</component>
    <div v-if="description || $slots.default" class="max-w-prose text-base leading-normal text-encre-60">
      <slot>{{ description }}</slot>
    </div>
    <div v-if="$slots.action" class="mt-2 flex flex-wrap items-center justify-center gap-3">
      <slot name="action" />
    </div>
  </div>
</template>

<script setup>
import BaseIcon from './BaseIcon.vue';

defineProps({
  /** Ce qui manque, en une phrase courte (« Aucune photo pour l'instant »). */
  title: { type: String, required: true },
  /** Pourquoi, et quoi faire. Remplaçable par l'emplacement par défaut. */
  description: { type: String, default: '' },
  /** Nom d'icône (BaseIcon). */
  icon: { type: String, default: '' },
  /** Niveau du titre (2 à 4), selon la place de l'état vide dans la page. */
  headingLevel: { type: [Number, String], default: 2 },
});
</script>
