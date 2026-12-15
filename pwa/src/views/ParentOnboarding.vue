<template>
  <div class="min-h-screen bg-creme text-gray-900 pb-28">
    <!-- En-tête de marque -->
    <div class="bg-gradient-to-b from-brand-500 to-brand-600 px-5 pt-9 pb-8 text-center text-white">
      <div class="inline-block bg-white rounded-2xl px-5 py-3 shadow mb-3">
        <img src="/logo-campbru.png" alt="Camp Bruchési" class="h-16 w-auto" />
      </div>
      <h1 class="text-2xl font-extrabold">Bienvenue sur Bruchési&nbsp;Photos</h1>
      <p class="text-white/90 text-sm mt-1 max-w-xs mx-auto">
        Votre espace privé pour suivre les photos de
        <span v-if="enfants.length">{{ prenoms }}</span><span v-else>votre enfant</span> au camp.
      </p>
    </div>

    <div class="p-4 space-y-4 -mt-4">
      <!-- Confidentialité mise en évidence -->
      <div class="bg-white border border-brand-200 rounded-2xl p-5 shadow-sm">
        <div class="flex items-start gap-3">
          <div class="text-2xl shrink-0">🔒</div>
          <div>
            <h2 class="font-bold text-brand-700">Vos données restent au camp</h2>
            <p class="text-sm text-gray-600 mt-1.5 leading-relaxed">
              Les photos et les renseignements de votre enfant sont hébergés sur le matériel du
              <strong class="text-gray-900">Camp Bruchési, ici au Québec</strong>. La
              <strong class="text-gray-900">reconnaissance faciale fonctionne localement</strong>, sur nos propres
              serveurs.
            </p>
            <p class="text-sm text-gray-600 mt-2 leading-relaxed">
              Aucune photo, aucun visage, aucune donnée personnelle n'est envoyé à
              <strong class="text-gray-900">Google, Apple, Facebook</strong> ni à aucun géant du web.
            </p>
            <router-link to="/confidentialite" class="inline-block mt-2 text-xs text-brand-600 underline">
              Lire la politique de confidentialité
            </router-link>
          </div>
        </div>
      </div>

      <p class="text-center text-sm text-gray-500">
        Pour bien démarrer, complétez ces <strong class="text-gray-900">3 étapes</strong> ·
        <span class="text-brand-600 font-semibold">{{ faits }}/3</span>
      </p>

      <!-- Étape 1 : photo de référence -->
      <section class="bg-white rounded-2xl p-5 space-y-3 shadow-sm border border-black/5"
        :class="refFait ? 'ring-2 ring-brand-300' : ''">
        <div class="flex items-center gap-3">
          <span class="badge" :class="refFait ? 'badge-done' : ''">{{ refFait ? '✓' : '1' }}</span>
          <h3 class="font-bold">📸 Photo de référence</h3>
        </div>
        <p class="text-sm text-gray-500">
          Une photo claire du visage de votre enfant aide à le reconnaître automatiquement sur les photos du camp.
        </p>

        <select v-if="enfants.length > 1" v-model="campeurChoisi"
          class="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-brand-500">
          <option v-for="c in enfants" :key="c.id" :value="c.id">{{ c.prenom }} {{ c.nom }}</option>
        </select>

        <label class="block w-full border border-dashed border-gray-300 rounded-xl p-4 text-center cursor-pointer hover:border-brand-400 hover:bg-brand-50/50 transition">
          <input type="file" accept="image/*" class="hidden" @change="uploadRef" :disabled="refBusy" />
          <span class="text-gray-600 text-sm">{{ refBusy ? 'Envoi…' : '＋ Choisir une photo' }}</span>
        </label>
        <p v-if="refMsg" class="text-brand-600 text-sm">✓ {{ refMsg }}</p>
      </section>

      <!-- Étape 2 : consentement reconnaissance faciale -->
      <section class="bg-white rounded-2xl p-5 space-y-3 shadow-sm border border-black/5"
        :class="consent ? 'ring-2 ring-brand-300' : ''">
        <div class="flex items-center gap-3">
          <span class="badge" :class="consent ? 'badge-done' : ''">{{ consent ? '✓' : '2' }}</span>
          <h3 class="font-bold">🔐 Reconnaissance faciale</h3>
        </div>
        <p class="text-sm text-gray-500">
          Pour identifier automatiquement votre enfant, le camp utilise la reconnaissance faciale (traitée
          localement). Ce consentement est requis par la Loi 25 et peut être retiré en tout temps.
        </p>
        <button @click="toggleConsent" :disabled="consentBusy"
          class="w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-40 transition"
          :class="consent ? 'bg-gray-100 hover:bg-gray-200 text-gray-700' : 'bg-brand-500 hover:bg-brand-600 text-white'">
          {{ consentBusy ? '…' : (consent ? '✓ Reconnaissance autorisée — retirer' : "J'autorise la reconnaissance faciale") }}
        </button>
      </section>

      <!-- Étape 3 : notifications -->
      <section class="bg-white rounded-2xl p-5 space-y-3 shadow-sm border border-black/5"
        :class="push.subscribed.value ? 'ring-2 ring-brand-300' : ''">
        <div class="flex items-center gap-3">
          <span class="badge" :class="push.subscribed.value ? 'badge-done' : ''">{{ push.subscribed.value ? '✓' : '3' }}</span>
          <h3 class="font-bold">🔔 Notifications</h3>
        </div>
        <p class="text-sm text-gray-500">Soyez averti dès qu'une nouvelle photo de votre enfant est approuvée.</p>
        <IosInstallHint v-if="push.iosNonInstallee" />
        <p v-else-if="push.iosTropVieux" class="text-amber-600 text-xs text-center bg-amber-50 border border-amber-200 rounded-lg py-2 px-3">
          Les notifications nécessitent iOS 16.4 ou plus récent — mettez votre iPhone/iPad à jour.
        </p>
        <button v-else-if="!push.subscribed.value" @click="push.enable()" :disabled="push.busy.value"
          class="w-full bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-xl py-3 text-sm font-semibold transition">
          {{ push.busy.value ? 'Activation…' : 'Activer les notifications' }}
        </button>
        <p v-else class="text-brand-600 text-sm text-center">✓ Notifications activées sur cet appareil</p>
        <p v-if="push.error.value" class="text-amber-600 text-xs text-center">{{ push.error.value }}</p>
      </section>
    </div>

    <!-- Barre d'action fixe -->
    <div class="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-gray-200 p-4 space-y-2"
      style="padding-bottom: calc(1rem + env(safe-area-inset-bottom))">
      <button @click="terminer"
        class="w-full bg-brand-500 hover:bg-brand-600 text-white rounded-xl py-3.5 font-bold transition">
        {{ faits === 3 ? "C'est parti, voir les photos !" : 'Continuer vers les photos' }}
      </button>
      <button @click="terminer" class="w-full text-xs text-gray-400 hover:text-gray-600 transition">
        Passer pour l'instant — je finirai dans mon profil
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import axios from 'axios';
import { usePush } from '../composables/usePush';
import IosInstallHint from '../components/IosInstallHint.vue';

const ONBOARDING_KEY = 'bruchesi_onboarding_v1';
const router = useRouter();
const push = usePush();

const enfants = ref([]);
const campeurChoisi = ref(null);
const consent = ref(false);
const consentBusy = ref(false);
const refBusy = ref(false);
const refMsg = ref('');
const refFait = ref(false);

const prenoms = computed(() => [...new Set(enfants.value.map(c => c.prenom))].join(' et '));
const faits = computed(() => (refFait.value ? 1 : 0) + (consent.value ? 1 : 0) + (push.subscribed.value ? 1 : 0));

onMounted(async () => {
  try {
    const me = (await axios.get('/api/parents/me')).data;
    enfants.value = me.map(p => p.campeur).filter(Boolean);
    campeurChoisi.value = enfants.value[0]?.id ?? null;
    consent.value = !!me[0]?.consentementBiometrie;
  } catch { /* affichage par défaut */ }
  push.refresh();
});

async function toggleConsent() {
  consentBusy.value = true;
  try {
    const next = !consent.value;
    await axios.put('/api/parents/consent', { consent: next });
    consent.value = next;
  } catch { /* on garde l'état */ } finally {
    consentBusy.value = false;
  }
}

async function uploadRef(e) {
  const file = e.target.files[0];
  if (!file) return;
  refBusy.value = true;
  refMsg.value = '';
  try {
    const form = new FormData();
    form.append('file', file);
    if (campeurChoisi.value) form.append('campeurId', campeurChoisi.value);
    await axios.post('/api/parents/reference-photo', form);
    refFait.value = true;
    const nom = enfants.value.find(c => c.id === campeurChoisi.value)?.prenom;
    refMsg.value = nom ? `Photo de ${nom} soumise — en attente de validation.` : 'Photo soumise — en attente de validation.';
  } catch {
    refMsg.value = '';
    alert("Erreur lors de l'envoi de la photo.");
  } finally {
    refBusy.value = false;
    e.target.value = '';
  }
}

function terminer() {
  localStorage.setItem(ONBOARDING_KEY, '1');
  router.push('/');
}
</script>

<style scoped>
.badge {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; border-radius: 9999px;
  background: #E5E7EB; color: #374151; font-weight: 700; font-size: 14px; flex-shrink: 0;
}
.badge-done { background: #EB7F3D; color: #fff; }
</style>
