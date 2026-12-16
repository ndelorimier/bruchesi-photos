<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-pastille font-extrabold whitespace-nowrap align-middle"
    :class="[TONS[tone], size === 'md' ? 'min-h-[32px] px-3 text-sm' : 'min-h-[24px] px-3 py-[3px] text-etiquette']"
  >
    <BaseIcon v-if="icon" :name="icon" :size="size === 'md' ? 16 : 14" stroke-width="2.4" />
    <slot>{{ label }}</slot>
  </span>
</template>

<script setup>
import { useSlots } from 'vue';
import BaseIcon from './BaseIcon.vue';

const props = defineProps({
  /**
   * ok        : fait, en service, reconnu (vert).
   * attention : à vérifier, à compléter (orangé, texte encre).
   * neutre    : terminé, inactif (gris, texte encre).
   * info      : à venir, information (ciel, texte encre).
   * accent    : nouveauté, compteur (feu, texte encre).
   */
  tone: { type: String, default: 'neutre', validator: (v) => ['ok', 'attention', 'neutre', 'info', 'accent'].includes(v) },
  /** Libellé. Obligatoire (ou l'emplacement par défaut) : l'état n'est jamais porté par la couleur seule. */
  label: { type: String, default: '' },
  /** Nom d'icône facultatif, en renfort du libellé. */
  icon: { type: String, default: '' },
  /** sm : 13 px (sur une photo, dans un tableau) ; md : 14 px, 32 px de haut. */
  size: { type: String, default: 'sm', validator: (v) => ['sm', 'md'].includes(v) },
});

// Pastilles plates : un aplat, pas de contour, pas d'ombre.
const TONS = {
  ok: 'bg-dispo-ok-fond text-dispo-ok-texte',
  attention: 'bg-dispo-presque-fond text-encre',
  neutre: 'bg-dispo-complet-fond text-encre',
  info: 'bg-ciel text-encre',
  accent: 'bg-feu text-encre',
};

if (import.meta.env.DEV && !props.label && !useSlots().default) {
  console.warn('[StatusBadge] un libellé est obligatoire : la couleur seule ne suffit pas.');
}
</script>
