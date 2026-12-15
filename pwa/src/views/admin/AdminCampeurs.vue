<template>
  <div class="space-y-4 max-w-3xl mx-auto">
    <!-- Import xlsx CampBrain -->
    <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-3">
      <h2 class="font-semibold text-sm">📥 Importer une semaine (fichier CampBrain .xlsx)</h2>
      <p class="text-xs text-gray-500">
        Choisis la semaine, puis dépose l'export CampBrain « Camper Applications ». Un aperçu s'affiche
        <b>avant</b> tout envoi. Les parents déjà connus ne sont pas réinvités (ils voient tous leurs enfants).
      </p>

      <select v-model="impSemaine" class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:border-brand-500">
        <option value="">— Semaine de cet import —</option>
        <option v-for="s in semaines" :key="s.id" :value="s.id">{{ s.nom }}</option>
      </select>

      <label class="block w-full border border-dashed border-gray-300 rounded-lg p-4 text-center cursor-pointer hover:border-gray-400"
        :class="{ 'opacity-40 pointer-events-none': !impSemaine }">
        <input type="file" accept=".xlsx" class="hidden" @change="preview" />
        <span class="text-gray-500 text-sm">{{ impSemaine ? (busy ? 'Lecture…' : 'Choisir le fichier .xlsx') : 'Sélectionne d\'abord une semaine' }}</span>
      </label>

      <!-- Aperçu -->
      <div v-if="apercu" class="text-xs space-y-2 bg-white border border-gray-200 rounded-lg p-3">
        <p class="text-gray-700 font-medium">Aperçu pour « {{ apercu.semaine }} » ({{ apercu.total }} ligne(s)) :</p>
        <ul class="space-y-0.5 text-gray-500">
          <li>🆕 <b class="text-green-600">{{ apercu.campeursCrees }}</b> enfant(s) à créer<template v-if="apercu.campeursExistants"> · {{ apercu.campeursExistants }} déjà présent(s)</template></li>
          <li>👪 <b class="text-brand-600">{{ apercu.parentsLies }}</b> lien(s) parent à créer<template v-if="apercu.nouveauxParents"> · {{ apercu.nouveauxParents }} nouveau(x) courriel(s)</template></li>
          <li class="text-gray-500">ℹ️ Aucun courriel ne sera envoyé — les invitations s'envoient depuis l'onglet <b>Parents</b>.</li>
          <li v-if="apercu.sansParent">⚠️ {{ apercu.sansParent }} enfant(s) sans courriel parent</li>
        </ul>
        <div v-if="apercu.ignorees.length" class="text-red-600">
          {{ apercu.ignorees.length }} ligne(s) ignorée(s) :
          <span v-for="(ig, i) in apercu.ignorees.slice(0, 5)" :key="i">L{{ ig.ligne }} ({{ ig.raison }}){{ i < Math.min(apercu.ignorees.length, 5) - 1 ? ', ' : '' }}</span>
        </div>
        <button @click="commit" :disabled="busy"
          class="w-full bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-2 text-sm font-semibold mt-1">
          {{ busy ? 'Import en cours…' : '✓ Confirmer l\'import (aucun courriel envoyé)' }}
        </button>
      </div>

      <p v-if="impMsg" :class="impMsg.ok ? 'text-green-600' : 'text-red-600'" class="text-sm">{{ impMsg.text }}</p>
    </div>

    <!-- Ajout manuel -->
    <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-3">
      <h2 class="font-semibold text-sm">➕ Ajouter un enfant manuellement</h2>
      <div class="flex gap-2">
        <input v-model="man.prenom" placeholder="Prénom" class="flex-1 min-w-0 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500" />
        <input v-model="man.nom" placeholder="Nom" class="flex-1 min-w-0 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500" />
      </div>
      <select v-model="man.semaineId" class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:border-brand-500">
        <option value="">— Semaine —</option>
        <option v-for="s in semaines" :key="s.id" :value="s.id">{{ s.nom }}</option>
      </select>
      <div class="flex gap-2">
        <input v-model="man.parentPrenom" placeholder="Prénom du parent (optionnel)" class="flex-1 min-w-0 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500" />
        <input v-model="man.parentEmail" type="email" placeholder="Courriel du parent" class="flex-1 min-w-0 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500" />
      </div>
      <button @click="addManuel" :disabled="manBusy || !man.prenom || !man.nom || !man.semaineId"
        class="w-full bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-2 text-sm font-semibold">
        {{ manBusy ? 'Ajout…' : 'Ajouter l\'enfant' }}
      </button>
      <p v-if="manMsg" :class="manMsg.ok ? 'text-green-600' : 'text-red-600'" class="text-sm">{{ manMsg.text }}</p>
    </div>

    <!-- Enrôlement reconnaissance faciale -->
    <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-3">
      <h2 class="font-semibold text-sm">🧠 Enrôler les campeurs dans la reconnaissance faciale</h2>
      <p class="text-xs text-gray-500">
        Envoie à CompreFace les photos de référence <b>déjà reçues</b> pour qu'il apprenne les visages.
        Seuls les enfants <b>avec photo</b> ET dont un parent a <b>consenti</b> (Loi 25) sont enrôlés.
        Portée : <b>{{ filtreSemaine ? nomSemaine(filtreSemaine) : 'toutes les semaines' }}</b>
        — change le filtre de la liste ci-dessous pour cibler une semaine.
      </p>
      <button @click="enrollPreview" :disabled="enrollBusy"
        class="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-40 rounded-lg py-2 text-sm font-medium">
        {{ enrollBusy ? '…' : '🔍 Vérifier qui est enrôlable' }}
      </button>
      <div v-if="enrollApercu" class="text-xs space-y-1 bg-white border border-gray-200 rounded-lg p-3">
        <p>✅ <b class="text-green-600">{{ enrollApercu.enrolables }}</b> enfant(s) enrôlables ({{ enrollApercu.imagesAEnvoyer }} photo(s))</p>
        <p v-if="enrollApercu.dejaEnroles" class="text-gray-500">🟢 {{ enrollApercu.dejaEnroles }} déjà enrôlé(s)</p>
        <p v-if="enrollApercu.sansConsentement" class="text-amber-600">⚠️ {{ enrollApercu.sansConsentement }} avec photo mais <b>sans consentement</b> (ignoré·s — Loi 25)</p>
        <p v-if="enrollApercu.sansPhoto" class="text-gray-500">📷 {{ enrollApercu.sansPhoto }} consentant·s mais sans photo de référence</p>
        <button v-if="enrollApercu.enrolables" @click="enrollCommit" :disabled="enrollBusy"
          class="w-full bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-2 text-sm font-semibold mt-1">
          {{ enrollBusy ? 'Enrôlement…' : `✓ Enrôler ${enrollApercu.enrolables} campeur(s)` }}
        </button>
      </div>
      <p v-if="enrollProgress" class="text-xs text-gray-500">{{ enrollProgress }}</p>
      <p v-if="enrollMsg" :class="enrollMsg.ok ? 'text-green-600' : 'text-red-600'" class="text-sm">{{ enrollMsg.text }}</p>
    </div>

    <!-- Liste -->
    <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold text-sm">Campeurs <span v-if="campeurs" class="text-gray-500 font-normal">({{ campeurs.length }})</span></h2>
        <select v-model="filtreSemaine" @change="load" class="bg-white border border-gray-300 rounded-lg px-2 py-1.5 text-xs text-gray-900 focus:border-brand-500">
          <option value="">Toutes les semaines</option>
          <option v-for="s in semaines" :key="s.id" :value="s.id">{{ s.nom }}</option>
        </select>
      </div>
      <input v-model="recherche" placeholder="🔍 Rechercher un campeur…" class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500" />
      <label class="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
        <input type="checkbox" v-model="sansPhotoSeulement" />
        📷 Afficher seulement les campeurs <b>sans photo</b>
        <span v-if="sansPhotoSeulement && campeurs" class="text-gray-500">— {{ campeursFiltres.length }}</span>
      </label>
      <p v-if="campeurs && !campeursFiltres.length" class="text-xs text-gray-500">Aucun campeur trouvé.</p>
      <div v-for="c in campeursFiltres" :key="c.id" class="border border-gray-200 rounded-lg p-3">
        <!-- Lecture -->
        <div v-if="editId !== c.id" class="flex items-center justify-between gap-2">
          <div>
            <div class="text-sm font-medium">{{ c.prenom }} {{ c.nom }}</div>
            <div class="text-xs text-gray-500">{{ c.semaine.nom }}</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-[10px] px-2 py-0.5 rounded-full" :class="c.nbPhotos ? 'bg-pink-100 text-pink-700' : 'bg-red-100 text-red-700'">📷 {{ c.nbPhotos }}</span>
            <span class="text-[10px] px-2 py-0.5 rounded-full" :class="badgeEnrolement(c.statut)">{{ libEnrolement(c.statut) }}</span>
            <button @click="startEdit(c)" class="text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg px-3 py-1.5">✏️</button>
            <button @click="remove(c)" class="text-xs bg-gray-100 hover:bg-red-100 text-gray-700 rounded-lg px-3 py-1.5">🗑️</button>
          </div>
        </div>
        <!-- Édition du nom -->
        <div v-else class="space-y-2">
          <div class="flex gap-2">
            <input v-model="editForm.prenom" placeholder="Prénom" class="flex-1 min-w-0 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:border-brand-500" />
            <input v-model="editForm.nom" placeholder="Nom" class="flex-1 min-w-0 bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:border-brand-500" />
          </div>
          <div class="flex gap-2">
            <button @click="saveEdit(c.id)" :disabled="!editForm.prenom.trim() || !editForm.nom.trim()"
              class="flex-1 bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-1.5 text-xs font-semibold">Enregistrer</button>
            <button @click="editId = null" class="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg py-1.5 text-xs">Annuler</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import axios from 'axios';

const semaines = ref([]);
const campeurs = ref(null);
const filtreSemaine = ref('');
const recherche = ref('');
const sansPhotoSeulement = ref(false);

// Import
const impSemaine = ref('');
const fichier = ref(null);
const apercu = ref(null);
const busy = ref(false);
const impMsg = ref(null);

// Ajout manuel
const man = ref({ prenom: '', nom: '', semaineId: '', parentPrenom: '', parentEmail: '' });
const manBusy = ref(false);
const manMsg = ref(null);

// Enrôlement reconnaissance faciale
const enrollApercu = ref(null);
const enrollBusy = ref(false);
const enrollMsg = ref(null);
const enrollProgress = ref('');

// Si on change la portée (filtre semaine), l'aperçu affiché n'est plus valable :
// on le réinitialise pour éviter d'enrôler sur une autre semaine que celle montrée.
watch(filtreSemaine, () => { enrollApercu.value = null; enrollMsg.value = null; });

function nomSemaine(id) {
  const s = semaines.value.find((x) => String(x.id) === String(id));
  return s ? s.nom : '';
}

async function enrollPreview() {
  enrollBusy.value = true; enrollMsg.value = null; enrollApercu.value = null;
  try {
    const body = filtreSemaine.value ? { semaineId: Number(filtreSemaine.value) } : {};
    enrollApercu.value = (await axios.post('/api/admin/enroll-campeurs', body)).data.apercu;
  } catch (err) {
    enrollMsg.value = { ok: false, text: err.response?.data?.error || 'Erreur.' };
  } finally {
    enrollBusy.value = false;
  }
}

async function enrollCommit() {
  const ids = enrollApercu.value?.eligibleIds || [];
  if (!ids.length) return;
  if (!confirm(`Enrôler ${ids.length} campeur(s) dans la reconnaissance faciale ?`)) return;
  // Portée figée au lancement (le watch a déjà bloqué tout changement d'aperçu).
  const scope = filtreSemaine.value ? Number(filtreSemaine.value) : null;
  enrollBusy.value = true; enrollMsg.value = null;
  let enroles = 0, images = 0, erreurs = 0;
  try {
    // Petits lots : chaque requête reste courte (limite ~100 s de Cloudflare) + progression.
    const CHUNK = 4;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const lot = ids.slice(i, i + CHUNK);
      enrollProgress.value = `Enrôlement… ${Math.min(i + CHUNK, ids.length)}/${ids.length}`;
      const body = { commit: true, campeurIds: lot };
      if (scope) body.semaineId = scope;
      const r = (await axios.post('/api/admin/enroll-campeurs', body)).data;
      enroles += r.enroles || 0; images += r.imagesAjoutees || 0; erreurs += (r.erreurs?.length || 0);
    }
    // Relancer la reconnaissance sur les photos en attente, une seule fois à la fin.
    enrollProgress.value = 'Relance de la reconnaissance…';
    const rp = (await axios.post('/api/admin/enroll-campeurs', { reprocess: true, ...(scope ? { semaineId: scope } : {}) })).data;
    let txt = `✓ ${enroles} enrôlé(s), ${images} photo(s) apprises.`;
    if (rp.retraitees) txt += ` ${rp.retraitees} photo(s) en attente relancées.`;
    if (erreurs) txt += ` ${erreurs} en échec (visage non détecté).`;
    enrollMsg.value = { ok: true, text: txt };
    enrollApercu.value = null;
    await load();
  } catch (err) {
    const base = err.response?.data?.error || 'Erreur lors de l\'enrôlement.';
    enrollMsg.value = { ok: false, text: `${base} (${enroles} déjà enrôlé(s) — vous pouvez relancer sans risque de doublon.)` };
  } finally {
    enrollProgress.value = '';
    enrollBusy.value = false;
  }
}

// Édition du nom
const editId = ref(null);
const editForm = ref({ prenom: '', nom: '' });
function startEdit(c) { editId.value = c.id; editForm.value = { prenom: c.prenom, nom: c.nom }; }
async function saveEdit(id) {
  try {
    await axios.put(`/api/admin/campeurs/${id}`, { prenom: editForm.value.prenom, nom: editForm.value.nom });
    editId.value = null;
    await load();
  } catch (err) {
    alert(err.response?.data?.error || 'Erreur lors de la mise à jour.');
  }
}

onMounted(async () => {
  semaines.value = (await axios.get('/api/admin/semaines')).data;
  await load();
});

async function load() {
  const params = filtreSemaine.value ? { semaine: filtreSemaine.value } : {};
  campeurs.value = (await axios.get('/api/campeurs', { params })).data;
}

// Aperçu (commit=false) au choix du fichier
async function preview(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !impSemaine.value) return;
  fichier.value = f;
  apercu.value = null;
  impMsg.value = null;
  busy.value = true;
  try {
    const form = new FormData();
    form.append('file', f);
    form.append('semaineId', impSemaine.value);
    apercu.value = (await axios.post('/api/admin/import-xlsx', form)).data;
  } catch (err) {
    impMsg.value = { ok: false, text: err.response?.data?.error || 'Erreur de lecture du fichier.' };
  } finally {
    busy.value = false;
  }
}

// Import réel (commit=true)
async function commit() {
  if (!fichier.value || !impSemaine.value) return;
  busy.value = true;
  impMsg.value = null;
  try {
    const form = new FormData();
    form.append('file', fichier.value);
    form.append('semaineId', impSemaine.value);
    form.append('commit', 'true');
    const r = (await axios.post('/api/admin/import-xlsx', form)).data;
    impMsg.value = { ok: true, text: `✓ ${r.campeursCrees} enfant(s), ${r.parentsLies} parent(s) créés. Envoie les invitations depuis l'onglet Parents.` };
    apercu.value = null;
    fichier.value = null;
    await load();
  } catch (err) {
    impMsg.value = { ok: false, text: err.response?.data?.error || 'Erreur lors de l\'import.' };
  } finally {
    busy.value = false;
  }
}

async function addManuel() {
  manBusy.value = true;
  manMsg.value = null;
  try {
    const body = {
      prenom: man.value.prenom, nom: man.value.nom, semaineId: Number(man.value.semaineId),
      parents: man.value.parentEmail ? [{ prenom: man.value.parentPrenom, email: man.value.parentEmail }] : [],
    };
    const r = (await axios.post('/api/admin/campeurs', body)).data;
    manMsg.value = { ok: true, text: `✓ ${man.value.prenom} ${man.value.nom} ${r.dejaExistant ? 'déjà présent' : 'ajouté'}. Invitation à envoyer depuis l'onglet Parents.` };
    man.value = { prenom: '', nom: '', semaineId: '', parentPrenom: '', parentEmail: '' };
    await load();
  } catch (err) {
    manMsg.value = { ok: false, text: err.response?.data?.error || 'Erreur lors de l\'ajout.' };
  } finally {
    manBusy.value = false;
  }
}

const campeursFiltres = computed(() => {
  if (!campeurs.value) return [];
  let list = campeurs.value;
  if (sansPhotoSeulement.value) list = list.filter((c) => !c.nbPhotos);
  const q = recherche.value.trim().toLowerCase();
  if (q) list = list.filter((c) => `${c.prenom} ${c.nom}`.toLowerCase().includes(q));
  return list;
});

function badgeEnrolement(s) {
  if (s === 'CONFIRME') return 'bg-green-100 text-green-700';
  if (s === 'PARTIEL') return 'bg-amber-100 text-amber-800';
  return 'bg-gray-100 text-gray-500';
}
function libEnrolement(s) {
  if (s === 'CONFIRME') return '🟢 Enrôlé';
  if (s === 'PARTIEL') return '🟡 Partiel';
  return '⚪ Aucun visage';
}

async function remove(c) {
  if (!confirm(`Supprimer ${c.prenom} ${c.nom} ? Ses parents et données associées seront aussi supprimés.`)) return;
  try {
    await axios.delete(`/api/admin/campeurs/${c.id}`);
    await load();
  } catch (err) {
    alert(err.response?.data?.error || 'Erreur lors de la suppression.');
  }
}
</script>
