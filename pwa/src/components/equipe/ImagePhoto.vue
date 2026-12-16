<template>
  <!-- Image protégée par jeton, avec ses trois états. `AuthImg` ne signale ni la fin du
       chargement ni l'échec : ici, l'approbation en dépend (on n'approuve pas sans voir). -->
  <div v-if="etat !== 'ok'" class="flex min-h-[260px] w-full items-center justify-center rounded-vignette" :class="etat === 'erreur' ? 'bg-dispo-presque-fond' : 'gabarit-photo motion-safe:animate-pulse'" :aria-busy="etat === 'chargement' ? 'true' : undefined">
    <div v-if="etat === 'erreur'" role="alert" class="flex flex-col items-center gap-3 px-4 py-6 text-center text-encre">
      <p class="m-0 text-base font-bold">La photo n'a pas pu être affichée.</p>
      <BaseButton variant="encre" size="sm" icon="recharger" @click="charger">Réessayer</BaseButton>
    </div>
    <span v-else class="sr-only">Chargement de la photo</span>
  </div>
  <!-- Boîte aux proportions exactes de l'image : les cadres en fractions 0..1 tombent juste. -->
  <div v-else class="relative mx-auto" :style="{ aspectRatio: `${largeur} / ${hauteur}`, width: `min(100%, calc(${hauteurMax} * ${largeur / hauteur}))` }">
    <img :src="url" :alt="alt" class="block h-full w-full rounded-vignette" draggable="false" />
    <slot :url="url" />
  </div>
</template>

<script setup>
import { onUnmounted, ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';

const props = defineProps({
  src: { type: String, required: true },
  alt: { type: String, default: '' },
  /** Hauteur CSS au plus, pour garder les boutons à portée sans défiler. */
  hauteurMax: { type: String, default: '56vh' },
});
/** `pret` : vrai quand l'image est visible, faux pendant un chargement ou après un échec. */
const emit = defineEmits(['pret']);

const etat = ref('chargement'); // chargement · ok · erreur
const url = ref('');
const largeur = ref(1);
const hauteur = ref(1);
let appel = 0;

async function charger() {
  appel += 1;
  const moi = appel;
  etat.value = 'chargement';
  emit('pret', false);
  liberer();
  let objet = '';
  try {
    const { data } = await axios.get(props.src, { responseType: 'blob', timeout: 60000 });
    if (moi !== appel) return;
    objet = URL.createObjectURL(data);
    const img = new Image();
    img.src = objet;
    await img.decode();
    if (moi !== appel) { URL.revokeObjectURL(objet); return; }
    largeur.value = img.naturalWidth;
    hauteur.value = img.naturalHeight;
    url.value = objet;
    etat.value = 'ok';
    emit('pret', true);
  } catch {
    if (objet) URL.revokeObjectURL(objet);
    if (moi === appel) etat.value = 'erreur';
  }
}

function liberer() {
  if (url.value) URL.revokeObjectURL(url.value);
  url.value = '';
}

watch(() => props.src, charger, { immediate: true });
onUnmounted(() => { appel += 1; liberer(); });
</script>
