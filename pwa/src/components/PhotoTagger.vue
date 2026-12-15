<template>
  <div class="space-y-2">
    <!-- Image + calque de visages -->
    <div class="relative block w-full bg-gray-100 rounded-lg overflow-hidden select-none">
      <AuthImg :src="`/api/photos/file/${photo.id}/medium`" class="block w-full" />
      <button
        v-for="b in boxes" :key="b.id" type="button" @click="cibler(b)"
        class="absolute border-2 rounded-md"
        :class="[ b.campeurId ? 'border-green-500' : 'border-amber-500', target === b ? 'ring-2 ring-brand-500 ring-offset-1' : '' ]"
        :style="boxStyle(b)"
      >
        <span class="absolute top-0.5 left-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap leading-tight"
          :class="b.campeurId ? 'bg-green-600 text-white' : 'bg-amber-500 text-amber-950'">
          <template v-if="b.campeurId">{{ b.prenom }}</template><template v-else>?</template>
        </span>
      </button>
    </div>

    <p class="text-xs text-gray-500 text-center">
      <template v-if="boxes.length">{{ boxes.length }} visage(s) détecté(s) · touchez un visage pour l'identifier</template>
      <template v-else>Aucun visage détecté — utilisez « ＋ Ajouter ».</template>
    </p>

    <!-- Panneau d'identification -->
    <div v-if="target" class="bg-gray-50 border border-gray-200 rounded-lg p-2 space-y-2">
      <p class="text-xs text-gray-700 flex items-center justify-between">
        <span>{{ target === 'extra' ? 'Ajouter une personne (visage non détecté)' : 'Qui est ce visage ?' }}</span>
        <button @click="annuler" class="text-gray-400 hover:text-gray-700">✕</button>
      </p>
      <input v-model="q" placeholder="🔍 Nom du campeur…"
        class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500" />
      <div v-if="q && matches.length" class="bg-white border border-gray-200 rounded-lg divide-y divide-gray-200 max-h-44 overflow-y-auto">
        <button v-for="c in matches" :key="c.id" @click="assigner(c)" class="w-full text-left px-3 py-2 text-sm hover:bg-gray-100">
          {{ c.prenom }} {{ c.nom }} <span class="text-gray-400 text-xs">· {{ c.semaine?.nom }}</span>
        </button>
      </div>
      <p v-else-if="q" class="text-xs text-gray-400">Aucun campeur trouvé pour cette semaine.</p>
    </div>

    <!-- Enfants identifiés -->
    <div class="flex flex-wrap gap-1 items-center">
      <span v-for="c in identifies" :key="c.id" class="bg-green-100 text-green-800 text-xs px-2 py-1 rounded-full flex items-center gap-1">
        {{ c.prenom }} {{ c.nom }}
        <button @click="retirer(c.id)" class="text-green-600 hover:text-green-900">×</button>
      </span>
      <button @click="ciblerExtra" class="text-xs border border-gray-300 text-gray-600 px-2 py-1 rounded-full hover:bg-gray-100">＋ Ajouter</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import AuthImg from './AuthImg.vue';

const props = defineProps({
  photo: { type: Object, required: true },     // { id, semaineId, visages:[{id,xMin..,campeurId,campeur,similarity}], tags:[{campeurId,campeur}] }
  campeurs: { type: Array, default: () => [] },
});
const emit = defineEmits(['change']);

const boxes = ref([]);
const extra = ref([]);
const target = ref(null);
const q = ref('');

// Reconstitue l'état d'édition à partir des visages détectés + des tags confirmés actuels.
function seed() {
  const tags = props.photo.tags || [];
  const tagIds = new Set(tags.map(t => t.campeurId));
  boxes.value = (props.photo.visages || []).map(v => {
    const confirme = v.campeurId && tagIds.has(v.campeurId);
    return {
      id: v.id, xMin: v.xMin, yMin: v.yMin, xMax: v.xMax, yMax: v.yMax,
      campeurId: confirme ? v.campeurId : null,
      prenom: confirme ? (v.campeur?.prenom || '') : '',
      nom: confirme ? (v.campeur?.nom || '') : '',
    };
  });
  const dansBoites = new Set(boxes.value.filter(b => b.campeurId).map(b => b.campeurId));
  extra.value = tags.filter(t => !dansBoites.has(t.campeurId))
    .map(t => ({ id: t.campeurId, prenom: t.campeur?.prenom || '', nom: t.campeur?.nom || '' }));
  target.value = null; q.value = '';
  emitChange();
}
onMounted(seed);
watch(() => props.photo, seed);

const identifies = computed(() => {
  const m = new Map();
  for (const b of boxes.value) if (b.campeurId) m.set(b.campeurId, { id: b.campeurId, prenom: b.prenom, nom: b.nom });
  for (const e of extra.value) m.set(e.id, e);
  return [...m.values()];
});
const matches = computed(() => {
  const query = q.value.trim().toLowerCase();
  if (!query) return [];
  const sem = props.photo.semaineId;
  const deja = new Set(identifies.value.map(c => c.id));
  return props.campeurs
    .filter(c => !deja.has(c.id) && (!sem || c.semaineId === sem) && `${c.prenom} ${c.nom}`.toLowerCase().includes(query))
    .slice(0, 8);
});

function boxStyle(b) {
  return { left: (b.xMin * 100) + '%', top: (b.yMin * 100) + '%', width: ((b.xMax - b.xMin) * 100) + '%', height: ((b.yMax - b.yMin) * 100) + '%' };
}
function cibler(b) { target.value = b; q.value = ''; }
function ciblerExtra() { target.value = 'extra'; q.value = ''; }
function annuler() { target.value = null; q.value = ''; }
function assigner(c) {
  if (target.value === 'extra') {
    if (!extra.value.some(x => x.id === c.id)) extra.value.push({ id: c.id, prenom: c.prenom, nom: c.nom });
  } else if (target.value) {
    target.value.campeurId = c.id; target.value.prenom = c.prenom; target.value.nom = c.nom;
  }
  target.value = null; q.value = ''; emitChange();
}
function retirer(id) {
  for (const b of boxes.value) if (b.campeurId === id) { b.campeurId = null; b.prenom = ''; b.nom = ''; }
  extra.value = extra.value.filter(e => e.id !== id);
  emitChange();
}
function emitChange() { emit('change', identifies.value.map(c => c.id)); }
</script>
