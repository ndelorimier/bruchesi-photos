<template>
  <div class="min-h-screen bg-creme text-encre">
    <ParentHeader />
    <main class="mx-auto max-w-2xl">
      <PageHeader eyebrow="Bruchési Photos" title="Alertes" size="lg">
        Les nouvelles photos de votre enfant, de la plus récente à la plus ancienne.
      </PageHeader>

      <!-- Chargement -->
      <div v-if="loading" aria-busy="true" class="flex flex-col gap-4 px-6 pt-2">
        <p class="sr-only" role="status">Chargement des alertes</p>
        <div v-for="i in 4" :key="i" class="flex items-center gap-4">
          <Skeleton shape="photo" width="64" class="shrink-0" />
          <Skeleton :lines="2" />
        </div>
      </div>

      <!-- Erreur -->
      <div v-else-if="error" class="px-6">
        <ErrorState
          title="Impossible de charger les alertes"
          message="Vérifiez votre connexion internet, puis réessayez."
          @retry="retry"
        />
      </div>

      <!-- Vide -->
      <EmptyState
        v-else-if="!notifs.length" icon="cloche" title="Aucune alerte pour l'instant"
        description="Chaque nouvelle photo approuvée par l'équipe du camp sera annoncée ici. Vous pouvez aussi recevoir une notification sur cet appareil."
      >
        <template #action><BaseButton variant="fantome" to="/profil">Régler les notifications</BaseButton></template>
      </EmptyState>

      <template v-else>
        <section v-for="jour in jours" :key="jour.cle" class="px-6 pb-6" :aria-label="jour.titre">
          <h2 class="titre-section m-0">{{ jour.titre }}</h2>
          <ul class="m-0 list-none p-0">
            <li v-for="n in jour.elements" :key="n.id" class="flex items-center gap-4 border-b border-encre/30 py-3">
              <VignettePhoto v-if="n.photo?.thumbnailPath && n.photoId" :photo-id="n.photoId" class="w-16 shrink-0" />
              <span v-else class="flex h-16 w-16 shrink-0 items-center justify-center rounded-vignette bg-sable">
                <BaseIcon name="photos" />
              </span>
              <div class="min-w-0">
                <p class="m-0 text-base font-bold leading-snug">Nouvelle photo</p>
                <p class="m-0 text-[15px] text-encre-60">
                  <time :datetime="n.sentAt">{{ heureEnLettres(n.sentAt) }}</time>
                </p>
              </div>
            </li>
          </ul>
        </section>
        <div class="px-6 pb-7"><BaseButton block to="/" icon="photos">Voir les photos</BaseButton></div>
      </template>
    </main>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import axios from 'axios';
import BaseButton from '../components/base/BaseButton.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import EmptyState from '../components/base/EmptyState.vue';
import ErrorState from '../components/base/ErrorState.vue';
import PageHeader from '../components/base/PageHeader.vue';
import Skeleton from '../components/base/Skeleton.vue';
import ParentHeader from '../components/ParentHeader.vue';
import VignettePhoto from '../components/parents/VignettePhoto.vue';
import { grouperParJour, heureEnLettres } from '../components/parents/texte';
import { useAsync } from '../composables/useAsync';

const { data: notifs, loading, error, retry } = useAsync(
  () => axios.get('/api/parents/notifications').then((r) => r.data),
  { initialData: [] },
);
const jours = computed(() => grouperParJour(notifs.value, (n) => n.sentAt));
</script>
