<template>
  <CadreConnexion>
    <template #titre>{{ echec ? 'Connexion interrompue' : 'Connexion en cours' }}</template>

    <ErrorState
      v-if="echec"
      title="Nous n'avons pas pu vous connecter"
      message="Votre lien est peut-être encore bon : vérifiez votre connexion internet, puis réessayez."
      @retry="verifier"
    >
      <template #action><BaseButton variant="lien" size="sm" to="/login">Demander un nouveau lien</BaseButton></template>
    </ErrorState>
    <div v-else aria-busy="true" class="flex flex-col gap-4">
      <p role="status" class="m-0 text-base text-encre-60">Nous vérifions votre lien. Cela ne prend qu'un instant.</p>
      <Skeleton shape="block" height="52" />
      <Skeleton :lines="2" />
    </div>
  </CadreConnexion>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from 'axios';
import { useAuthStore } from '../stores/auth';
import BaseButton from '../components/base/BaseButton.vue';
import ErrorState from '../components/base/ErrorState.vue';
import Skeleton from '../components/base/Skeleton.vue';
import CadreConnexion from '../components/parents/CadreConnexion.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const echec = ref(false);

async function verifier() {
  echec.value = false;
  const token = route.query.token;
  // Pas de jeton, lien expiré, déjà utilisé ou invalide → redirection AUTOMATIQUE
  // vers la connexion, avec un message invitant à redemander un lien.
  if (!token) return router.replace({ path: '/login', query: { lien: '1' } });
  try {
    const res = await axios.get(`/api/auth/verify?token=${token}`);
    auth.setToken(res.data.token);
    router.replace('/');
  } catch (err) {
    const statut = err?.response?.status;
    // 429 = trop de tentatives (limite par IP) : redemander un lien n'aiderait
    // pas — il faut juste patienter. Ne pas afficher le message « lien expiré ».
    if (statut === 429) return router.replace({ path: '/login', query: { attente: '1' } });
    // Panne de réseau ou du serveur : le lien n'est pas en cause, on propose de réessayer.
    if (!statut || statut >= 500) { echec.value = true; return undefined; }
    router.replace({ path: '/login', query: { lien: '1' } });
  }
  return undefined;
}

onMounted(verifier);
</script>
