<template>
  <div class="min-h-screen bg-creme text-encre lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
    <aside class="colonne sur-encre sticky top-0 z-30 bg-encre text-creme lg:self-start lg:overflow-y-auto">
      <div class="flex items-center justify-between gap-3 px-4 py-2 lg:flex-col lg:items-start lg:px-5 lg:pb-4 lg:pt-5">
        <div class="flex min-w-0 items-center gap-3 lg:flex-col lg:items-start">
          <img src="/logo-horizontal-blanc.png" alt="Camp Bruchési" class="h-12 w-auto shrink-0 lg:h-[76px]" />
          <p class="m-0 truncate text-[15px] font-bold lg:hidden">{{ actuelle?.label || 'Administration' }}</p>
          <p class="surtitre m-0 hidden lg:block">Bruchési Photos</p>
        </div>
        <button
          ref="bouton"
          type="button"
          class="flex min-h-cible cursor-pointer items-center gap-2 rounded-pastille border-filet border-creme bg-transparent px-4 text-sm font-extrabold text-creme lg:hidden"
          :aria-expanded="ouvert ? 'true' : 'false'"
          aria-controls="menu-administration"
          @click="ouvert = !ouvert"
        >
          <BaseIcon :name="ouvert ? 'fermer' : 'menu'" :size="18" stroke-width="2.4" />
          Menu
          <span v-if="signalements > 0 && !ouvert" class="rounded-pastille bg-feu px-2 text-etiquette text-encre">
            {{ signalements }}<span class="sr-only"> {{ libelleSignalements }}</span>
          </span>
        </button>
      </div>

      <nav
        id="menu-administration"
        aria-label="Administration"
        class="menu flex-col gap-1 overflow-y-auto px-4 pb-4 lg:flex lg:overflow-visible"
        :class="ouvert ? 'flex' : 'hidden'"
        @keydown.esc="fermerAuClavier"
      >
        <router-link
          v-for="e in entrees"
          :key="e.to"
          :to="e.to"
          :aria-current="estActive(e) ? 'page' : undefined"
          class="flex min-h-cible shrink-0 items-center gap-3 rounded-champ px-3 text-base no-underline"
          :class="estActive(e) ? 'sur-clair bg-creme font-extrabold text-encre' : 'font-bold text-encre-brume hover:text-creme'"
          @click="ouvert = false"
        >
          <BaseIcon :name="e.icon" :size="20" :stroke-width="estActive(e) ? 2.4 : 2" />
          <span class="flex-1">{{ e.label }}</span>
          <span v-if="e.to === '/admin/signalements' && signalements > 0" class="rounded-pastille bg-feu px-2.5 py-px text-etiquette font-extrabold text-encre">
            {{ signalements }}<span class="sr-only"> {{ libelleSignalements }}</span>
          </span>
        </router-link>

        <router-link
          to="/approbation"
          class="mt-3 flex min-h-cible shrink-0 items-center gap-3 border-t border-creme/25 px-3 pt-3 text-base font-bold text-encre-brume no-underline hover:text-creme"
        >
          <BaseIcon name="fleche-gauche" :size="20" />
          Retour à l'application
        </router-link>
      </nav>
    </aside>

    <main class="min-w-0 px-5 pb-10 pt-7 sm:px-8 lg:px-12 lg:pt-9">
      <router-view />
    </main>
  </div>
</template>

<script setup>
import { computed, provide, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import axios from 'axios';
import BaseIcon from '../../components/base/BaseIcon.vue';

const route = useRoute();
const ouvert = ref(false);
const bouton = ref(null);

const entrees = [
  { to: '/admin', label: 'Tableau de bord', icon: 'tableau-de-bord', exact: true },
  { to: '/admin/semaines', label: 'Semaines', icon: 'calendrier' },
  { to: '/admin/campeurs', label: 'Campeurs', icon: 'visages' },
  { to: '/admin/photos', label: 'Photos', icon: 'photos' },
  { to: '/admin/signalements', label: 'Signalements', icon: 'alerte' },
  { to: '/admin/parents', label: 'Parents', icon: 'profil' },
  { to: '/admin/equipe', label: 'Équipe', icon: 'equipe' },
];

function estActive(e) {
  return e.exact ? route.path.replace(/\/$/, '') === e.to : route.path.startsWith(e.to);
}
const actuelle = computed(() => entrees.find(estActive));

function fermerAuClavier() {
  if (!ouvert.value) return;
  ouvert.value = false;
  bouton.value?.focus();
}

// Compte des signalements ouverts : une requête légère, sans passer par le tableau
// de bord complet. En cas d'échec, la pastille garde sa dernière valeur.
const signalements = ref(0);
const libelleSignalements = computed(() => (signalements.value > 1 ? 'signalements ouverts' : 'signalement ouvert'));
async function compterSignalements() {
  try {
    const { data } = await axios.get('/api/admin/signalements', { params: { statut: 'OUVERT', page: 1, limite: 1 } });
    signalements.value = data.total;
  } catch { /* pastille facultative */ }
}
provide('compterSignalements', compterSignalements);

watch(() => route.path, () => { ouvert.value = false; compterSignalements(); }, { immediate: true });
</script>

<style scoped>
.colonne { padding-top: env(safe-area-inset-top); }
.menu { max-height: calc(100dvh - var(--nav-haut, 0px) - 72px); }
@media (min-width: 1024px) {
  .colonne { height: calc(100dvh - var(--nav-haut, 0px)); }
  .menu { max-height: none; }
}
</style>
