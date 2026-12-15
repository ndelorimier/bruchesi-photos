<template>
  <nav v-if="user" class="fixed bottom-0 inset-x-0 border-t z-40 bg-white border-gray-200"
    style="padding-bottom: env(safe-area-inset-bottom)">
    <div class="flex justify-around items-center h-16 max-w-lg mx-auto">
      <router-link
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        class="flex flex-col items-center gap-0.5 px-2 py-1 transition"
        :class="isActive(item.to) ? 'text-brand-600' : 'text-gray-400'"
      >
        <span class="text-xl leading-none">{{ item.icon }}</span>
        <span class="text-[10px]">{{ item.label }}</span>
      </router-link>

      <button
        @click="logout"
        class="flex flex-col items-center gap-0.5 px-2 py-1 transition text-gray-400 hover:text-red-500"
      >
        <span class="text-xl leading-none">🚪</span>
        <span class="text-[10px]">Quitter</span>
      </button>
    </div>
  </nav>
</template>

<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const user = computed(() => (route.meta.public ? null : auth.user));
const parent = computed(() => auth.user?.type === 'parent');

const items = computed(() => {
  const u = auth.user;
  if (!u) return [];
  if (u.type === 'parent') {
    return [
      { to: '/', icon: '🖼️', label: 'Galerie' },
      { to: '/alertes', icon: '🔔', label: 'Alertes' },
      { to: '/profil', icon: '👤', label: 'Profil' },
    ];
  }
  const tabs = [
    { to: '/approbation', icon: '✅', label: 'Approbation' },
    { to: '/upload', icon: '📤', label: 'Upload' },
    { to: '/selfie-station', icon: '🤳', label: 'Selfie' },
  ];
  if (u.role === 'ADMIN') tabs.push({ to: '/admin', icon: '⚙️', label: 'Admin' });
  tabs.push({ to: '/guide', icon: '📖', label: 'Guide' });
  return tabs;
});

function isActive(to) {
  if (to === '/') return route.path === '/';
  return route.path.startsWith(to);
}

function logout() {
  auth.logout();
  router.push('/login');
}
</script>
