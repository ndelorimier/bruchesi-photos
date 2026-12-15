<template>
  <div class="min-h-screen bg-creme flex items-center justify-center p-4">
    <div class="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-black/5 overflow-hidden">

      <!-- Bandeau de marque + logo sur médaillon blanc -->
      <div class="bg-brand-500 px-6 pt-7 pb-6 flex justify-center">
        <div class="bg-white rounded-2xl px-5 py-3 shadow-sm">
          <img src="/logo-campbru.png" alt="Camp Bruchési" class="h-16 w-auto" />
        </div>
      </div>

      <div class="p-7 space-y-5">
        <div v-if="lienExpire || sessionExpiree || tropDeTentatives" class="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 text-center text-xs text-amber-800">
          <template v-if="tropDeTentatives">Trop de tentatives de connexion. Patientez quelques minutes, puis recliquez sur le lien reçu — inutile d'en demander un nouveau.</template>
          <template v-else-if="lienExpire">Votre lien a expiré ou a déjà été utilisé. Entrez votre courriel ci-dessous pour en recevoir un nouveau.</template>
          <template v-else>Votre session a expiré. Reconnectez-vous pour continuer.</template>
        </div>
        <p class="text-center text-gray-500 text-sm">{{ sousTitre }}</p>

        <!-- Mode parent (magic link) -->
        <form v-if="view === 'parent'" @submit.prevent="submitParent" class="space-y-4">
          <input
            v-model="email" type="email" placeholder="votre@email.com" required
            class="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
          <button type="submit" :disabled="loading"
            class="w-full bg-brand-500 hover:bg-brand-600 text-white rounded-lg py-3 font-semibold transition disabled:opacity-50">
            {{ loading ? 'Envoi...' : 'Recevoir mon lien' }}
          </button>
          <p v-if="sent" class="text-brand-600 text-sm text-center font-medium">
            ✓ Si cet email est enregistré, vous recevrez un lien sous peu.
          </p>
          <p class="text-center text-[11px] text-gray-400">
            Pas de mot de passe à retenir — vous recevez un lien d'accès par courriel.
          </p>
        </form>

        <!-- Mode employé / admin -->
        <form v-else-if="view === 'employe'" @submit.prevent="submitEmploye" class="space-y-4">
          <input
            v-model="email" type="email" placeholder="email@bruchesi.com" required
            class="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
          <input
            v-model="password" type="password" placeholder="Mot de passe" required
            class="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
          <button type="submit" :disabled="loading"
            class="w-full bg-gray-900 hover:bg-gray-800 text-white rounded-lg py-3 font-semibold transition disabled:opacity-50">
            {{ loading ? 'Connexion...' : 'Se connecter' }}
          </button>
          <button type="button" @click="goTo('forgot')"
            class="w-full text-xs text-gray-400 hover:text-gray-600 transition text-center">
            Mot de passe oublié ?
          </button>
        </form>

        <!-- Mode mot de passe oublié -->
        <form v-else @submit.prevent="submitForgot" class="space-y-4">
          <input
            v-model="email" type="email" placeholder="email@bruchesi.com" required
            class="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
          <button type="submit" :disabled="loading"
            class="w-full bg-gray-900 hover:bg-gray-800 text-white rounded-lg py-3 font-semibold transition disabled:opacity-50">
            {{ loading ? 'Envoi...' : 'Envoyer le lien de réinitialisation' }}
          </button>
          <p v-if="sent" class="text-brand-600 text-sm text-center font-medium">
            ✓ Si ce courriel correspond à un compte, un lien vous a été envoyé.
          </p>
          <button type="button" @click="goTo('employe')"
            class="w-full text-xs text-gray-400 hover:text-gray-600 transition text-center">
            ← Retour à la connexion
          </button>
        </form>

        <p v-if="error" class="text-red-500 text-sm text-center">{{ error }}</p>

        <!-- Bascule parent ↔ employé (masquée dans l'app équipe) -->
        <button v-if="view !== 'forgot' && !staffApp" @click="goTo(view === 'employe' ? 'parent' : 'employe')"
          class="w-full text-xs text-gray-400 hover:text-gray-600 transition text-center">
          {{ view === 'employe' ? '← Connexion parent (magic link)' : 'Accès employé / admin →' }}
        </button>

        <div class="bg-brand-50 border border-brand-200 rounded-lg px-3 py-2.5">
          <p class="text-center text-[11px] text-gray-600 leading-relaxed">
            🔒 Vos données et les photos restent au <strong class="text-gray-800">Camp Bruchési, au Québec</strong>.
            La reconnaissance faciale est locale — rien n'est envoyé aux géants du web.
          </p>
        </div>

        <router-link to="/confidentialite" class="block text-center text-[11px] text-gray-400 hover:text-gray-600 transition">
          Politique de confidentialité
        </router-link>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import axios from 'axios';
import { useAuthStore } from '../stores/auth';
import { isStaffApp } from '../platform';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const sessionExpiree = computed(() => route.query.expired === '1');
const lienExpire = computed(() => route.query.lien === '1');
const tropDeTentatives = computed(() => route.query.attente === '1');

// App native = espace équipe : on démarre directement sur la connexion employé.
const staffApp = isStaffApp();
const view = ref(staffApp ? 'employe' : 'parent'); // 'parent' | 'employe' | 'forgot'
const email = ref('');
const password = ref('');
const loading = ref(false);
const sent = ref(false);
const error = ref('');

const sousTitre = computed(() => {
  if (view.value === 'employe') return 'Connexion employé / admin';
  if (view.value === 'forgot') return 'Réinitialiser votre mot de passe';
  return 'Entrez votre email pour recevoir un lien de connexion';
});

function goTo(v) {
  view.value = v;
  email.value = '';
  password.value = '';
  error.value = '';
  sent.value = false;
}

async function submitParent() {
  loading.value = true;
  error.value = '';
  try {
    await axios.post('/api/auth/magic-link', { email: email.value });
    sent.value = true;
  } catch {
    error.value = 'Erreur réseau. Réessayez.';
  } finally {
    loading.value = false;
  }
}

async function submitEmploye() {
  loading.value = true;
  error.value = '';
  try {
    const res = await axios.post('/api/employes/login', { email: email.value, password: password.value });
    auth.setToken(res.data.token);
    const role = res.data.role;
    if (role === 'ADMIN') router.push('/admin');
    else if (role === 'APPROBATEUR') router.push('/approbation');
    else router.push('/upload');
  } catch (err) {
    error.value = err.response?.data?.error || 'Identifiants incorrects.';
  } finally {
    loading.value = false;
  }
}

async function submitForgot() {
  loading.value = true;
  error.value = '';
  try {
    await axios.post('/api/employes/forgot-password', { email: email.value });
    sent.value = true;
  } catch (err) {
    error.value = err.response?.data?.error || 'Erreur réseau. Réessayez.';
  } finally {
    loading.value = false;
  }
}
</script>
