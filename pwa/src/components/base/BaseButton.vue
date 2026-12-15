<template>
  <component
    :is="balise"
    v-bind="attributs"
    class="base-bouton inline-flex items-center justify-center gap-2 rounded-pastille font-extrabold no-underline select-none whitespace-nowrap transition-[background-color,border-color,color,transform] duration-200 ease-sortie"
    :class="[
      TAILLES[size],
      classesVariante,
      block ? 'w-full' : '',
      iconOnly ? 'aspect-square !px-0' : '',
      inactif ? 'cursor-not-allowed opacity-55' : 'cursor-pointer motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0',
      onDark ? 'sur-encre' : '',
    ]"
    :aria-busy="loading ? 'true' : undefined"
    :aria-disabled="inactif ? 'true' : undefined"
    @click="auClic"
  >
    <svg v-if="loading" class="animate-spin shrink-0" :width="tailleIcone" :height="tailleIcone" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="3" opacity=".3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
    </svg>
    <BaseIcon v-else-if="icon" :name="icon" :size="tailleIcone" stroke-width="2.2" />
    <span v-if="$slots.default" :class="iconOnly ? 'sr-only' : ''"><slot /></span>
    <span v-if="loading" class="sr-only">{{ loadingLabel }}</span>
    <BaseIcon v-if="iconEnd && !loading" :name="iconEnd" :size="tailleIcone" stroke-width="2.2" />
  </component>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import BaseIcon from './BaseIcon.vue';

const props = defineProps({
  /**
   * feu     : action principale de l'écran (aplat feu, texte ENCRE).
   * encre   : action principale sobre (aplat encre, texte crème).
   * clair   : aplat crème, texte encre — pour les fonds encre.
   * fantome : contour de 2 px, fond transparent — action secondaire.
   * danger  : action destructive (aplat feu-texte, texte papier).
   * lien    : texte souligné, sans pastille — action tertiaire.
   */
  variant: { type: String, default: 'encre', validator: (v) => ['feu', 'encre', 'clair', 'fantome', 'danger', 'lien'].includes(v) },
  /** sm : 44 px ; md : 52 px ; lg : 56 px. Aucune taille sous 44 px. */
  size: { type: String, default: 'md', validator: (v) => ['sm', 'md', 'lg'].includes(v) },
  /** Route interne : le bouton devient un `router-link`. */
  to: { type: [String, Object], default: null },
  /** Adresse externe ou téléchargement : le bouton devient un `a`. */
  href: { type: String, default: null },
  /** Type du `button` natif. */
  type: { type: String, default: 'button' },
  disabled: { type: Boolean, default: false },
  /** Affiche une roue, bloque les clics, garde le focus (aria-busy). */
  loading: { type: Boolean, default: false },
  /** Texte lu par les lecteurs d'écran pendant le chargement. */
  loadingLabel: { type: String, default: 'Chargement en cours' },
  /** Pleine largeur. */
  block: { type: Boolean, default: false },
  /** Nom d'icône (BaseIcon) avant le libellé. */
  icon: { type: String, default: '' },
  /** Nom d'icône après le libellé. */
  iconEnd: { type: String, default: '' },
  /** Bouton carré sans texte visible : le contenu de l'emplacement devient le nom accessible. */
  iconOnly: { type: Boolean, default: false },
  /** Le bouton est posé sur un fond encre : contour et focus passent au crème. */
  onDark: { type: Boolean, default: false },
});

const emit = defineEmits(['click']);

const TAILLES = {
  sm: 'min-h-cible min-w-cible px-4 text-sm',
  md: 'min-h-champ min-w-champ px-6 text-base',
  lg: 'min-h-[56px] min-w-[56px] px-7 text-[17px]',
};

const inactif = computed(() => props.disabled || props.loading);
const estLien = computed(() => !!(props.to || props.href));

const balise = computed(() => {
  if (props.to && !inactif.value) return RouterLink;
  if (estLien.value) return 'a';
  return 'button';
});

const attributs = computed(() => {
  if (props.to && !inactif.value) return { to: props.to };
  if (estLien.value) {
    // Lien inactif : plus de destination, mais il reste annoncé comme un lien désactivé.
    return inactif.value ? { role: 'link', tabindex: props.loading ? 0 : -1 } : { href: props.href };
  }
  // Pendant le chargement, le bouton n'est PAS `disabled` : il perdrait sinon
  // le focus clavier. Les clics sont bloqués dans `auClic`.
  return { type: props.type, disabled: props.disabled || undefined };
});

const classesVariante = computed(() => {
  const survol = !inactif.value;
  switch (props.variant) {
    case 'feu':
      return ['bg-feu text-encre border-0', survol ? 'hover:bg-feu-survol' : ''];
    case 'clair':
      return ['bg-creme text-encre border-0', survol ? 'hover:bg-papier' : ''];
    case 'fantome':
      return props.onDark
        ? ['bg-transparent text-creme border-filet border-creme', survol ? 'hover:bg-creme hover:text-encre' : '']
        : ['bg-transparent text-encre border-filet border-encre', survol ? 'hover:bg-encre hover:text-creme' : ''];
    case 'danger':
      return ['bg-feu-texte text-papier border-0', survol ? 'hover:bg-feu-fonce' : ''];
    case 'lien':
      return [
        '!rounded-none !px-0 !min-w-0 bg-transparent border-0 underline underline-offset-4 decoration-2 !font-bold hover:!translate-y-0',
        props.onDark ? 'text-creme' : 'text-encre',
        survol ? (props.onDark ? 'hover:text-papier' : 'hover:text-feu-texte') : '',
      ];
    default: // encre
      return ['bg-encre text-creme border-0', survol ? 'hover:bg-encre-survol' : ''];
  }
});

const tailleIcone = computed(() => (props.size === 'sm' ? 18 : 20));

function auClic(evenement) {
  if (inactif.value) {
    evenement.preventDefault();
    evenement.stopImmediatePropagation();
    return;
  }
  emit('click', evenement);
}
</script>
