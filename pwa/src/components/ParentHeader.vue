<template>
  <div class="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3 sticky top-0 z-20">
    <img src="/logo-campbru.png" alt="Camp Bruchési" class="h-8 w-auto shrink-0" />
    <div class="min-w-0 flex-1">
      <h1 class="font-bold text-base leading-none truncate text-gray-900">{{ title }}</h1>
      <p v-if="subtitle" class="text-[11px] text-gray-500 leading-none mt-1 truncate">{{ subtitle }}</p>
    </div>
    <slot name="action" />
  </div>
</template>

<script setup>
defineProps({ title: { type: String, required: true }, subtitle: { type: String, default: '' } });
</script>
