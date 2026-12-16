<template>
  <div class="min-h-screen bg-creme text-encre">
    <ParentHeader>
      <template #action>
        <router-link
          to="/alertes"
          :aria-label="nbNouvelles ? `Alertes, ${compter(nbNouvelles, 'nouvelle photo', 'nouvelles photos')}` : 'Alertes'"
          class="relative flex h-cible w-cible items-center justify-center rounded-pastille text-encre hover:bg-sable"
        >
          <BaseIcon name="cloche" />
          <span
            v-if="nbNouvelles" aria-hidden="true"
            class="absolute right-0 top-0.5 min-w-5 rounded-pastille bg-feu px-1.5 text-center text-etiquette font-extrabold leading-5"
          >{{ nbNouvelles > 99 ? '99+' : nbNouvelles }}</span>
        </router-link>
      </template>
    </ParentHeader>

    <main class="mx-auto max-w-5xl">
      <PageHeader :eyebrow="surtitre" :title="titre" size="lg">
        <template v-if="filtres.length" #default>
          <div role="group" aria-label="Choisir un enfant" class="flex flex-wrap gap-2">
            <button
              v-for="f in filtres" :key="f.cle" type="button" :aria-pressed="f.cle === filtre ? 'true' : 'false'"
              class="inline-flex min-h-cible cursor-pointer items-center rounded-pastille border-filet border-encre px-5 text-[15px] font-bold transition-colors"
              :class="f.cle === filtre ? 'bg-encre text-creme' : 'bg-transparent text-encre hover:bg-sable'"
              @click="filtre = f.cle"
            >
              {{ f.nom }} · {{ f.nombre }}<span class="sr-only"> {{ f.nombre > 1 ? 'photos' : 'photo' }}</span>
            </button>
          </div>
        </template>
      </PageHeader>

      <!-- Chargement -->
      <div v-if="loading" aria-busy="true" class="px-6">
        <p class="sr-only" role="status">Chargement des photos</p>
        <Skeleton shape="block" height="108" />
        <div class="mt-7 grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-6">
          <Skeleton v-for="i in 12" :key="i" shape="photo" />
        </div>
      </div>

      <!-- Erreur -->
      <div v-else-if="error" class="px-6">
        <ErrorState
          title="Impossible de charger les photos"
          message="Vérifiez votre connexion internet, puis réessayez."
          @retry="retry"
        />
      </div>

      <!-- Vide : on dit pourquoi, et quoi faire -->
      <EmptyState v-else-if="!photos.length" icon="photos" title="Aucune photo pour l'instant" :description="vide.texte">
        <template v-if="vide.action" #action>
          <BaseButton variant="feu" to="/profil">{{ vide.action }}</BaseButton>
        </template>
      </EmptyState>

      <template v-else>
        <BaseCard tone="ciel" class="mx-6">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p class="m-0 text-[15px] font-bold leading-snug">
              <template v-if="nbNouvelles">
                {{ compter(nbNouvelles, 'nouvelle photo', 'nouvelles photos') }}
                <span class="font-medium">depuis votre dernière visite</span>
              </template>
              <template v-else>
                {{ compter(photos.length, 'photo', 'photos') }}
                <span class="font-medium">dans votre album</span>
              </template>
            </p>
            <BaseButton size="sm" icon="telecharger" :loading="zipBusy" loading-label="Préparation du téléchargement" @click="downloadZip">
              {{ filtre ? `Télécharger tout l'album (${photos.length})` : 'Tout télécharger' }}
            </BaseButton>
          </div>
        </BaseCard>

        <EmptyState
          v-if="!visibles.length" icon="photos" :title="`Pas encore de photo ${deQui(filtreActif?.nom || '')}`"
          description="Elle apparaîtra ici dès que l'équipe du camp l'aura approuvée."
        />

        <section v-for="(jour, j) in jours" :key="jour.cle" class="px-6 pt-7" :aria-label="jour.titre">
          <div class="titre-section mb-3">
            <h2 class="m-0">{{ jour.titre }}</h2>
            <span class="shrink-0 text-sm font-bold tracking-normal text-encre-60">{{ compter(jour.elements.length, 'photo', 'photos') }}</span>
          </div>
          <ul class="m-0 grid list-none grid-cols-3 gap-1.5 p-0 sm:grid-cols-4 md:grid-cols-6">
            <li
              v-for="(p, i) in jour.elements" :key="p.id"
              :class="enGrand(jour, j, i) ? 'col-span-2 row-span-2' : ''"
            >
              <PhotoCard
                :photo="p" :nouvelle="estNouvelle(p)" :grande="enGrand(jour, j, i)"
                :afficher-noms="filtres.length > 0 && !filtre" @click="ouvrir(p)"
              />
            </li>
          </ul>
        </section>

        <p v-if="visibles.length" class="m-0 px-6 pb-7 pt-5 text-sm text-encre-60">
          Les photos sont classées selon le jour où l'équipe du camp les a publiées.
        </p>
      </template>
    </main>

    <!-- Visionneuse plein écran -->
    <PhotoLightbox v-if="lightboxIndex !== null" :photos="visibles" :start-index="lightboxIndex"
      @close="lightboxIndex = null" />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import axios from 'axios';
import BaseButton from '../components/base/BaseButton.vue';
import BaseCard from '../components/base/BaseCard.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import EmptyState from '../components/base/EmptyState.vue';
import ErrorState from '../components/base/ErrorState.vue';
import PageHeader from '../components/base/PageHeader.vue';
import Skeleton from '../components/base/Skeleton.vue';
import PhotoCard from '../components/PhotoCard.vue';
import PhotoLightbox from '../components/PhotoLightbox.vue';
import ParentHeader from '../components/ParentHeader.vue';
import { useAsync } from '../composables/useAsync';
import { useToast } from '../composables/useToast';
import { useDerniereVisite } from '../components/parents/useDerniereVisite';
import { datePhoto, deQui, enumerer, grouperParJour, periodeSemaine } from '../components/parents/texte';

const toast = useToast();
const { noterVisite, estNouvelle } = useDerniereVisite();
const zipBusy = ref(false);
const lightboxIndex = ref(null);

const { data, loading, error, retry } = useAsync(async () => {
  const [photosRes, meRes] = await Promise.all([
    axios.get('/api/parents/photos'),
    axios.get('/api/parents/me'),
  ]);
  noterVisite(photosRes.data);
  return { photos: photosRes.data, me: meRes.data };
}, { initialData: { photos: [], me: [] } });

const photos = computed(() => data.value.photos);
const lignes = computed(() => data.value.me);
const compter = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

// ————— Enfants et filtre —————
// Un enfant inscrit à deux semaines a deux fiches au camp : on le reconnaît à son nom complet.
const cleEnfant = (c) => `${c.prenom} ${c.nom}`.trim().toLowerCase();
const enfants = computed(() => {
  const parNom = new Map();
  for (const { campeur } of lignes.value) {
    if (campeur && !parNom.has(cleEnfant(campeur))) parNom.set(cleEnfant(campeur), campeur.prenom);
  }
  return [...parNom].map(([cle, nom]) => ({ cle, nom }));
});
const filtre = ref(''); // '' = tous les enfants
const photosDe = (cle) => photos.value.filter((p) => (p.tags || []).some((t) => t.campeur && cleEnfant(t.campeur) === cle));
const filtres = computed(() => {
  if (enfants.value.length < 2 || !photos.value.length) return [];
  return [
    { cle: '', nom: 'Tous', nombre: photos.value.length },
    ...enfants.value.map((e) => ({ ...e, nombre: photosDe(e.cle).length })),
  ];
});
const filtreActif = computed(() => enfants.value.find((e) => e.cle === filtre.value));
const visibles = computed(() => (filtre.value ? photosDe(filtre.value) : photos.value));
const jours = computed(() => grouperParJour(visibles.value, datePhoto));
const nbNouvelles = computed(() => photos.value.filter(estNouvelle).length);

// La photo la plus récente est mise en avant si le jour en compte assez pour remplir la grille.
const enGrand = (jour, j, i) => j === 0 && i === 0 && jour.elements.length >= 3;

// ————— En-tête —————
const titre = computed(() => {
  if (filtreActif.value) return `Les photos ${deQui(filtreActif.value.nom)}`;
  const noms = enfants.value.map((e) => e.nom);
  if (!noms.length) return 'Les photos du camp';
  return noms.length > 2 ? 'Les photos de vos enfants' : `Les photos ${deQui(enumerer(noms))}`;
});
const surtitre = computed(() => {
  const semaines = new Map();
  for (const { campeur } of lignes.value) {
    if (!campeur?.semaine || (filtre.value && cleEnfant(campeur) !== filtre.value)) continue;
    semaines.set(campeur.semaine.nom, campeur.semaine);
  }
  const liste = [...semaines.values()];
  if (liste.length === 1) return [liste[0].nom, periodeSemaine(liste[0])].filter(Boolean).join(' · ');
  return liste.map((s) => s.nom).join(', ') || 'Bruchési Photos';
});

// ————— État vide —————
const vide = computed(() => {
  if (!lignes.value.length) {
    return { texte: 'Aucun enfant n\'est encore rattaché à votre compte. Écrivez au camp pour que l\'équipe corrige votre dossier.' };
  }
  if (lignes.value.some((p) => !p.consentementBiometrie)) {
    return {
      texte: 'Les photos arrivent dès que l\'équipe du camp les a approuvées. La reconnaissance faciale n\'est pas autorisée : l\'équipe identifie votre enfant à la main, ce qui peut prendre plus de temps.',
      action: 'Voir mes autorisations',
    };
  }
  if (lignes.value.some((p) => p.campeur && !p.campeur.faceProfiles?.length)) {
    return {
      texte: 'Les photos arrivent dès que l\'équipe du camp les a approuvées. Une photo de référence nous aiderait à reconnaître votre enfant plus vite.',
      action: 'Ajouter une photo de référence',
    };
  }
  return { texte: 'Les photos de votre enfant apparaîtront ici dès que l\'équipe du camp les aura approuvées. Si vous avez activé les notifications, vous serez prévenu.' };
});

function ouvrir(photo) {
  const i = visibles.value.indexOf(photo);
  if (i !== -1) lightboxIndex.value = i;
}

async function downloadZip() {
  zipBusy.value = true;
  try {
    const res = await axios.get('/api/parents/photos/download', { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bruchesi-photos.zip';
    a.click();
    // Révocation différée : Safari lit l'URL blob APRÈS le click ; la révoquer
    // tout de suite fait avorter le téléchargement.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    toast.error('Le téléchargement n\'a pas fonctionné. Vérifiez votre connexion, puis réessayez.');
  } finally {
    zipBusy.value = false;
  }
}
</script>
