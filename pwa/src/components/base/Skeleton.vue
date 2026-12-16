<template>
  <!-- Décoratif : le conteneur de la zone en chargement porte `aria-busy="true"`. -->
  <span v-if="shape === 'text'" aria-hidden="true" class="flex flex-col gap-2" :style="{ width: largeur }">
    <span
      v-for="n in Number(lines)"
      :key="n"
      class="block h-4 rounded-pastille bg-sable motion-safe:animate-pulse"
      :style="{ width: n === Number(lines) && Number(lines) > 1 ? '62%' : '100%' }"
    />
  </span>
  <span
    v-else
    aria-hidden="true"
    class="block bg-sable motion-safe:animate-pulse"
    :class="shape === 'circle' ? 'rounded-pastille' : shape === 'photo' ? 'rounded-vignette' : 'rounded-bloc'"
    :style="{ width: largeur, height: hauteur, aspectRatio: ratio || undefined }"
  />
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  /**
   * text   : une ou plusieurs lignes de texte.
   * block  : bloc aux coins de 16 px (carte, panneau).
   * photo  : vignette aux coins de 10 px, carrée par défaut.
   * circle : pastille ronde (avatar).
   */
  shape: { type: String, default: 'text', validator: (v) => ['text', 'block', 'photo', 'circle'].includes(v) },
  /** Nombre de lignes (forme text). */
  lines: { type: [Number, String], default: 1 },
  /** Largeur CSS (« 100% », « 12rem ») ou nombre de pixels. */
  width: { type: [Number, String], default: '' },
  /** Hauteur CSS ou nombre de pixels. */
  height: { type: [Number, String], default: '' },
  /** Proportion CSS (« 1 / 1 », « 4 / 3 ») à la place d'une hauteur. */
  ratio: { type: String, default: '' },
});

const unite = (v) => (v === '' || v == null ? undefined : typeof v === 'number' || /^\d+$/.test(v) ? `${v}px` : v);

const largeur = computed(() => unite(props.width) || (props.shape === 'circle' ? '44px' : '100%'));
const hauteur = computed(() => {
  if (props.height !== '') return unite(props.height);
  if (props.shape === 'circle') return largeur.value;
  if (props.ratio || props.shape === 'photo') return undefined;
  return '96px';
});
const ratio = computed(() => props.ratio || (props.shape === 'photo' && props.height === '' ? '1 / 1' : ''));
</script>
