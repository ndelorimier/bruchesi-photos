<template>
  <div class="space-y-4 max-w-3xl mx-auto">
    <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-3">
      <h2 class="font-semibold text-sm">Parents <span v-if="parents" class="text-gray-500 font-normal">({{ parents.length }})</span></h2>

      <!-- Invitations en attente -->
      <div v-if="enAttente > 0" class="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-lg p-3">
        <span class="text-xs text-amber-800">{{ enAttente }} parent(s) jamais invité(s)</span>
        <button @click="inviterEnAttente" :disabled="invBusy"
          class="bg-amber-700 hover:bg-amber-600 text-white disabled:opacity-40 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap">
          {{ invBusy ? 'Envoi…' : '✉️ Envoyer les invitations' }}
        </button>
      </div>

      <input
        v-model="recherche"
        placeholder="🔍 Rechercher par email ou enfant…"
        class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500"
      />

      <p v-if="parents && !filtres.length" class="text-xs text-gray-500">Aucun parent trouvé.</p>

      <div v-for="p in filtres" :key="p.id" class="border border-gray-200 rounded-lg p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-medium truncate">{{ p.email }}</div>
            <div class="text-xs text-gray-500">
              {{ p.prenom }} · enfant : {{ p.campeur.prenom }} {{ p.campeur.nom }} ({{ p.campeur.semaine.nom }})
            </div>
          </div>
          <div class="flex flex-col items-end gap-1 shrink-0">
            <span class="text-[10px] px-2 py-0.5 rounded-full" :class="p.compteActif ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'">
              {{ p.compteActif ? '🟢 Actif' : '⚪ Jamais connecté' }}
            </span>
            <span v-if="!p.compteActif" class="text-[10px] px-2 py-0.5 rounded-full" :class="p.invite ? 'bg-brand-100 text-brand-700' : 'bg-amber-100 text-amber-800'">
              {{ p.invite ? '✉️ Invité' : '⏳ Jamais invité' }}
            </span>
            <span class="text-[10px] px-2 py-0.5 rounded-full" :class="p.consentementBiometrie ? 'bg-brand-100 text-brand-700' : 'bg-gray-100 text-gray-500'">
              {{ p.consentementBiometrie ? '🔐 Reco consentie' : '🚫 Reco non consentie' }}
            </span>
          </div>
        </div>
        <div class="flex gap-2">
          <button
            @click="resend(p)"
            :disabled="sending === p.id"
            class="flex-1 bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-1.5 text-xs font-medium"
          >
            {{ sending === p.id ? 'Envoi…' : '✉️ Renvoyer le lien' }}
          </button>
          <button @click="remove(p)" class="bg-gray-100 hover:bg-red-100 text-gray-700 rounded-lg px-3 py-1.5 text-xs">🗑️</button>
        </div>
      </div>
    </div>

    <p v-if="msg" :class="msg.ok ? 'text-green-600' : 'text-red-600'" class="text-sm text-center">{{ msg.text }}</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import axios from 'axios';

const parents = ref(null);
const recherche = ref('');
const sending = ref(null);
const invBusy = ref(false);
const msg = ref(null);

onMounted(load);

async function load() {
  parents.value = (await axios.get('/api/admin/parents')).data;
}

// Nombre de COURRIELS uniques jamais invités (et pas encore actifs)
const enAttente = computed(() => {
  if (!parents.value) return 0;
  const emails = new Set();
  for (const p of parents.value) if (!p.invite && !p.compteActif) emails.add(p.email);
  return emails.size;
});

async function inviterEnAttente() {
  invBusy.value = true;
  msg.value = null;
  try {
    const r = (await axios.post('/api/admin/parents/invite-pending')).data;
    msg.value = { ok: true, text: `✓ ${r.envoyees} invitation(s) envoyée(s)${r.echecs ? `, ${r.echecs} échec(s)` : ''}.` };
    await load();
  } catch (err) {
    msg.value = { ok: false, text: err.response?.data?.error || "Erreur lors de l'envoi." };
  } finally {
    invBusy.value = false;
  }
}

const filtres = computed(() => {
  if (!parents.value) return [];
  const q = recherche.value.trim().toLowerCase();
  if (!q) return parents.value;
  return parents.value.filter(p =>
    p.email.toLowerCase().includes(q) ||
    `${p.campeur.prenom} ${p.campeur.nom}`.toLowerCase().includes(q)
  );
});

async function resend(p) {
  sending.value = p.id;
  msg.value = null;
  try {
    const res = await axios.post(`/api/admin/parents/${p.id}/resend-link`);
    msg.value = { ok: true, text: `✓ ${res.data.message}` };
  } catch (err) {
    msg.value = { ok: false, text: err.response?.data?.error || "Erreur lors de l'envoi." };
  } finally {
    sending.value = null;
  }
}

async function remove(p) {
  if (!confirm(`Supprimer le parent ${p.email} ?`)) return;
  msg.value = null;
  try {
    await axios.delete(`/api/admin/parents/${p.id}`);
    msg.value = { ok: true, text: `✓ Parent supprimé.` };
    await load();
  } catch (err) {
    msg.value = { ok: false, text: err.response?.data?.error || 'Erreur lors de la suppression.' };
  }
}
</script>
