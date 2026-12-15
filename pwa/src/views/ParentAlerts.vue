<template>
  <div class="min-h-screen bg-creme text-gray-900 pb-20">
    <ParentHeader title="Alertes" subtitle="Nouvelles photos de votre enfant" />
    <div class="max-w-2xl mx-auto p-3 space-y-2">
      <!-- Chargement -->
      <template v-if="chargement">
        <div v-for="i in 4" :key="i" class="bg-white border border-gray-200 rounded-xl p-3 flex gap-3 items-center shadow-sm">
          <div class="w-12 h-12 rounded-lg bg-gray-200 animate-pulse shrink-0"></div>
          <div class="space-y-2 flex-1">
            <div class="h-3 bg-gray-200 animate-pulse rounded w-1/3"></div>
            <div class="h-2.5 bg-gray-100 animate-pulse rounded w-1/2"></div>
          </div>
        </div>
      </template>

      <!-- Erreur -->
      <div v-else-if="erreur" class="flex flex-col items-center justify-center text-center px-8 py-24">
        <div class="text-5xl mb-4">📡</div>
        <p class="font-semibold text-gray-800">Impossible de charger les alertes</p>
        <p class="text-sm text-gray-500 mt-1.5">Vérifiez votre connexion internet, puis réessayez.</p>
        <button @click="charger"
          class="mt-4 bg-brand-500 hover:bg-brand-600 text-white rounded-lg px-5 py-2.5 text-sm font-semibold">
          ↻ Réessayer
        </button>
      </div>

      <template v-else>
        <div v-for="n in notifs" :key="n.id" class="bg-white border border-gray-200 rounded-xl p-3 flex gap-3 items-center shadow-sm">
          <AuthImg v-if="n.photo?.thumbnailPath" :src="`/api/photos/file/${n.photoId}/thumb`" class="w-12 h-12 rounded-lg object-cover bg-gray-100 shrink-0" />
          <div>
            <p class="text-sm font-medium text-gray-900">📸 Nouvelle photo</p>
            <p class="text-xs text-gray-500">{{ new Date(n.sentAt).toLocaleString('fr-CA') }}</p>
          </div>
        </div>
        <div v-if="!notifs.length" class="flex flex-col items-center justify-center text-center px-8 py-24">
          <div class="text-5xl mb-4">🔔</div>
          <p class="font-semibold text-gray-800">Aucune alerte</p>
          <p class="text-sm text-gray-500 mt-1.5">Vous serez prévenu ici à chaque nouvelle photo approuvée.</p>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import axios from 'axios';
import AuthImg from '../components/AuthImg.vue';
import ParentHeader from '../components/ParentHeader.vue';

const notifs = ref([]);
const chargement = ref(true);
const erreur = ref(false);

async function charger() {
  chargement.value = true;
  erreur.value = false;
  try {
    notifs.value = (await axios.get('/api/parents/notifications')).data;
  } catch {
    erreur.value = true;
  } finally {
    chargement.value = false;
  }
}

onMounted(charger);
</script>
