<template>
  <!-- Monté une seule fois dans App.vue. Affiche les demandes de `useConfirm()`. -->
  <ConfirmDialog
    v-if="affichee"
    :key="cle"
    v-model:open="ouverte"
    :title="affichee.title"
    :message="affichee.message || ''"
    :consequences="affichee.consequences || []"
    :confirm-label="affichee.confirmLabel"
    :cancel-label="affichee.cancelLabel || 'Annuler'"
    :destructive="!!affichee.destructive"
    @confirm="clore(true)"
    @cancel="clore(false)"
  />
</template>

<script setup>
import { nextTick, ref, shallowRef, watch } from 'vue';
import ConfirmDialog from './ConfirmDialog.vue';
import { demandeCourante, repondre } from '../../composables/useConfirm';

const affichee = shallowRef(null);
const ouverte = ref(false);
const cle = ref(0);

watch(
  demandeCourante,
  (demande) => {
    if (!demande) return;
    cle.value += 1;
    affichee.value = demande.options;
    ouverte.value = true;
  },
  { immediate: true },
);

async function clore(reponse) {
  ouverte.value = false;
  // La fenêtre se referme (et rend le focus) avant que l'appelant reprenne la main.
  await nextTick();
  repondre(reponse);
}
</script>
