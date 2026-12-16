<template>
  <div class="flex flex-col gap-3">
    <template v-if="!erreur">
      <div class="relative overflow-hidden rounded-vignette bg-encre">
        <video ref="video" autoplay playsinline muted class="block aspect-[4/3] w-full object-contain" aria-label="Aperçu de la caméra" @loadeddata="prete = true" />
        <p v-if="!prete" role="status" class="absolute inset-0 m-0 flex items-center justify-center px-4 text-center text-[15px] font-bold text-creme">Ouverture de la caméra…</p>
      </div>
      <div class="grid grid-cols-[1fr_auto] gap-2.5">
        <BaseButton variant="feu" size="lg" block icon="appareil-photo" class="!px-3" :disabled="!prete" @click="capturer">Prendre la photo</BaseButton>
        <BaseButton variant="fantome" size="lg" icon="recharger" icon-only :disabled="!prete" @click="changerCamera">
          {{ cote === 'user' ? 'Passer à la caméra arrière' : 'Passer à la caméra avant' }}
        </BaseButton>
      </div>
    </template>
    <div v-else role="alert" class="flex flex-col items-start gap-3 rounded-vignette bg-dispo-presque-fond px-4 py-3 text-[15px] font-bold leading-snug text-encre">
      <p class="m-0 flex items-start gap-2"><BaseIcon name="alerte" :size="20" class="text-feu-texte" /> <span>Caméra indisponible : permission refusée, ou caméra déjà utilisée par une autre application. Tu peux importer une photo ci-dessous.</span></p>
      <BaseButton variant="fantome" size="sm" icon="recharger" @click="ouvrir">Réessayer la caméra</BaseButton>
    </div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import BaseButton from './base/BaseButton.vue';
import BaseIcon from './base/BaseIcon.vue';

/** `captured` : Blob JPEG de la photo prise. */
const emit = defineEmits(['captured']);

const CLE_COTE = 'bruchesi_camera_cote'; // la station garde la caméra choisie d'un enfant à l'autre
const video = ref(null);
const erreur = ref(false);
const prete = ref(false);
const cote = ref(lireCote()); // user (avant) · environment (arrière)
let flux = null;
let appel = 0;

function lireCote() {
  try { return localStorage.getItem(CLE_COTE) === 'environment' ? 'environment' : 'user'; } catch { return 'user'; }
}

function fermer() {
  flux?.getTracks().forEach((t) => t.stop());
  flux = null;
}

async function ouvrir() {
  appel += 1;
  const moi = appel;
  fermer(); // certains téléphones n'ouvrent qu'une caméra à la fois
  prete.value = false;
  erreur.value = false;
  try {
    const nouveau = await navigator.mediaDevices.getUserMedia({ video: { facingMode: cote.value } });
    // Écran quitté pendant la demande de permission : ne pas laisser la caméra allumée.
    if (moi !== appel) { nouveau.getTracks().forEach((t) => t.stop()); return; }
    flux = nouveau;
    if (video.value) video.value.srcObject = flux;
  } catch {
    if (moi === appel) erreur.value = true;
  }
}

function changerCamera() {
  cote.value = cote.value === 'user' ? 'environment' : 'user';
  try { localStorage.setItem(CLE_COTE, cote.value); } catch { /* stockage bloqué */ }
  ouvrir();
}

function capturer() {
  const v = video.value;
  if (!flux || !v?.videoWidth) return;
  const canvas = document.createElement('canvas');
  canvas.width = v.videoWidth;
  canvas.height = v.videoHeight;
  canvas.getContext('2d').drawImage(v, 0, 0);
  canvas.toBlob((blob) => { if (blob) emit('captured', blob); }, 'image/jpeg', 0.92);
}

onMounted(ouvrir);
onUnmounted(() => { appel += 1; fermer(); });
</script>
