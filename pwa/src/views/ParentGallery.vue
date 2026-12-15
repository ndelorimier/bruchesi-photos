<template>
  <div class="min-h-screen bg-creme text-gray-900 pb-20">
    <ParentHeader title="Bruchési Photos" :subtitle="semaineLabel">
      <template #action>
        <button v-if="photos.length" @click="downloadZip" :disabled="zipBusy"
          class="text-brand-600 hover:text-brand-700 disabled:opacity-40 text-sm font-medium transition flex items-center gap-1 shrink-0">
          {{ zipBusy ? '…' : '⬇ ZIP' }}
        </button>
      </template>
    </ParentHeader>

    <!-- Chargement : squelette de grille -->
    <div v-if="chargement" class="max-w-5xl mx-auto p-2 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-1.5">
      <div v-for="i in 12" :key="i" class="aspect-square bg-gray-200 animate-pulse rounded-lg"></div>
    </div>

    <!-- Erreur de chargement -->
    <div v-else-if="erreur" class="flex flex-col items-center justify-center text-center px-8 py-24 max-w-md mx-auto">
      <div class="text-5xl mb-4">📡</div>
      <p class="font-semibold text-gray-800">Impossible de charger les photos</p>
      <p class="text-sm text-gray-500 mt-1.5">Vérifiez votre connexion internet, puis réessayez.</p>
      <button @click="charger"
        class="mt-4 bg-brand-500 hover:bg-brand-600 text-white rounded-lg px-5 py-2.5 text-sm font-semibold">
        ↻ Réessayer
      </button>
    </div>

    <!-- Grille photos -->
    <div v-else-if="photos.length" class="max-w-5xl mx-auto p-2 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-1.5">
      <PhotoCard v-for="(p, i) in photos" :key="p.id" :photo="p" @click="ouvrir(i)" />
    </div>

    <!-- État vide -->
    <div v-else class="flex flex-col items-center justify-center text-center px-8 py-24 max-w-md mx-auto">
      <div class="text-5xl mb-4">📷</div>
      <p class="font-semibold text-gray-800">Aucune photo pour le moment</p>
      <p class="text-sm text-gray-500 mt-1.5 leading-relaxed">
        Les photos de votre enfant apparaîtront ici dès qu'elles auront été approuvées par l'équipe du camp.
        Vous recevrez une notification 🔔
      </p>
    </div>

    <!-- Visionneuse plein écran -->
    <PhotoLightbox v-if="lightboxIndex !== null" :photos="photos" :start-index="lightboxIndex"
      @close="lightboxIndex = null" />
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue';
import axios from 'axios';
import PhotoCard from '../components/PhotoCard.vue';
import PhotoLightbox from '../components/PhotoLightbox.vue';
import ParentHeader from '../components/ParentHeader.vue';

const photos = ref([]);
const me = ref([]);
const chargement = ref(true);
const erreur = ref(false);
const zipBusy = ref(false);
const lightboxIndex = ref(null);

const semaineLabel = computed(() => {
  const semaines = [...new Set(me.value.map(p => p.campeur?.semaine?.nom))].filter(Boolean);
  return semaines.join(', ') || '';
});

async function charger() {
  chargement.value = true;
  erreur.value = false;
  try {
    const [photosRes, meRes] = await Promise.all([
      axios.get('/api/parents/photos'),
      axios.get('/api/parents/me'),
    ]);
    photos.value = photosRes.data;
    me.value = meRes.data;
  } catch {
    erreur.value = true;
  } finally {
    chargement.value = false;
  }
}

onMounted(charger);

function ouvrir(i) { lightboxIndex.value = i; }

async function downloadZip() {
  zipBusy.value = true;
  try {
    const res = await axios.get('/api/parents/photos/download', { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bruchesi-photos.zip';
    a.click();
    // Révocation différée : Safari lit l'URL blob APRÈS le click ; la révoquer
    // tout de suite fait avorter le téléchargement.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    alert('Erreur lors du téléchargement.');
  } finally {
    zipBusy.value = false;
  }
}
</script>
