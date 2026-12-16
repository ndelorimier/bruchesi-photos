<template>
  <div class="min-h-screen bg-creme text-gray-900 p-4 space-y-4">
    <div class="bg-brand-100 rounded-xl p-4">
      <h1 class="font-bold text-lg">📸 Selfie Station</h1>
      <p class="text-gray-600 text-sm">Semaine en cours</p>
    </div>

    <input
      v-model="query"
      @input="search"
      type="text"
      placeholder="Chercher un campeur..."
      class="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-gray-900 placeholder-gray-400"
    />

    <div v-if="campeur" class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-3">
      <div>
        <p class="font-bold text-lg">{{ campeur.prenom }} {{ campeur.nom }}</p>
        <p class="text-sm text-gray-600">{{ campeur.semaine?.nom }}</p>
        <div class="flex gap-2 mt-2">
          <span :class="hasParentPhoto ? 'text-green-600' : 'text-amber-600'" class="text-xs">
            {{ hasParentPhoto ? '✓' : '○' }} Photo parent
          </span>
          <span :class="hasSelfie ? 'text-green-600' : 'text-amber-600'" class="text-xs">
            {{ hasSelfie ? '✓' : '○' }} Selfie station
          </span>
        </div>
      </div>
      <CameraCapture @captured="enrollSelfie" />

      <div class="flex items-center gap-2 text-xs text-gray-500">
        <span class="flex-1 border-t border-gray-300"></span>ou<span class="flex-1 border-t border-gray-300"></span>
      </div>
      <label class="block w-full border border-dashed border-gray-300 rounded-lg p-3 text-center cursor-pointer hover:border-gray-400">
        <input type="file" accept="image/*" class="hidden" @change="uploadSelfie" />
        <span class="text-gray-600 text-sm">📁 Importer une photo</span>
      </label>

      <p v-if="success" class="text-green-600 text-sm text-center">✓ Enrôlé avec succès !</p>
      <p v-if="sansConsentement" class="text-amber-700 text-sm text-center">Photo enregistrée, mais la reconnaissance faciale reste désactivée : le parent n'a pas donné son consentement.</p>
      <p v-if="error" class="text-red-600 text-sm text-center">{{ error }}</p>

      <button @click="suivant" class="w-full rounded-lg py-2.5 text-sm font-semibold"
        :class="success ? 'bg-brand-500 hover:bg-brand-600 text-white' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'">
        {{ success ? '➡️ Campeur suivant' : '← Autre campeur' }}
      </button>
    </div>

    <div v-if="results.length && !campeur" class="space-y-2">
      <div
        v-for="c in results"
        :key="c.id"
        @click="selectCampeur(c)"
        class="bg-white border border-gray-200 shadow-sm rounded-lg p-3 cursor-pointer hover:bg-gray-100"
      >
        <p class="font-medium">{{ c.prenom }} {{ c.nom }}</p>
        <p class="text-xs text-gray-600">{{ c.semaine?.nom }}</p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import axios from 'axios';
import CameraCapture from '../components/CameraCapture.vue';

const query = ref('');
const results = ref([]);
const campeur = ref(null);
const success = ref(false);
const sansConsentement = ref(false);
const error = ref('');

const hasParentPhoto = computed(() => campeur.value?.faceProfiles?.some(p => p.type === 'PARENT_SUBMIT'));
const hasSelfie = computed(() => campeur.value?.faceProfiles?.some(p => p.type === 'SELFIE_STATION'));

async function search() {
  if (query.value.length < 2) { results.value = []; return; }
  const res = await axios.get(`/api/campeurs?q=${query.value}`);
  results.value = res.data;
}

function selectCampeur(c) { campeur.value = c; results.value = []; success.value = false; error.value = ''; }

// Enchaîner : revenir à la recherche pour enrôler le campeur suivant (sans recharger).
function suivant() {
  campeur.value = null;
  query.value = '';
  results.value = [];
  success.value = false;
  error.value = '';
}

function uploadSelfie(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) enrollSelfie(f);
}

async function enrollSelfie(blob) {
  error.value = '';
  success.value = false;
  sansConsentement.value = false;
  const form = new FormData();
  form.append('file', blob, 'selfie.jpg');
  form.append('type', 'SELFIE_STATION');
  try {
    const res = await axios.post(`/api/campeurs/${campeur.value.id}/enroll-profile`, form);
    if (res.data?.enrole === false) sansConsentement.value = true;
    else success.value = true;
    if (!campeur.value.faceProfiles) campeur.value.faceProfiles = [];
    campeur.value.faceProfiles.push({ type: 'SELFIE_STATION' });
  } catch {
    error.value = 'Erreur lors de l\'enrôlement.';
  }
}
</script>
