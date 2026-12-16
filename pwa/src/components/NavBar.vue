<template>
  <nav
    v-if="user"
    ref="barre"
    :aria-label="equipe ? 'Navigation de l\'équipe' : 'Navigation principale'"
    class="sur-encre fixed inset-x-0 bottom-0 z-nav bg-encre"
    style="padding: 8px 8px max(12px, env(safe-area-inset-bottom))"
  >
    <ul class="m-0 mx-auto grid max-w-lg list-none p-0" :style="{ gridTemplateColumns: `repeat(${items.length + (equipe ? 1 : 0)}, minmax(0, 1fr))` }">
      <li v-for="item in items" :key="item.to">
        <router-link
          :to="item.to"
          :aria-current="isActive(item.to) ? 'page' : undefined"
          class="relative flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-champ text-etiquette no-underline transition-colors duration-200"
          :class="isActive(item.to) ? 'font-extrabold text-creme' : 'font-bold text-encre-brume hover:text-creme'"
        >
          <!-- L'entrée active ne tient pas à la couleur seule : trait au-dessus, icône et libellé plus gras. -->
          <span v-if="isActive(item.to)" aria-hidden="true" class="absolute top-0 h-[3px] w-8 rounded-pastille bg-feu" />
          <BaseIcon
            :name="item.icon"
            :stroke-width="isActive(item.to) ? 2.4 : 2"
            :class="isActive(item.to) ? 'text-feu' : ''"
          />
          {{ item.label }}
        </router-link>
      </li>

      <li v-if="equipe">
        <button
          type="button"
          aria-haspopup="dialog"
          :aria-expanded="plusOuvert ? 'true' : 'false'"
          class="relative flex min-h-[56px] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-champ border-0 bg-transparent text-etiquette transition-colors duration-200"
          :class="plusActif ? 'font-extrabold text-creme' : 'font-bold text-encre-brume hover:text-creme'"
          @click="plusOuvert = true"
        >
          <span v-if="plusActif" aria-hidden="true" class="absolute top-0 h-[3px] w-8 rounded-pastille bg-feu" />
          <BaseIcon name="menu" :stroke-width="plusActif ? 2.4 : 2" :class="plusActif ? 'text-feu' : ''" />
          Plus
          <span v-if="plusActif" class="sr-only">(contient la page affichée)</span>
        </button>
      </li>
    </ul>

    <BaseModal v-if="equipe" v-model:open="plusOuvert" position="bas" size="md" title="Plus">
      <ul class="m-0 flex list-none flex-col gap-2 p-0">
        <li v-for="item in plus" :key="item.to">
          <router-link
            :to="item.to"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            class="flex min-h-champ items-center gap-3 rounded-champ border-filet px-4 text-base no-underline"
            :class="isActive(item.to) ? 'border-encre bg-encre font-extrabold text-creme' : 'border-encre bg-transparent font-bold text-encre hover:bg-sable'"
            @click="plusOuvert = false"
          >
            <BaseIcon :name="item.icon" :size="22" />
            <span class="flex-1">{{ item.label }}</span>
            <BaseIcon :name="isActive(item.to) ? 'coche' : 'chevron-droite'" :size="20" stroke-width="2.4" />
          </router-link>
        </li>
        <li>
          <button
            type="button"
            class="flex min-h-champ w-full cursor-pointer items-center gap-3 rounded-champ border-filet border-encre bg-transparent px-4 text-left text-base font-bold text-encre hover:bg-sable"
            @click="demanderDeconnexion"
          >
            <BaseIcon name="deconnexion" :size="22" />
            <span class="flex-1">Se déconnecter</span>
          </button>
        </li>
      </ul>
    </BaseModal>
  </nav>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useConfirm } from '../composables/useConfirm';
import { useToast } from '../composables/useToast';
import BaseIcon from './base/BaseIcon.vue';
import BaseModal from './base/BaseModal.vue';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const confirm = useConfirm();
const toast = useToast();

// Mêmes conditions d'affichage qu'avant la refonte : aucune barre sur une route
// publique ni hors session. (Dans l'application native, les routes des parents
// sont déjà bloquées par le routeur.)
const user = computed(() => (route.meta.public ? null : auth.user));
const equipe = computed(() => !!user.value && user.value.type !== 'parent');

// Quatre entrées au plus. Les routes sont celles d'avant la refonte.
const items = computed(() => {
  const u = auth.user;
  if (!u) return [];
  if (u.type === 'parent') {
    // La déconnexion des parents est dans la vue Profil.
    return [
      { to: '/', icon: 'photos', label: 'Photos' },
      { to: '/alertes', icon: 'cloche', label: 'Alertes' },
      { to: '/profil', icon: 'profil', label: 'Profil' },
    ];
  }
  return [
    { to: '/approbation', icon: 'valider', label: 'Approuver' },
    { to: '/upload', icon: 'envoyer', label: 'Envoyer' },
    { to: '/selfie-station', icon: 'visages', label: 'Visages' },
  ];
});

// Contenu du panneau « Plus » (équipe).
const plus = computed(() => {
  const liens = [{ to: '/guide', icon: 'guide', label: 'Guide' }];
  if (auth.user?.role === 'ADMIN') liens.push({ to: '/admin', icon: 'reglages', label: 'Administration' });
  return liens;
});

const plusOuvert = ref(false);
const plusActif = computed(() => plus.value.some((l) => isActive(l.to)));

function isActive(to) {
  if (to === '/') return route.path === '/';
  return route.path.startsWith(to);
}

watch(() => route.fullPath, () => { plusOuvert.value = false; });

async function demanderDeconnexion() {
  // Photos d'enfants pas encore envoyées : elles ne restent pas sur l'appareil.
  const { compterGardees, effacerDeLAppareil } = await import('./equipe/fileEnvoi');
  const n = await compterGardees();
  const oui = await confirm({
    title: 'Te déconnecter ?',
    message: 'Il faudra te reconnecter pour approuver ou envoyer des photos.',
    destructive: n > 0,
    consequences: n ? [n > 1
      ? `${n} photos pas encore envoyées seront effacées de cet appareil.`
      : 'Une photo pas encore envoyée sera effacée de cet appareil.'] : [],
    confirmLabel: 'Me déconnecter',
    cancelLabel: 'Rester',
  });
  if (!oui) return;
  plusOuvert.value = false;
  const efface = await effacerDeLAppareil();
  if (!efface) toast.error('Les photos non envoyées n\'ont pas pu être effacées de cet appareil.');
  auth.logout();
  router.push('/login');
}

// La hauteur réelle de la barre (zone sûre comprise) est publiée dans `--nav-haut` :
// App.vue et ToastHost s'en servent pour ne rien glisser dessous.
const barre = ref(null);
let observateur = null;

function publierHauteur() {
  const h = barre.value ? barre.value.offsetHeight : 0;
  document.documentElement.style.setProperty('--nav-haut', `${h}px`);
}

watch(
  barre,
  (el) => {
    observateur?.disconnect();
    observateur = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observateur = new ResizeObserver(publierHauteur);
      observateur.observe(el);
    }
    publierHauteur();
  },
  { flush: 'post' },
);

onBeforeUnmount(() => {
  observateur?.disconnect();
  document.documentElement.style.removeProperty('--nav-haut');
});
</script>
