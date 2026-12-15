<template>
  <div class="min-h-screen bg-creme flex items-center justify-center">
    <div class="text-center text-gray-500">Connexion en cours…</div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from 'axios';
import { useAuthStore } from '../stores/auth';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

onMounted(async () => {
  const token = route.query.token;
  // Pas de jeton, lien expiré, déjà utilisé ou invalide → redirection AUTOMATIQUE
  // vers la connexion, avec un message invitant à redemander un lien.
  if (!token) return router.replace({ path: '/login', query: { lien: '1' } });
  try {
    const res = await axios.get(`/api/auth/verify?token=${token}`);
    auth.setToken(res.data.token);
    router.replace('/');
  } catch (err) {
    // 429 = trop de tentatives (limite par IP) : redemander un lien n'aiderait
    // pas — il faut juste patienter. Ne pas afficher le message « lien expiré ».
    if (err?.response?.status === 429) {
      return router.replace({ path: '/login', query: { attente: '1' } });
    }
    router.replace({ path: '/login', query: { lien: '1' } });
  }
});
</script>
