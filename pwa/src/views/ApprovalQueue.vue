<template>
  <div class="min-h-screen bg-creme text-gray-900">
    <div class="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-20 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h1 class="font-bold text-lg text-gray-900">File d'approbation</h1>
        <p class="text-gray-500 text-xs truncate">{{ photos.length }} en attente · touchez un visage pour identifier</p>
      </div>
      <button v-if="photos.length" @click="approuverTout" :disabled="bulkBusy || !nbPrets"
        class="shrink-0 bg-green-600 hover:bg-green-700 text-white disabled:opacity-40 rounded-lg px-3 py-2 text-sm font-semibold">
        {{ bulkBusy ? 'Approbation…' : `✓ Tout approuver (${nbPrets})` }}
      </button>
    </div>

    <div class="max-w-3xl mx-auto p-3 space-y-4 pb-24">
      <div v-for="photo in photos" :key="photo.id" class="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm">
        <!-- Image + calque de boîtes -->
        <div class="relative block w-full bg-gray-100 select-none">
          <AuthImg :src="`/api/photos/file/${photo.id}/medium`" class="block w-full" />
          <button
            v-for="b in photo._boxes" :key="b.id" type="button"
            @click="cibler(photo, b)"
            class="absolute border-2 rounded-md"
            :class="[
              b.campeurId ? 'border-green-500' : 'border-amber-500',
              photo._target === b ? 'ring-2 ring-brand-500 ring-offset-1' : ''
            ]"
            :style="boxStyle(b)"
          >
            <span
              class="absolute top-0.5 left-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap leading-tight"
              :class="b.campeurId ? 'bg-green-600 text-white' : 'bg-amber-500 text-amber-950'"
            >
              <template v-if="b.campeurId">{{ b.prenom }}<span v-if="b.similarity" class="opacity-80"> · {{ Math.round(b.similarity * 100) }}%</span></template>
              <template v-else>?</template>
            </span>
          </button>
        </div>

        <div class="p-3 space-y-2">
          <div class="text-xs flex items-center justify-between gap-2">
            <span :class="photo.semaine ? 'text-gray-500' : 'text-amber-600'">📅 {{ photo.semaine ? photo.semaine.nom : 'Aucune semaine' }}</span>
            <span class="text-gray-400">{{ photo._boxes.length }} visage(s) · {{ nbReconnus(photo) }} reconnu(s)</span>
          </div>

          <!-- Panneau d'identification -->
          <div v-if="photo._target" class="bg-gray-50 border border-gray-200 rounded-lg p-2 space-y-2">
            <p class="text-xs text-gray-700 flex items-center justify-between">
              <span>{{ photo._target === 'extra' ? 'Ajouter une personne (visage non détecté)' : 'Qui est ce visage ?' }}</span>
              <button @click="annulerCible(photo)" class="text-gray-400 hover:text-gray-800">✕</button>
            </p>
            <input v-model="photo._q" placeholder="🔍 Nom du campeur…"
              class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500" />
            <div v-if="photo._q && matches(photo).length" class="bg-white border border-gray-200 rounded-lg divide-y divide-gray-200 max-h-40 overflow-y-auto">
              <button v-for="c in matches(photo)" :key="c.id" @click="assigner(photo, c)"
                class="w-full text-left px-3 py-2 text-sm hover:bg-gray-100">
                {{ c.prenom }} {{ c.nom }} <span class="text-gray-400 text-xs">· {{ c.semaine?.nom }}</span>
              </button>
            </div>
            <p v-else-if="photo._q" class="text-xs text-gray-400">Aucun campeur trouvé pour cette semaine.</p>
          </div>

          <!-- Identifications courantes -->
          <div class="flex flex-wrap gap-1 items-center">
            <span v-for="c in identifies(photo)" :key="c.id"
              class="bg-green-100 text-green-800 text-xs px-2 py-1 rounded-full flex items-center gap-1">
              {{ c.prenom }} {{ c.nom }}
              <button @click="retirer(photo, c)" class="text-green-600 hover:text-green-900">×</button>
            </span>
            <button @click="ciblerExtra(photo)"
              class="text-xs border border-gray-300 text-gray-600 px-2 py-1 rounded-full hover:bg-gray-100">＋ Ajouter</button>
          </div>

          <p v-if="aIdentifier(photo)" class="text-amber-600 text-xs">
            ⚠ {{ aIdentifier(photo) }} visage(s) encore à identifier (boîtes ambre).
          </p>
          <p v-else-if="!identifies(photo).length" class="text-amber-600 text-xs">
            ⚠ Aucun enfant identifié — la photo ne sera vue par aucun parent.
          </p>

          <div class="flex gap-2 pt-1">
            <button @click="approve(photo)" :disabled="photo._busy"
              class="flex-1 bg-green-600 hover:bg-green-700 text-white disabled:opacity-40 rounded-lg py-2 text-sm font-semibold">✓ Approuver</button>
            <button @click="reject(photo)" :disabled="photo._busy"
              class="flex-1 bg-red-600 hover:bg-red-700 text-white disabled:opacity-40 rounded-lg py-2 text-sm font-semibold">✗ Rejeter</button>
          </div>
        </div>
      </div>

      <p v-if="!photos.length" class="text-center text-gray-500 py-12">Aucune photo en attente 🎉</p>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import axios from 'axios';
import AuthImg from '../components/AuthImg.vue';

const photos = ref([]);
const campeurs = ref([]);
const bulkBusy = ref(false);
const nbPrets = computed(() => photos.value.filter(p => identifies(p).length > 0).length);

onMounted(async () => {
  const [pend, camps] = await Promise.all([
    axios.get('/api/photos/pending'),
    axios.get('/api/campeurs'),
  ]);
  campeurs.value = camps.data;
  photos.value = pend.data.map(p => ({
    ...p,
    _boxes: (p.visages || []).map(v => ({
      id: v.id,
      xMin: v.xMin, yMin: v.yMin, xMax: v.xMax, yMax: v.yMax,
      campeurId: v.campeurId || null,
      prenom: v.campeur?.prenom || '',
      nom: v.campeur?.nom || '',
      similarity: v.similarity || null,
    })),
    _extra: [],
    _target: null,
    _q: '',
    _busy: false,
  }));
});

function boxStyle(b) {
  return {
    left: (b.xMin * 100) + '%',
    top: (b.yMin * 100) + '%',
    width: ((b.xMax - b.xMin) * 100) + '%',
    height: ((b.yMax - b.yMin) * 100) + '%',
  };
}
function nbReconnus(photo) { return photo._boxes.filter(b => b.campeurId).length; }
function aIdentifier(photo) { return photo._boxes.filter(b => !b.campeurId).length; }

function cibler(photo, box) { photo._target = box; photo._q = ''; }
function ciblerExtra(photo) { photo._target = 'extra'; photo._q = ''; }
function annulerCible(photo) { photo._target = null; photo._q = ''; }

function matches(photo) {
  const q = photo._q.trim().toLowerCase();
  if (!q) return [];
  const deja = new Set(identifies(photo).map(c => c.id));
  return campeurs.value
    .filter(c => !deja.has(c.id)
      && (!photo.semaineId || c.semaineId === photo.semaineId)
      && `${c.prenom} ${c.nom}`.toLowerCase().includes(q))
    .slice(0, 8);
}

function assigner(photo, c) {
  if (photo._target === 'extra') {
    if (!photo._extra.some(x => x.id === c.id)) photo._extra.push({ id: c.id, prenom: c.prenom, nom: c.nom });
  } else if (photo._target) {
    photo._target.campeurId = c.id;
    photo._target.prenom = c.prenom;
    photo._target.nom = c.nom;
    photo._target.similarity = null;
  }
  photo._target = null;
  photo._q = '';
}

function identifies(photo) {
  const map = new Map();
  for (const b of photo._boxes) if (b.campeurId) map.set(b.campeurId, { id: b.campeurId, prenom: b.prenom, nom: b.nom });
  for (const e of photo._extra) map.set(e.id, e);
  return [...map.values()];
}

function retirer(photo, c) {
  for (const b of photo._boxes) {
    if (b.campeurId === c.id) { b.campeurId = null; b.prenom = ''; b.nom = ''; b.similarity = null; }
  }
  photo._extra = photo._extra.filter(e => e.id !== c.id);
}

async function approve(photo) {
  photo._busy = true;
  try {
    const tags = identifies(photo).map(c => ({ campeurId: c.id, confidence: 1 }));
    // Confirmations au niveau boîte (visage → enfant) : permet à CompreFace d'apprendre
    // des corrections/identifications faites à la main.
    const visages = photo._boxes.filter(b => b.campeurId).map(b => ({ id: b.id, campeurId: b.campeurId }));
    await axios.post(`/api/photos/${photo.id}/approve`, { tags, visages });
    photos.value = photos.value.filter(p => p.id !== photo.id);
  } catch {
    photo._busy = false;
    alert("Erreur lors de l'approbation.");
  }
}

async function approuverTout() {
  const prets = photos.value.filter(p => identifies(p).length > 0);
  if (!prets.length) return;
  if (!confirm(`Approuver ${prets.length} photo(s) avec les enfants déjà identifiés ?\n\nLes photos sans identification resteront en attente.`)) return;
  bulkBusy.value = true;
  try {
    const items = prets.map(p => ({ id: p.id, campeurIds: identifies(p).map(c => c.id) }));
    await axios.post('/api/photos/approve-bulk', { items });
    const ids = new Set(prets.map(p => p.id));
    photos.value = photos.value.filter(p => !ids.has(p.id));
  } catch {
    alert("Erreur lors de l'approbation en masse.");
  } finally {
    bulkBusy.value = false;
  }
}

async function reject(photo) {
  photo._busy = true;
  try {
    await axios.post(`/api/photos/${photo.id}/reject`);
    photos.value = photos.value.filter(p => p.id !== photo.id);
  } catch {
    photo._busy = false;
    alert('Erreur lors du rejet.');
  }
}
</script>
