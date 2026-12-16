<template>
  <li class="flex items-center gap-3 border-b border-encre/30 py-2.5">
    <img v-if="!sansApercu" :src="element.url" alt="" loading="lazy" decoding="async" class="h-14 w-14 shrink-0 rounded-vignette object-cover" @error="sansApercu = true" />
    <span v-else class="gabarit-photo flex h-14 w-14 shrink-0 items-center justify-center rounded-vignette"><BaseIcon name="photos" :size="22" /></span>

    <div class="min-w-0 flex-1">
      <p class="m-0 truncate text-[15px] font-bold">{{ element.nom }}</p>
      <template v-if="element.statut === 'envoi'">
        <div role="progressbar" :aria-label="`Envoi de ${element.nom}`" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="element.progression" class="mt-2 h-2 overflow-hidden rounded-pastille bg-sable">
          <div class="h-full bg-encre transition-[width] duration-200" :style="{ width: `${element.progression}%` }" />
        </div>
      </template>
      <p v-else class="m-0 flex items-start gap-1.5 text-sm leading-snug" :class="etat.classe">
        <BaseIcon v-if="etat.icone" :name="etat.icone" :size="16" stroke-width="2.4" class="mt-0.5" />
        <span>{{ etat.texte }}</span>
      </p>
    </div>

    <span v-if="element.statut === 'envoi'" class="text-sm font-extrabold" aria-hidden="true">{{ element.progression }} %</span>
    <BaseButton v-if="element.statut === 'echec'" variant="fantome" size="sm" class="!px-3.5" @click="$emit('reessayer')">
      Réessayer<span class="sr-only"> {{ element.nom }}</span>
    </BaseButton>
    <button
      v-if="['pret', 'attente', 'echec'].includes(element.statut)"
      type="button"
      class="-mr-2 flex h-cible w-cible shrink-0 cursor-pointer items-center justify-center rounded-pastille border-0 bg-transparent text-encre hover:bg-sable"
      @click="$emit('retirer')"
    >
      <BaseIcon name="fermer" :size="20" stroke-width="2.4" />
      <span class="sr-only">Retirer {{ element.nom }} de la liste</span>
    </button>
  </li>
</template>

<script setup>
import { computed, ref } from 'vue';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';

const props = defineProps({
  /** Élément de `fileEnvoi.js`. */
  element: { type: Object, required: true },
  enLigne: { type: Boolean, default: true },
});
defineEmits(['reessayer', 'retirer']);

// Format que le navigateur n'affiche pas (HEIC sur Chrome) : l'envoi reste possible.
const sansApercu = ref(false);

const etat = computed(() => {
  switch (props.element.statut) {
    case 'fait': return { texte: 'Envoyée, en attente d\'approbation', icone: 'coche', classe: 'font-bold text-dispo-ok-texte' };
    case 'echec': return { texte: `Échec : ${props.element.erreur}`, icone: 'alerte', classe: 'font-bold text-feu-texte' };
    case 'compression': return { texte: 'Préparation…', icone: '', classe: 'text-encre-60' };
    case 'attente': return { texte: props.enLigne ? 'En attente de son tour' : 'En attente du réseau', icone: 'horloge', classe: 'text-encre-60' };
    default: return { texte: 'Prête à envoyer', icone: '', classe: 'text-encre-60' };
  }
});
</script>
