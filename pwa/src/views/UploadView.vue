<template>
  <div class="min-h-screen bg-creme text-gray-900 p-4 space-y-4 pb-24">
    <h1 class="font-bold text-lg">📤 Upload photos</h1>

    <!-- Semaine de camp -->
    <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-2">
      <label class="text-sm font-medium">Semaine de camp</label>
      <select v-model="semaineId" class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm">
        <option value="">— Choisir la semaine —</option>
        <option v-for="s in semaines" :key="s.id" :value="s.id">{{ s.nom }}</option>
      </select>
      <p class="text-xs text-gray-500">Les photos seront rattachées à cette semaine (la reconnaissance ne cherchera que parmi ses campeurs).</p>
    </div>

    <!-- Prise de photo native (app équipe uniquement) -->
    <div v-if="native && semaineId" class="grid grid-cols-2 gap-2">
      <button @click="prendrePhoto" :disabled="capturing"
        class="bg-brand-500 hover:bg-brand-600 text-white rounded-xl py-3.5 font-semibold text-sm disabled:opacity-40">
        📸 Prendre des photos
      </button>
      <button @click="choisirGalerie" :disabled="capturing"
        class="bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 rounded-xl py-3.5 font-semibold text-sm disabled:opacity-40">
        🖼️ Galerie
      </button>
    </div>

    <label class="block w-full border-2 border-dashed border-gray-300 rounded-xl p-8 text-center cursor-pointer hover:border-brand-500 transition"
      :class="{ 'opacity-40 pointer-events-none': !semaineId }">
      <input type="file" accept="image/*" multiple class="hidden" @change="onFiles" />
      <div class="text-gray-600 space-y-2">
        <div class="text-3xl">📁</div>
        <p>{{ semaineId ? 'Glisser-déposer ou cliquer pour ajouter' : 'Choisis d\'abord une semaine' }}</p>
        <p class="text-xs">Les photos sont compressées automatiquement avant l'envoi.</p>
      </div>
    </label>

    <!-- File d'envoi -->
    <div v-if="queue.length" class="space-y-2">
      <div class="flex items-center justify-between text-sm">
        <span class="text-gray-600">{{ faits }}/{{ queue.length }} envoyée(s)<span v-if="enEchec"> · {{ enEchec }} en échec</span></span>
        <button v-if="!uploading" @click="vider" class="text-xs text-gray-400 hover:text-gray-600">Vider</button>
      </div>
      <div class="max-h-64 overflow-y-auto space-y-1.5">
        <div v-for="(item, i) in queue" :key="i" class="bg-white border border-gray-200 shadow-sm rounded-lg p-2.5 flex items-center gap-3">
          <div class="flex-1 truncate text-sm">{{ item.name }}</div>
          <div class="text-xs shrink-0" :class="couleurStatut(item.status)">{{ libStatut(item.status) }}</div>
        </div>
      </div>
    </div>

    <button v-if="pretAEnvoyer && !uploading" @click="upload"
      class="w-full bg-brand-500 hover:bg-brand-600 text-white rounded-xl py-3 font-semibold">
      Envoyer {{ aEnvoyer }} photo(s)
    </button>
    <button v-if="uploading" disabled
      class="w-full bg-brand-500/70 text-white rounded-xl py-3 font-semibold">
      Envoi… {{ faits }}/{{ queue.length }}
    </button>
    <button v-if="enEchec && !uploading" @click="reessayer"
      class="w-full bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 rounded-xl py-2.5 text-sm font-medium">
      ↻ Réessayer les {{ enEchec }} échec(s)
    </button>

    <p v-if="msg" class="text-green-600 text-sm text-center">{{ msg }}</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import axios from 'axios';
import { isNative } from '../platform';

const semaines = ref([]);
const semaineId = ref('');
const queue = ref([]); // { file, name, status: 'pending'|'compressing'|'uploading'|'done'|'error' }
const uploading = ref(false);
const capturing = ref(false);
const msg = ref('');
const native = isNative();

const faits = computed(() => queue.value.filter(i => i.status === 'done').length);
const enEchec = computed(() => queue.value.filter(i => i.status === 'error').length);
const aEnvoyer = computed(() => queue.value.filter(i => i.status !== 'done').length);
const pretAEnvoyer = computed(() => semaineId.value && aEnvoyer.value > 0);

onMounted(async () => {
  semaines.value = (await axios.get('/api/semaines')).data;
});

function onFiles(e) {
  for (const f of Array.from(e.target.files)) {
    queue.value.push({ file: f, name: f.name, status: 'pending' });
  }
  e.target.value = '';
  msg.value = '';
}
function vider() { queue.value = []; msg.value = ''; }

// Compression client : redimensionne (max 1920px) + JPEG q0.82. Corrige l'orientation EXIF.
// Si le navigateur ne sait pas décoder le format (ex. HEIC sur Chrome) → on garde l'original.
async function compresser(file) {
  if (!file.type || !file.type.startsWith('image/')) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const MAX = 1920;
    const ratio = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * ratio);
    const h = Math.round(bitmap.height * ratio);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return file; // pas d'amélioration → original
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

async function televerser(item) {
  try {
    item.status = 'compressing';
    const f = await compresser(item.file);
    item.status = 'uploading';
    const form = new FormData();
    form.append('semaineId', semaineId.value);
    form.append('photos', f, f.name);
    await axios.post('/api/photos/upload', form, { timeout: 120000 });
    item.status = 'done';
  } catch {
    item.status = 'error';
  }
}

async function upload() {
  if (!semaineId.value) return;
  uploading.value = true;
  msg.value = '';
  // Une photo à la fois : un échec ne perd pas les autres.
  for (const item of queue.value) {
    if (item.status === 'done') continue;
    await televerser(item);
  }
  uploading.value = false;
  msg.value = enEchec.value
    ? `✓ ${faits.value} envoyée(s), ${enEchec.value} en échec — réessayez.`
    : `✓ ${faits.value} photo(s) envoyée(s) — en attente d'approbation.`;
}

function reessayer() {
  for (const item of queue.value) if (item.status === 'error') item.status = 'pending';
  upload();
}

async function prendrePhoto() {
  capturing.value = true;
  try {
    const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
    const photo = await Camera.getPhoto({ quality: 90, resultType: CameraResultType.Uri, source: CameraSource.Camera, saveToGallery: true });
    const blob = await (await fetch(photo.webPath)).blob();
    const f = new File([blob], `photo-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
    queue.value.push({ file: f, name: f.name, status: 'pending' });
    msg.value = '';
  } catch { /* annulé */ } finally { capturing.value = false; }
}

async function choisirGalerie() {
  capturing.value = true;
  try {
    const { Camera } = await import('@capacitor/camera');
    const res = await Camera.pickImages({ quality: 90 });
    for (const p of (res.photos || [])) {
      const blob = await (await fetch(p.webPath)).blob();
      const f = new File([blob], `photo-${Date.now()}-${queue.value.length}.jpg`, { type: blob.type || 'image/jpeg' });
      queue.value.push({ file: f, name: f.name, status: 'pending' });
    }
    msg.value = '';
  } catch { /* annulé */ } finally { capturing.value = false; }
}

function libStatut(s) {
  return s === 'done' ? '✓ envoyée' : s === 'error' ? '✗ échec' : s === 'uploading' ? 'envoi…' : s === 'compressing' ? 'compression…' : 'en attente';
}
function couleurStatut(s) {
  return s === 'done' ? 'text-green-600' : s === 'error' ? 'text-red-600' : 'text-gray-500';
}
</script>
