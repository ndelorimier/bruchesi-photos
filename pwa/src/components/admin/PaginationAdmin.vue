<template>
  <nav v-if="pages > 1" :aria-label="label" class="flex flex-wrap items-center justify-between gap-3">
    <p class="m-0 text-[15px] text-encre-60" role="status">Page {{ page }} sur {{ pages }}</p>
    <div class="flex gap-2">
      <BaseButton variant="fantome" size="sm" icon="chevron-gauche" :disabled="page <= 1 || loading" @click="emit('change', page - 1)">
        Précédente
      </BaseButton>
      <BaseButton variant="fantome" size="sm" icon-end="chevron-droite" :disabled="page >= pages || loading" @click="emit('change', page + 1)">
        Suivante
      </BaseButton>
    </div>
  </nav>
</template>

<script setup>
import BaseButton from '../base/BaseButton.vue';

defineProps({
  page: { type: Number, required: true },
  pages: { type: Number, required: true },
  loading: { type: Boolean, default: false },
  label: { type: String, default: 'Pages' },
});
const emit = defineEmits(['change']);
</script>
