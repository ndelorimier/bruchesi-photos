<template>
  <!-- La place est réservée (carré) avant l'arrivée de l'image : aucun saut de mise en page. -->
  <span ref="cadre" class="gabarit-photo relative block aspect-square overflow-hidden rounded-vignette">
    <img
      v-if="adresse"
      :src="adresse"
      :alt="alt"
      width="400"
      height="400"
      loading="lazy"
      decoding="async"
      class="absolute inset-0 h-full w-full object-cover"
    />
    <span v-else-if="echec" class="absolute inset-0 flex items-center justify-center bg-sable text-encre-60">
      <BaseIcon name="photos" :size="24" />
      <span class="sr-only">Image non disponible</span>
    </span>
  </span>
</template>

<script setup>
// Les images exigent le jeton de session : elles passent par axios, pas par `src`.
// `loading="lazy"` n'a donc pas d'effet sur le réseau (l'image est déjà reçue) :
// c'est l'observateur ci-dessous qui retient la requête jusqu'à l'approche de l'écran.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import axios from 'axios';
import BaseIcon from '../base/BaseIcon.vue';

const props = defineProps({
  photoId: { type: Number, required: true },
  alt: { type: String, default: '' },
});

const cadre = ref(null);
const adresse = ref('');
const echec = ref(false);
let observateur = null;
let requete = null;
let proche = false;

function liberer() {
  requete?.abort();
  requete = null;
  if (adresse.value) URL.revokeObjectURL(adresse.value);
  adresse.value = '';
}

async function charger() {
  liberer();
  echec.value = false;
  const courante = new AbortController();
  requete = courante;
  try {
    const res = await axios.get(`/api/photos/file/${props.photoId}/thumb`, {
      responseType: 'blob', signal: courante.signal,
    });
    if (requete !== courante) return;
    adresse.value = URL.createObjectURL(res.data);
  } catch {
    if (requete === courante) echec.value = true;
  }
}

function approcher() {
  proche = true;
  observateur?.disconnect();
  observateur = null;
  charger();
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') { approcher(); return; }
  observateur = new IntersectionObserver(
    (entrees) => { if (entrees.some((e) => e.isIntersecting)) approcher(); },
    { rootMargin: '400px 0px' },
  );
  observateur.observe(cadre.value);
});

watch(() => props.photoId, () => { if (proche) charger(); });

onBeforeUnmount(() => {
  observateur?.disconnect();
  liberer();
});
</script>
