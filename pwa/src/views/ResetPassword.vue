<template>
  <div class="min-h-screen bg-creme flex items-center justify-center p-4">
    <div class="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-black/5 p-8 space-y-6">
      <div class="text-center">
        <div class="text-4xl mb-2">🔑</div>
        <h1 class="text-xl font-bold text-gray-900">Nouveau mot de passe</h1>
        <p class="text-gray-500 text-sm mt-1">Choisissez un nouveau mot de passe.</p>
      </div>

      <div v-if="!token" class="text-red-500 text-sm text-center">
        Lien invalide — il manque le jeton. Recommencez depuis « Mot de passe oublié ».
      </div>

      <form v-else-if="!done" @submit.prevent="submit" class="space-y-4">
        <input
          v-model="pwd" type="password" placeholder="Nouveau mot de passe (8 car. min.)" required
          class="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
        />
        <input
          v-model="confirm" type="password" placeholder="Confirmer le mot de passe" required
          class="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
        />
        <button type="submit" :disabled="loading"
          class="w-full bg-gray-900 hover:bg-gray-800 text-white rounded-lg py-3 font-semibold transition disabled:opacity-50">
          {{ loading ? 'Mise à jour...' : 'Réinitialiser' }}
        </button>
        <p v-if="error" class="text-red-500 text-sm text-center">{{ error }}</p>
      </form>

      <div v-else class="space-y-4 text-center">
        <p class="text-brand-600 text-sm font-medium">✓ Mot de passe réinitialisé.</p>
        <button @click="router.push('/login')"
          class="w-full bg-brand-500 hover:bg-brand-600 text-white rounded-lg py-3 font-semibold transition">
          Se connecter
        </button>
      </div>

      <router-link v-if="!done" to="/login" class="block text-center text-xs text-gray-400 hover:text-gray-600 transition">
        ← Retour à la connexion (demander un nouveau lien)
      </router-link>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from 'axios';

const route = useRoute();
const router = useRouter();

const token = ref(route.query.token || '');
const pwd = ref('');
const confirm = ref('');
const loading = ref(false);
const error = ref('');
const done = ref(false);

async function submit() {
  error.value = '';
  if (pwd.value.length < 8) { error.value = 'Mot de passe : 8 caractères minimum.'; return; }
  if (pwd.value !== confirm.value) { error.value = 'Les mots de passe ne correspondent pas.'; return; }
  loading.value = true;
  try {
    await axios.post('/api/employes/reset-password', { token: token.value, newPassword: pwd.value });
    done.value = true;
  } catch (err) {
    error.value = err.response?.data?.error || 'Erreur. Le lien a peut-être expiré.';
  } finally {
    loading.value = false;
  }
}
</script>
