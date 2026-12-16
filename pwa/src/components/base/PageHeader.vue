<template>
  <header
    class="px-6 pb-5 pt-[22px]"
    :class="variant === 'encre' ? 'sur-encre bg-encre text-creme' : 'text-encre'"
  >
    <p v-if="eyebrow || $slots.eyebrow" class="surtitre m-0 mb-2">
      <slot name="eyebrow">{{ eyebrow }}</slot>
    </p>

    <!-- Seul titre de la page en Anton capitales. -->
    <h1 class="titre-affiche m-0 break-words" :class="TAILLES[size]">
      <slot name="title">{{ title }}</slot>
    </h1>

    <div
      v-if="$slots.default || $slots.action"
      class="mt-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-3"
    >
      <div
        v-if="$slots.default"
        class="min-w-0 flex-1 basis-48 text-[15px] leading-snug"
        :class="variant === 'encre' ? 'text-encre-brume' : 'text-encre-60'"
      >
        <slot />
      </div>
      <div v-if="$slots.action" class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <slot name="action" />
      </div>
    </div>
  </header>
</template>

<script setup>
defineProps({
  /** Surtitre : petite ligne en capitales espacées (« Équipe · Semaine 3 »). */
  eyebrow: { type: String, default: '' },
  /** Titre de la page. Écrit en casse normale : les capitales sont posées par le style. */
  title: { type: String, default: '' },
  /**
   * clair : sur le fond crème de la page (surtitre feu-texte).
   * encre : bandeau sombre (texte crème, surtitre feu) — écrans de l'équipe.
   */
  variant: { type: String, default: 'clair', validator: (v) => ['clair', 'encre'].includes(v) },
  /** sm : 34 px (titre long) ; md : 42 px ; lg : 52 px (parents) ; xl : 44 à 76 px (administration, ordinateur). */
  size: { type: String, default: 'md', validator: (v) => ['sm', 'md', 'lg', 'xl'].includes(v) },
});

const TAILLES = {
  sm: 'text-[34px] !leading-[1.1]',
  md: 'text-[42px]',
  lg: 'text-[52px]',
  xl: 'text-[clamp(44px,6vw,76px)]',
};
</script>
