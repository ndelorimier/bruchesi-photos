<template>
  <div class="space-y-4 pb-28">
    <div>
      <h2 class="font-bold text-lg">🖼️ Gestion des photos</h2>
      <p class="text-sm text-gray-500">Corriger une erreur : réassigner des photos à une autre semaine ou les supprimer.</p>
    </div>

    <!-- Filtres -->
    <div class="flex flex-wrap gap-2">
      <select v-model="fSemaine" @change="load" class="bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:border-brand-500">
        <option value="">Toutes les semaines</option>
        <option v-for="s in semaines" :key="s.id" :value="String(s.id)">{{ s.nom }}</option>
        <option value="none">Sans semaine</option>
      </select>
      <select v-model="fStatut" @change="load" class="bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:border-brand-500">
        <option value="">Tous les statuts</option>
        <option value="PENDING">En attente</option>
        <option value="APPROVED">Approuvées</option>
        <option value="REJECTED">Rejetées</option>
      </select>
      <button @click="load" class="bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg px-3 py-2 text-sm">↻ Rafraîchir</button>
    </div>

    <div class="flex items-center justify-between text-sm">
      <span class="text-gray-500">{{ total }} photo(s)<span v-if="tronque"> · 500 premières affichées</span></span>
      <button v-if="photos.length" @click="toggleAll" class="text-brand-600 hover:text-brand-700">
        {{ allSelected ? 'Tout désélectionner' : 'Tout sélectionner' }}
      </button>
    </div>

    <p v-if="loading" class="text-center text-gray-500 py-10">Chargement…</p>
    <p v-else-if="!photos.length" class="text-center text-gray-500 py-10">Aucune photo pour ce filtre.</p>

    <!-- Grille -->
    <div v-else class="grid grid-cols-3 sm:grid-cols-4 gap-2">
      <div
        v-for="p in photos" :key="p.id"
        @click="toggle(p.id)"
        class="relative rounded-lg overflow-hidden cursor-pointer border-2 transition"
        :class="sel.has(p.id) ? 'border-brand-500' : 'border-transparent'"
      >
        <AuthImg :src="`/api/photos/file/${p.id}/thumb`" class="w-full aspect-square object-cover bg-gray-200" />

        <!-- Coche -->
        <div class="absolute top-1 left-1 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold"
          :class="sel.has(p.id) ? 'bg-brand-500 text-white' : 'bg-black/50 text-white/70 border border-white/40'">
          {{ sel.has(p.id) ? '✓' : '' }}
        </div>

        <!-- Statut -->
        <span class="absolute top-1 right-1 text-[9px] px-1.5 py-0.5 rounded-full" :class="statutClass(p.statut)">
          {{ statutLabel(p.statut) }}
        </span>

        <!-- Modifier les enfants -->
        <button @click.stop="openEdit(p)" title="Modifier les enfants"
          class="absolute bottom-1 right-1 z-10 w-6 h-6 rounded-full bg-white/90 hover:bg-white text-gray-700 text-[11px] flex items-center justify-center shadow">
          ✏️
        </button>

        <!-- Légende -->
        <div class="absolute bottom-0 inset-x-0 bg-black/60 px-1.5 py-1">
          <p class="text-[10px] truncate" :class="p.semaine ? 'text-gray-100' : 'text-amber-300'">
            📅 {{ p.semaine ? p.semaine.nom : 'Sans semaine' }}
          </p>
          <p v-if="p.tags.length" class="text-[10px] text-gray-300 truncate">
            👤 {{ p.tags.map(t => t.campeur.prenom).join(', ') }}
          </p>
        </div>
      </div>
    </div>

    <!-- Barre d'action (sélection) -->
    <div v-if="sel.size" class="fixed bottom-16 inset-x-0 bg-white/95 backdrop-blur border-t border-gray-200 p-3 z-30">
      <div class="max-w-lg mx-auto space-y-2">
        <p class="text-sm font-semibold text-center">{{ sel.size }} photo(s) sélectionnée(s)</p>
        <div class="flex flex-wrap gap-2 items-center">
          <select v-model="cible" class="flex-1 min-w-[140px] bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:border-brand-500">
            <option value="">— Réassigner à… —</option>
            <option v-for="s in semaines" :key="s.id" :value="String(s.id)">{{ s.nom }}</option>
          </select>
          <button @click="reassign" :disabled="!cible || busy"
            class="bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg px-4 py-2 text-sm font-semibold">
            ↪ Réassigner
          </button>
          <button @click="remove" :disabled="busy"
            class="bg-red-600 hover:bg-red-700 text-white disabled:opacity-40 rounded-lg px-4 py-2 text-sm font-semibold">
            🗑 Supprimer
          </button>
          <button @click="clear" class="text-gray-500 hover:text-gray-700 text-sm px-2">Annuler</button>
        </div>
        <p v-if="msg" class="text-brand-600 text-xs text-center">{{ msg }}</p>
      </div>
    </div>

    <!-- Modale : modifier les enfants identifiés (calque de visages cliquables) -->
    <div v-if="editing" class="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" @click.self="closeEdit">
      <div class="bg-white w-full sm:max-w-2xl sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto p-4 space-y-3">
        <div class="flex items-center justify-between sticky -top-4 bg-white pt-1 pb-2 -mt-1">
          <h3 class="font-bold">Modifier les enfants</h3>
          <button @click="closeEdit" class="text-gray-400 hover:text-gray-700 text-2xl leading-none">✕</button>
        </div>
        <p class="text-xs text-gray-500">📅 {{ editing.semaine ? editing.semaine.nom : 'Sans semaine' }}</p>

        <p v-if="editLoading" class="text-center text-gray-500 py-10">Chargement…</p>
        <PhotoTagger v-else :photo="editing" :campeurs="campeurs" @change="(ids) => (editIds = ids)" />

        <div class="flex gap-2 pt-1">
          <button @click="saveEdit" :disabled="editBusy || editLoading"
            class="flex-1 bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-2.5 text-sm font-semibold">
            {{ editBusy ? 'Enregistrement…' : 'Enregistrer' }}
          </button>
          <button @click="closeEdit" class="px-4 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg py-2.5 text-sm">Annuler</button>
        </div>
        <p class="text-[11px] text-gray-400 text-center">La correction ne renvoie pas de notification aux parents.</p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import axios from 'axios';
import AuthImg from '../../components/AuthImg.vue';
import PhotoTagger from '../../components/PhotoTagger.vue';

const semaines = ref([]);
const photos = ref([]);
const total = ref(0);
const tronque = ref(false);
const loading = ref(false);
const busy = ref(false);
const msg = ref('');

const fSemaine = ref('');
const fStatut = ref('');
const sel = ref(new Set());
const cible = ref('');

const campeurs = ref([]);
const editing = ref(null);     // photo (détail) en cours d'édition
const editIds = ref([]);       // ids des enfants identifiés (émis par PhotoTagger)
const editBusy = ref(false);
const editLoading = ref(false);

const allSelected = computed(() => photos.value.length > 0 && sel.value.size === photos.value.length);

onMounted(async () => {
  const [sem, camps] = await Promise.all([
    axios.get('/api/admin/semaines'),
    axios.get('/api/campeurs'),
  ]);
  semaines.value = sem.data;
  campeurs.value = camps.data;
  await load();
});

async function openEdit(p) {
  editing.value = { id: p.id, semaine: p.semaine }; // ouvre la modale + en-tête pendant le chargement
  editIds.value = (p.tags || []).map(t => t.campeurId);
  editLoading.value = true;
  try {
    const { data } = await axios.get(`/api/admin/photos/${p.id}`); // détail : visages + tags
    editing.value = data;
  } catch {
    /* on garde le placeholder ; PhotoTagger s'affichera sans visages */
  } finally {
    editLoading.value = false;
  }
}
function closeEdit() { editing.value = null; editIds.value = []; editLoading.value = false; }

async function saveEdit() {
  editBusy.value = true;
  try {
    const tags = editIds.value.map(id => ({ campeurId: id }));
    const { data } = await axios.put(`/api/photos/${editing.value.id}/tags`, { tags });
    const idx = photos.value.findIndex(p => p.id === editing.value.id);
    if (idx !== -1) photos.value[idx].tags = data.tags;
    closeEdit();
  } catch {
    alert("Erreur lors de l'enregistrement.");
  } finally {
    editBusy.value = false;
  }
}

async function load() {
  loading.value = true;
  msg.value = '';
  sel.value = new Set();
  try {
    const params = {};
    if (fSemaine.value) params.semaineId = fSemaine.value;
    if (fStatut.value) params.statut = fStatut.value;
    const { data } = await axios.get('/api/admin/photos', { params });
    photos.value = data.photos;
    total.value = data.total;
    tronque.value = data.tronque;
  } catch {
    msg.value = 'Erreur de chargement.';
  } finally {
    loading.value = false;
  }
}

function toggle(id) {
  const s = new Set(sel.value);
  s.has(id) ? s.delete(id) : s.add(id);
  sel.value = s;
}
function toggleAll() {
  sel.value = allSelected.value ? new Set() : new Set(photos.value.map(p => p.id));
}
function clear() { sel.value = new Set(); cible.value = ''; }

async function reassign() {
  if (!cible.value || !sel.value.size) return;
  const nom = semaines.value.find(s => String(s.id) === cible.value)?.nom;
  if (!confirm(`Réassigner ${sel.value.size} photo(s) à « ${nom} » ?\n\nLes photos en attente seront ré-analysées par la reconnaissance faciale de cette semaine.`)) return;
  busy.value = true;
  try {
    const { data } = await axios.post('/api/admin/photos/reassign', { ids: [...sel.value], semaineId: Number(cible.value) });
    msg.value = `✓ ${data.reassignees} réassignée(s)${data.retraitees ? `, ${data.retraitees} ré-analysée(s)` : ''}.`;
    cible.value = '';
    await load();
  } catch {
    msg.value = 'Erreur lors de la réassignation.';
  } finally {
    busy.value = false;
  }
}

async function remove() {
  if (!sel.value.size) return;
  if (!confirm(`Supprimer définitivement ${sel.value.size} photo(s) ?\n\nCette action est irréversible. Les photos déjà approuvées disparaîtront aussi des galeries des parents.`)) return;
  busy.value = true;
  try {
    const { data } = await axios.post('/api/admin/photos/delete', { ids: [...sel.value] });
    msg.value = `✓ ${data.supprimees} photo(s) supprimée(s).`;
    await load();
  } catch {
    msg.value = 'Erreur lors de la suppression.';
  } finally {
    busy.value = false;
  }
}

function statutLabel(s) { return s === 'PENDING' ? 'attente' : s === 'APPROVED' ? 'approuvée' : 'rejetée'; }
function statutClass(s) {
  if (s === 'APPROVED') return 'bg-green-100 text-green-700';
  if (s === 'REJECTED') return 'bg-red-100 text-red-700';
  return 'bg-amber-100 text-amber-800';
}
</script>
