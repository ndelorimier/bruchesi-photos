<template>
  <div class="flex flex-col gap-2 text-encre">
    <p class="m-0 text-[15px] leading-snug text-encre-60">
      <template v-if="etat.boites.length">
        {{ etat.boites.length > 1 ? `${etat.boites.length} visages détectés` : '1 visage détecté' }}. Touche un visage pour l'identifier.
      </template>
      <template v-else>Aucun visage détecté. Utilise « Ajouter un enfant ».</template>
    </p>
    <EtiqueteurVisages :photo="photo" :etat="etat" :campeurs="campeurs" hauteur-max="50vh" @change="annoncer" />
  </div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';
import EtiqueteurVisages from './equipe/EtiqueteurVisages.vue';
import { creerEtat, enfantsIdentifies } from './equipe/etiquettes';

const props = defineProps({
  photo: { type: Object, required: true },     // { id, semaineId, visages:[{id,xMin..,campeurId,campeur,similarity}], tags:[{campeurId,campeur}] }
  campeurs: { type: Array, default: () => [] },
});
/** `change` : ids des enfants identifiés (émis aussi au montage). */
const emit = defineEmits(['change']);

// Correction d'une photo déjà traitée : ce sont les étiquettes confirmées (`tags`) qui
// font foi. Un visage n'est attribué que si son enfant est étiqueté ; un enfant étiqueté
// sans visage va dans les ajouts à la main.
function depuisPhoto() {
  const tags = props.photo.tags || [];
  const ids = new Set(tags.map((t) => t.campeurId));
  const e = creerEtat(props.photo, (v) => ids.has(v.campeurId));
  for (const b of e.boites) b.similarity = null; // confirmé : le score n'a plus de sens ici
  const dansBoites = new Set(e.boites.map((b) => b.campeurId));
  e.extra = tags.filter((t) => !dansBoites.has(t.campeurId))
    .map((t) => ({ id: t.campeurId, prenom: t.campeur?.prenom || '', nom: t.campeur?.nom || '' }));
  return e;
}

const etat = ref(depuisPhoto());

function annoncer() { emit('change', enfantsIdentifies(etat.value).map((c) => c.id)); }

onMounted(annoncer);
watch(() => props.photo, () => { etat.value = depuisPhoto(); annoncer(); });
</script>
