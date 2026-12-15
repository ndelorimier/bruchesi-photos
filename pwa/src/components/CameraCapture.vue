<template>
  <div class="space-y-3">
    <video v-show="!camError" ref="video" autoplay playsinline class="w-full rounded-lg bg-gray-100 aspect-video" />
    <p v-if="camError" class="text-sm text-amber-600 text-center bg-amber-50 border border-amber-200 rounded-lg py-3 px-3">
      {{ camError }}
    </p>
    <button
      @click="capture"
      :disabled="!!camError"
      class="w-full bg-brand-500 hover:bg-brand-600 text-white disabled:opacity-40 rounded-lg py-3 font-semibold"
    >
      📸 Prendre la photo
    </button>
    <canvas ref="canvas" class="hidden" />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue';

const emit = defineEmits(['captured']);
const video = ref(null);
const canvas = ref(null);
const camError = ref('');
let stream = null;

onMounted(async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
    if (video.value) video.value.srcObject = stream;
  } catch {
    camError.value = "Caméra indisponible (permission refusée, ou déjà utilisée par une autre app). Utilisez « Importer une photo » ci-dessous.";
  }
});

onUnmounted(() => stream?.getTracks().forEach(t => t.stop()));

function capture() {
  if (!stream || !video.value) return;
  canvas.value.width = video.value.videoWidth;
  canvas.value.height = video.value.videoHeight;
  canvas.value.getContext('2d').drawImage(video.value, 0, 0);
  canvas.value.toBlob(blob => emit('captured', blob), 'image/jpeg', 0.92);
}
</script>
