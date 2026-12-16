<template>
  <div class="flex flex-col gap-3">
    <ImagePhoto
      :src="`/api/photos/file/${photo.id}/medium`"
      :alt="texteAlternatif"
      :hauteur-max="hauteurMax"
      @pret="(v) => emit('pret', v)"
    >
      <template #default="{ url }">
        <button
          v-for="(b, i) in etat.boites"
          :key="b.id"
          type="button"
          :aria-label="nomAccessible(b, i)"
          class="absolute cursor-pointer rounded-vignette p-0 before:absolute before:left-1/2 before:top-1/2 before:h-full before:min-h-cible before:w-full before:min-w-cible before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']"
          :class="b.campeurId ? 'border-[3px] border-dispo-ok-texte bg-transparent' : 'border-[3px] border-dashed border-encre bg-feu/20'"
          :style="style(b)"
          @click="ouvrir(b, url)"
        >
          <span
            class="pointer-events-none absolute z-10 whitespace-nowrap rounded-pastille px-2.5 py-0.5 text-etiquette font-extrabold"
            :class="[
              b.campeurId ? 'bg-dispo-ok-texte text-papier' : 'bg-feu text-encre',
              b.yMax > 0.9 ? 'bottom-full mb-1' : 'top-full mt-1',
              (b.xMin + b.xMax) / 2 > 0.6 ? '-right-[3px]' : '-left-[3px]',
            ]"
          >
            {{ b.campeurId ? b.prenom + (b.similarity ? ` · ${Math.round(b.similarity * 100)} %` : '') : 'Qui est-ce ?' }}
          </span>
        </button>
      </template>
    </ImagePhoto>

    <!-- Enfants identifiés. La pastille entière retire l'enfant : cible de 44 px. -->
    <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Enfants identifiés">
      <button
        v-for="c in identifies"
        :key="c.id"
        type="button"
        class="inline-flex min-h-cible cursor-pointer items-center gap-2 rounded-pastille border-0 bg-dispo-ok-fond pl-4 pr-3 text-sm font-bold text-dispo-ok-texte"
        @click="retirer(c.id)"
      >
        <span class="sr-only">Retirer </span>{{ c.prenom }} {{ c.nom }}
        <BaseIcon name="fermer" :size="16" stroke-width="2.6" />
      </button>
      <BaseButton variant="fantome" size="sm" icon="plus" @click="ouvrir('extra')">Ajouter un enfant</BaseButton>
    </div>

    <BaseModal v-model:open="ouverte" position="bas" :title="cible === 'extra' ? 'Ajouter un enfant' : 'Qui est ce visage ?'" :description="cible === 'extra' ? 'Pour un enfant dont le visage n\'a pas été détecté.' : ''">
      <div class="flex min-h-[46vh] flex-col gap-4">
        <div class="flex items-end gap-4">
          <!-- Gros plan du visage, tiré de l'image déjà chargée. -->
          <div v-if="cible && cible !== 'extra' && urlImage" class="relative h-24 w-24 shrink-0 overflow-hidden rounded-vignette bg-sable">
            <img :src="urlImage" alt="" class="absolute left-1/2 top-1/2 h-auto max-w-none" :style="stylePlan" />
          </div>
          <div class="min-w-0 flex-1">
            <BaseField
              v-model="recherche"
              label="Nom du campeur"
              type="search"
              autocomplete="off"
              enterkeyhint="search"
              data-autofocus
            />
          </div>
        </div>
        <ul v-if="trouves.length" class="m-0 flex list-none flex-col gap-2 p-0">
          <li v-for="c in trouves" :key="c.id">
            <button type="button" class="flex min-h-champ w-full cursor-pointer items-center justify-between gap-3 rounded-champ border-filet border-encre bg-transparent px-4 py-2 text-left text-base font-bold text-encre hover:bg-sable" @click="assigner(c)">
              <span>{{ c.prenom }} {{ c.nom }}</span>
              <span class="text-sm font-medium text-encre-60">{{ c.semaine?.nom }}</span>
            </button>
          </li>
        </ul>
        <p class="m-0 text-[15px] text-encre-60" role="status">
          <template v-if="recherche.trim() && !trouves.length">Aucun campeur trouvé{{ photo.semaineId ? ' pour cette semaine' : '' }}.</template>
          <template v-else-if="!recherche.trim()">Tape les premières lettres du prénom ou du nom.</template>
        </p>
        <BaseButton v-if="cible && cible !== 'extra' && cible.campeurId" variant="fantome" icon="fermer" class="self-start" @click="detacher">
          Ce n'est pas {{ cible.prenom }}
        </BaseButton>
      </div>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import BaseButton from '../base/BaseButton.vue';
import BaseField from '../base/BaseField.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseModal from '../base/BaseModal.vue';
import ImagePhoto from './ImagePhoto.vue';
import { chercherCampeurs, enfantsIdentifies, retirerEnfant } from './etiquettes';

const props = defineProps({
  photo: { type: Object, required: true }, // { id, semaineId }
  /** État réactif créé par `creerEtat` ; modifié sur place (il survit au changement de photo). */
  etat: { type: Object, required: true },
  campeurs: { type: Array, default: () => [] },
  hauteurMax: { type: String, default: '56vh' },
});
const emit = defineEmits(['change', 'pret']);

const ouverte = ref(false);
const cible = ref(null); // une boîte, ou 'extra'
const urlImage = ref('');
const recherche = ref('');

const identifies = computed(() => enfantsIdentifies(props.etat));
const trouves = computed(() => chercherCampeurs(props.campeurs, recherche.value, props.photo.semaineId, props.etat));
const texteAlternatif = computed(() => {
  const noms = identifies.value.map((c) => c.prenom);
  return noms.length ? `Photo avec ${noms.join(', ')}` : 'Photo, aucun enfant identifié';
});

const pc = (v) => `${v * 100}%`;
const style = (b) => ({ left: pc(b.xMin), top: pc(b.yMin), width: pc(b.xMax - b.xMin), height: pc(b.yMax - b.yMin) });

const stylePlan = computed(() => {
  const b = cible.value;
  if (!b || b === 'extra') return {};
  const largeur = Math.max(0.01, b.xMax - b.xMin);
  return {
    width: pc(0.6 / largeur), // le visage occupe 60 % de la largeur du gros plan
    transform: `translate(${-((b.xMin + b.xMax) / 2) * 100}%, ${-((b.yMin + b.yMax) / 2) * 100}%)`,
  };
});

function nomAccessible(b, i) {
  if (!b.campeurId) return `Visage ${i + 1}, à nommer`;
  const sur = b.similarity ? `, ${Math.round(b.similarity * 100)} %` : '';
  return `Visage ${i + 1}, ${b.prenom} ${b.nom}${sur}. Corriger`;
}

function ouvrir(quoi, url = '') {
  cible.value = quoi;
  urlImage.value = url;
  recherche.value = '';
  ouverte.value = true;
}

function assigner(c) {
  const b = cible.value;
  if (b === 'extra') {
    if (!props.etat.extra.some((x) => x.id === c.id)) props.etat.extra.push({ id: c.id, prenom: c.prenom, nom: c.nom });
  } else if (b) {
    Object.assign(b, { campeurId: c.id, prenom: c.prenom, nom: c.nom, similarity: null });
  }
  ouverte.value = false;
  emit('change');
}

function detacher() {
  Object.assign(cible.value, { campeurId: null, prenom: '', nom: '', similarity: null });
  ouverte.value = false;
  emit('change');
}

function retirer(id) {
  retirerEnfant(props.etat, id);
  emit('change');
}

watch(() => props.photo.id, () => { ouverte.value = false; });
</script>
