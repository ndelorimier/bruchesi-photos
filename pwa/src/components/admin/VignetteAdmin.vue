<template>
  <!-- `AuthImg` télécharge la photo dès son montage (avec le jeton) : `loading="lazy"`
       seul n'y change rien. On ne la monte donc qu'à l'approche de l'écran. -->
  <div ref="cadre" class="gabarit-photo overflow-hidden rounded-vignette">
    <AuthImg v-if="proche" :src="`/api/photos/file/${photoId}/${variante}`" :alt="alt" loading="lazy" class="block h-full w-full object-cover" />
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import AuthImg from '../AuthImg.vue';

defineProps({
  photoId: { type: Number, required: true },
  /** thumb ou medium. */
  variante: { type: String, default: 'thumb' },
  alt: { type: String, default: '' },
});

const cadre = ref(null);
const proche = ref(false);
let observateur = null;

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') { proche.value = true; return; }
  observateur = new IntersectionObserver((entrees) => {
    if (!entrees.some((e) => e.isIntersecting)) return;
    proche.value = true;
    observateur.disconnect();
  }, { rootMargin: '400px' });
  observateur.observe(cadre.value);
});
onBeforeUnmount(() => observateur?.disconnect());
</script>
