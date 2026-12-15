<template>
  <div class="min-h-screen bg-creme text-gray-900 pb-20">
    <ParentHeader title="Mon profil" subtitle="Votre compte et vos préférences" />
    <div class="max-w-2xl mx-auto p-4 space-y-4">
      <!-- Enfants -->
      <div v-for="p in me" :key="p.id" class="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
        <p class="font-semibold">{{ p.campeur.prenom }} {{ p.campeur.nom }}</p>
        <p class="text-sm text-gray-500">{{ p.campeur.semaine?.nom }}</p>
        <p class="text-xs mt-2" :class="p.campeur.statut === 'CONFIRME' ? 'text-green-600' : 'text-amber-600'">
          Enrôlement : {{ p.campeur.statut }}
        </p>
      </div>

      <!-- Consentement reconnaissance faciale (Loi 25) -->
      <div class="bg-white border border-gray-200 rounded-xl p-4 space-y-3 shadow-sm">
        <h2 class="font-semibold text-sm">🔐 Reconnaissance faciale</h2>
        <p class="text-xs text-gray-600">
          Pour identifier automatiquement votre enfant sur les photos, le camp utilise la reconnaissance
          faciale, <strong class="text-gray-900">traitée localement sur le matériel du Camp Bruchési</strong> —
          rien n'est envoyé à Google, Apple, Facebook ni à aucun géant du web. Ce traitement nécessite votre
          consentement explicite (Loi 25). Vous pouvez le retirer en tout temps.
          <router-link to="/confidentialite" class="text-brand-600 underline">Politique de confidentialité</router-link>.
        </p>
        <button
          @click="toggleConsent"
          :disabled="consentBusy"
          class="w-full rounded-lg py-2.5 text-sm font-semibold disabled:opacity-40 transition"
          :class="consent ? 'bg-gray-100 hover:bg-gray-200 text-gray-700' : 'bg-brand-500 hover:bg-brand-600 text-white'"
        >
          {{ consentBusy ? '…' : (consent ? '✓ Consentement accordé — cliquer pour retirer' : 'J\'autorise la reconnaissance faciale') }}
        </button>
        <p v-if="consent" class="text-green-600 text-xs text-center">Reconnaissance faciale autorisée pour votre/vos enfant(s).</p>
        <p v-else class="text-amber-600 text-xs text-center">Non autorisée — vos photos seront identifiées manuellement par l'équipe.</p>
      </div>

      <!-- Notifications push -->
      <div class="bg-white border border-gray-200 rounded-xl p-4 space-y-3 shadow-sm">
        <h2 class="font-semibold text-sm">🔔 Notifications</h2>
        <p class="text-xs text-gray-600">Soyez averti dès qu'une nouvelle photo de votre enfant est approuvée.</p>
        <IosInstallHint v-if="push.iosNonInstallee" />
        <p v-else-if="push.iosTropVieux" class="text-amber-600 text-xs text-center bg-amber-50 border border-amber-200 rounded-lg py-2 px-3">
          Les notifications nécessitent iOS 16.4 ou plus récent — mettez votre iPhone/iPad à jour.
        </p>
        <button
          v-else-if="!push.subscribed.value"
          @click="push.enable()"
          :disabled="push.busy.value"
          class="w-full bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-2.5 text-sm font-semibold"
        >
          {{ push.busy.value ? 'Activation…' : 'Activer les notifications' }}
        </button>
        <button
          v-else
          @click="push.disable()"
          :disabled="push.busy.value"
          class="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-40 rounded-lg py-2.5 text-sm"
        >
          {{ push.busy.value ? '…' : '🔕 Désactiver les notifications' }}
        </button>
        <p v-if="push.subscribed.value" class="text-green-600 text-xs text-center">✓ Notifications activées sur cet appareil</p>
        <p v-if="push.error.value" class="text-red-500 text-xs text-center">{{ push.error.value }}</p>
      </div>

      <!-- Photo de référence -->
      <div class="bg-white border border-gray-200 rounded-xl p-4 space-y-3 shadow-sm">
        <h2 class="font-semibold text-sm">Photo de référence de votre enfant</h2>
        <p class="text-xs text-gray-600">Une photo claire du visage de votre enfant améliore la précision de la reconnaissance.</p>
        <select v-if="enfants.length > 1" v-model="campeurChoisi"
          class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500">
          <option v-for="c in enfants" :key="c.id" :value="c.id">{{ c.prenom }} {{ c.nom }}</option>
        </select>
        <label class="block w-full border border-dashed border-gray-300 rounded-lg p-4 text-center cursor-pointer hover:border-brand-400 hover:bg-brand-50/50 transition"
          :class="{ 'opacity-40 pointer-events-none': refBusy }">
          <input type="file" accept="image/*" class="hidden" @change="uploadRef" :disabled="refBusy" />
          <span class="text-gray-600 text-sm">{{ refBusy ? 'Envoi…' : 'Sélectionner une photo' }}</span>
        </label>
        <p v-if="refSuccess" class="text-green-600 text-sm">✓ Photo soumise — en attente de validation.</p>
        <p v-if="refErreur" class="text-red-600 text-sm">{{ refErreur }}</p>
      </div>

      <router-link to="/bienvenue" class="block text-center text-xs text-brand-600 hover:text-brand-700 transition">
        Revoir le guide d'accueil
      </router-link>

      <button @click="logout" class="w-full bg-white border border-gray-200 rounded-xl py-3 text-sm text-gray-600 hover:bg-gray-50 transition">
        Se déconnecter
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import axios from 'axios';
import { useAuthStore } from '../stores/auth';
import { usePush } from '../composables/usePush';
import ParentHeader from '../components/ParentHeader.vue';
import IosInstallHint from '../components/IosInstallHint.vue';

const auth = useAuthStore();
const router = useRouter();
const me = ref([]);
const refSuccess = ref(false);
const refErreur = ref('');
const refBusy = ref(false);
const push = usePush();
const consent = ref(false);
const consentBusy = ref(false);
const campeurChoisi = ref(null);

const enfants = computed(() => me.value.map(p => p.campeur).filter(Boolean));

onMounted(async () => {
  // push.refresh() d'abord : un échec réseau de /me ne doit pas casser
  // l'affichage de l'état des notifications.
  push.refresh();
  try {
    me.value = (await axios.get('/api/parents/me')).data;
    consent.value = !!me.value[0]?.consentementBiometrie;
    if (!campeurChoisi.value && enfants.value.length) campeurChoisi.value = enfants.value[0].id;
  } catch { /* les cartes enfants restent vides ; les autres sections fonctionnent */ }
});

async function toggleConsent() {
  consentBusy.value = true;
  try {
    const next = !consent.value;
    await axios.put('/api/parents/consent', { consent: next });
    consent.value = next;
  } catch {
    /* on garde l'état affiché si erreur */
  } finally {
    consentBusy.value = false;
  }
}

async function uploadRef(e) {
  const file = e.target.files[0];
  e.target.value = ''; // permet de re-sélectionner le même fichier
  if (!file) return;
  refSuccess.value = false;
  refErreur.value = '';
  refBusy.value = true;
  try {
    const form = new FormData();
    form.append('file', file);
    // Plusieurs enfants : le serveur exige campeurId (sinon 400 silencieux).
    if (campeurChoisi.value) form.append('campeurId', campeurChoisi.value);
    await axios.post('/api/parents/reference-photo', form);
    refSuccess.value = true;
  } catch (err) {
    refErreur.value = err?.response?.data?.error || "Erreur lors de l'envoi — réessayez.";
  } finally {
    refBusy.value = false;
  }
}

function logout() {
  auth.logout();
  router.push('/login');
}
</script>
