<template>
  <!-- Ordinateur et tablette : vrai tableau. -->
  <div v-if="large" class="relative overflow-x-auto">
    <table class="w-full border-collapse text-left text-base" :aria-busy="busy ? 'true' : undefined">
      <caption class="sr-only">{{ legende }}</caption>
      <thead>
        <tr class="border-b-filet border-encre">
          <th
            v-for="c in colonnes"
            :key="c.cle"
            scope="col"
            class="px-3 py-3 text-etiquette font-bold uppercase tracking-etiquette text-encre first:pl-0 last:pr-0"
          >
            <span :class="c.cle === 'actions' ? 'sr-only' : ''">{{ c.label }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="ligne in lignes" :key="ligne[cle]" class="border-b border-encre/30 last:border-b-0">
          <component
            :is="i === 0 ? 'th' : 'td'"
            v-for="(c, i) in colonnes"
            :key="c.cle"
            :scope="i === 0 ? 'row' : undefined"
            class="px-3 py-3 align-middle font-medium tabular-nums first:pl-0 last:pr-0"
            :class="c.cle === 'actions' ? 'w-px' : ''"
          >
            <slot :name="c.cle" :ligne="ligne">{{ ligne[c.cle] }}</slot>
          </component>
        </tr>
      </tbody>
    </table>
  </div>

  <!-- Téléphone : une carte par ligne. La première colonne sert de titre. -->
  <ul v-else class="m-0 flex list-none flex-col gap-3 p-0" :aria-label="legende" :aria-busy="busy ? 'true' : undefined">
    <BaseCard v-for="ligne in lignes" :key="ligne[cle]" as="li" padding="sm">
      <slot :name="colonnes[0].cle" :ligne="ligne">{{ ligne[colonnes[0].cle] }}</slot>
      <dl class="m-0 mt-3 flex flex-col gap-2">
        <div v-for="c in details" :key="c.cle" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <dt class="text-[15px] text-encre-60">{{ c.label }}</dt>
          <dd class="m-0 min-w-0 text-[15px] font-bold tabular-nums">
            <slot :name="c.cle" :ligne="ligne">{{ ligne[c.cle] }}</slot>
          </dd>
        </div>
      </dl>
      <div v-if="avecActions" class="mt-3 border-t border-encre/30 pt-3">
        <slot name="actions" :ligne="ligne" />
      </div>
    </BaseCard>
  </ul>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import BaseCard from '../base/BaseCard.vue';

const props = defineProps({
  /** Nom accessible du tableau. */
  legende: { type: String, required: true },
  /** `[{ cle, label }]`. Chaque `cle` est aussi un emplacement (`{ ligne }`). `actions` : libellé masqué. */
  colonnes: { type: Array, required: true },
  lignes: { type: Array, required: true },
  /** Champ identifiant d'une ligne. */
  cle: { type: String, default: 'id' },
  busy: { type: Boolean, default: false },
});

const details = computed(() => props.colonnes.slice(1).filter((c) => c.cle !== 'actions'));
const avecActions = computed(() => props.colonnes.some((c) => c.cle === 'actions'));

// Une seule des deux versions est rendue : rien n'est lu en double.
const requete = window.matchMedia('(min-width: 768px)');
const large = ref(requete.matches);
const suivre = (e) => { large.value = e.matches; };
requete.addEventListener('change', suivre);
onBeforeUnmount(() => requete.removeEventListener('change', suivre));
</script>
