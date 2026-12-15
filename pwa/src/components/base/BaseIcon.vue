<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    :width="size"
    :height="size"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="shrink-0"
    :role="label ? 'img' : undefined"
    :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'"
    focusable="false"
    v-html="trace"
  />
</template>

<script setup>
import { computed } from 'vue';
import { ICONES } from './icones';

const props = defineProps({
  /** Nom de l'icône : une clé de `icones.js` (photos, cloche, profil, valider…). */
  name: { type: String, required: true },
  /** Côté en pixels. */
  size: { type: [Number, String], default: 24 },
  /** Épaisseur du trait. 2 par défaut ; 2.4 pour une entrée active ou une petite taille. */
  strokeWidth: { type: [Number, String], default: 2 },
  /** Nom accessible. Sans lui, l'icône est décorative (`aria-hidden`). */
  label: { type: String, default: '' },
});

// Le contenu vient exclusivement de `icones.js` (chaînes fixes du dépôt) : aucun
// texte d'utilisateur n'atteint ce `v-html`.
const trace = computed(() => {
  const t = ICONES[props.name];
  if (!t && import.meta.env.DEV) console.warn(`[BaseIcon] icône inconnue : « ${props.name} »`);
  return t || '';
});
</script>
