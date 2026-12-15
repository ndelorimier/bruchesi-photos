<template>
  <BaseCard as="section" padding="lg">
    <div class="mb-4 flex items-center gap-3">
      <span
        aria-hidden="true"
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-pastille text-base font-extrabold"
        :class="faite ? 'bg-feu text-encre' : 'bg-encre text-creme'"
      >
        <BaseIcon v-if="faite" name="coche" :size="20" stroke-width="2.6" />
        <template v-else>{{ numero }}</template>
      </span>
      <h2 class="m-0 text-xl font-extrabold leading-tight tracking-titre">
        <span class="sr-only">Étape {{ numero }}{{ faite ? ', terminée' : '' }} : </span>{{ titre }}
      </h2>
    </div>
    <slot />
  </BaseCard>
</template>

<script setup>
import BaseCard from '../base/BaseCard.vue';
import BaseIcon from '../base/BaseIcon.vue';

defineProps({
  numero: { type: Number, required: true },
  titre: { type: String, required: true },
  faite: { type: Boolean, default: false },
});
</script>
