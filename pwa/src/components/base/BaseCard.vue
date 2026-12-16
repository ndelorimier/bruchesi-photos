<template>
  <component
    :is="as"
    class="rounded-bloc overflow-hidden"
    :class="[TONS[tone], tone === 'encre' ? 'sur-encre' : '']"
  >
    <!-- Photo ou visuel à fond perdu, sans marge intérieure. -->
    <div v-if="$slots.media" class="relative">
      <slot name="media" />
    </div>
    <div v-if="$slots.default" :class="MARGES[padding]">
      <slot />
    </div>
    <div
      v-if="$slots.footer"
      class="border-t"
      :class="[MARGES[padding], tone === 'encre' ? 'border-creme/25' : 'border-encre/30']"
    >
      <slot name="footer" />
    </div>
  </component>
</template>

<script setup>
defineProps({
  /** Balise rendue : div, article, section, li… */
  as: { type: String, default: 'div' },
  /**
   * papier   : carte de contenu, fond papier et filet encre de 2 px (défaut).
   * ciel, feu-doux, sable : panneau d'information en aplat, sans filet.
   * encre    : panneau sombre, texte crème.
   */
  tone: { type: String, default: 'papier', validator: (v) => ['papier', 'ciel', 'feu-doux', 'sable', 'encre'].includes(v) },
  /** Marge intérieure du contenu et du pied : none, sm (14 px), md (16 px), lg (20 px). */
  padding: { type: String, default: 'md', validator: (v) => ['none', 'sm', 'md', 'lg'].includes(v) },
});

// Aucune ombre portée : la carte se détache par son filet ou par son aplat.
const TONS = {
  papier: 'bg-papier text-encre border-filet border-encre',
  ciel: 'bg-ciel text-encre',
  'feu-doux': 'bg-feu-doux text-encre',
  sable: 'bg-sable text-encre',
  encre: 'bg-encre text-creme',
};

const MARGES = { none: '', sm: 'p-3.5', md: 'p-4', lg: 'p-5' };
</script>
