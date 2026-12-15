<template>
  <div class="min-h-screen bg-creme text-gray-900">
    <!-- En-tête de marque + onglets -->
    <div class="sticky top-0 bg-white/95 backdrop-blur border-b border-gray-200 z-30">
      <div class="flex items-center gap-2.5 px-4 pt-3 pb-2.5">
        <img src="/logo-campbru.png" alt="Camp Bruchési" class="h-8 w-auto shrink-0" />
        <div>
          <h1 class="font-extrabold text-base leading-none text-gray-900">Administration</h1>
          <p class="text-[11px] text-gray-500 leading-none mt-1">Bruchési Photos</p>
        </div>
      </div>
      <div class="flex gap-1.5 px-3 pb-2 overflow-x-auto">
        <router-link
          v-for="tab in tabs"
          :key="tab.to"
          :to="tab.to"
          class="px-3 py-1.5 text-sm whitespace-nowrap rounded-full transition"
          :class="isActive(tab) ? 'bg-brand-500 text-white font-semibold' : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'"
        >
          {{ tab.label }}
        </router-link>
      </div>
    </div>

    <router-view class="block p-4 max-w-3xl mx-auto" />
  </div>
</template>

<script setup>
import { useRoute } from 'vue-router';

const route = useRoute();

const tabs = [
  { to: '/admin', label: '📊 Dashboard', exact: true },
  { to: '/admin/semaines', label: '📅 Semaines' },
  { to: '/admin/campeurs', label: '🏕️ Campeurs' },
  { to: '/admin/photos', label: '🖼️ Photos' },
  { to: '/admin/parents', label: '👪 Parents' },
  { to: '/admin/equipe', label: '👥 Équipe' },
];

function isActive(tab) {
  return tab.exact ? route.path === tab.to : route.path.startsWith(tab.to);
}
</script>
