<template>
  <div class="flex flex-col gap-7">
    <PageHeader class="!p-0" size="xl" eyebrow="Administration" title="Photos">
      Corrige une erreur : change la semaine d'une photo, les enfants nommés, ou supprime-la.
      <template #action>
        <BaseButton variant="fantome" size="sm" icon="recharger" :loading="loading" @click="charger()">Rafraîchir</BaseButton>
      </template>
    </PageHeader>

    <section aria-label="Filtres" class="grid gap-4 sm:grid-cols-3">
      <BaseSelect v-model="fSemaine" label="Semaine" :options="[{ value: '', label: 'Toutes les semaines' }, ...choixSemaines, { value: 'none', label: 'Sans semaine' }]" />
      <BaseSelect v-model="fStatut" label="Statut" :options="STATUTS" />
      <BaseSelect v-model="fAnalyse" label="Analyse des visages" :options="ANALYSES" />
    </section>

    <div v-if="loading && !photos.length" aria-busy="true" class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      <span class="sr-only" role="status">Chargement des photos</span>
      <Skeleton v-for="n in 10" :key="n" shape="photo" />
    </div>
    <ErrorState v-else-if="erreur && !photos.length" :message="erreur" :retrying="loading" @retry="charger()" />
    <EmptyState v-else-if="!photos.length" icon="photos" title="Aucune photo" :description="filtre ? 'Aucune photo ne correspond à ces filtres.' : 'Les photos envoyées par l\'équipe apparaîtront ici.'">
      <template v-if="filtre" #action><BaseButton variant="fantome" @click="effacerFiltres">Effacer les filtres</BaseButton></template>
    </EmptyState>

    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p class="m-0 text-[15px] text-encre-60" role="status">
          {{ photos.length < total ? `${photos.length} sur ${pluriel(total, 'photo')}` : pluriel(total, 'photo') }}
        </p>
        <BaseButton variant="lien" size="sm" @click="basculerTout">
          {{ toutChoisi ? 'Tout désélectionner' : photos.length < total ? `Sélectionner les ${photos.length} affichées` : 'Tout sélectionner' }}
        </BaseButton>
      </div>

      <ul class="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-5 p-0 sm:grid-cols-3 xl:grid-cols-5" :aria-busy="loading ? 'true' : undefined">
        <li v-for="p in photos" :key="p.id" class="flex min-w-0 flex-col gap-2">
          <button
            type="button"
            class="relative block w-full cursor-pointer rounded-vignette border-0 bg-transparent p-0"
            :aria-pressed="choix.has(p.id) ? 'true' : 'false'"
            :aria-label="decrire(p)"
            @click="basculer(p.id)"
          >
            <VignetteAdmin :photo-id="p.id" class="aspect-square w-full" />
            <span v-if="choix.has(p.id)" aria-hidden="true" class="pointer-events-none absolute inset-0 rounded-vignette border-[5px] border-encre" />
            <span
              aria-hidden="true"
              class="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-pastille border-filet border-encre text-encre"
              :class="choix.has(p.id) ? 'bg-feu' : 'bg-papier'"
            >
              <BaseIcon v-if="choix.has(p.id)" name="coche" :size="16" stroke-width="3" />
            </span>
          </button>
          <div class="flex items-start justify-between gap-1">
            <div class="min-w-0 flex-1 text-sm">
              <StatusBadge v-bind="STATUTS_PHOTO[p.statut]" />
              <p class="m-0 mt-1 truncate" :class="p.semaine ? 'text-encre-60' : 'font-bold text-feu-texte'">{{ p.semaine?.nom || 'Sans semaine' }}</p>
              <p class="m-0 truncate font-bold">{{ prenoms(p) || 'Aucun enfant nommé' }}</p>
              <p v-if="p.iaErreur" class="m-0 font-bold text-feu-texte">Analyse échouée</p>
            </div>
            <BaseButton variant="fantome" size="sm" icon="crayon" icon-only @click="ouvrir(p.id)">Corriger la {{ decrire(p).replace('Photo', 'photo') }}</BaseButton>
          </div>
        </li>
      </ul>

      <div v-if="photos.length < total" class="flex flex-col items-center gap-3">
        <p v-if="erreur" role="alert" class="m-0 font-bold text-feu-texte">{{ erreur }}</p>
        <BaseButton variant="fantome" :loading="loading" @click="chargerPlus">Charger plus de photos</BaseButton>
      </div>
    </template>

    <!-- Actions sur la sélection, au-dessus de la barre du bas. -->
    <section
      v-if="choix.size"
      aria-label="Actions sur la sélection"
      class="barre-selection sur-encre sticky z-20 flex flex-col gap-3 rounded-bloc bg-encre p-4 text-creme xl:flex-row xl:items-center"
    >
      <p class="m-0 flex-1 font-extrabold" role="status">{{ pluriel(choix.size, 'photo sélectionnée', 'photos sélectionnées') }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <BaseSelect v-model="cible" class="min-w-[190px]" label="Réassigner à la semaine" hide-label placeholder="Réassigner à" :options="choixSemaines" :disabled="!!enCours" on-dark />
        <BaseButton variant="clair" on-dark :disabled="!cible || !!enCours" :loading="enCours === 'semaine'" @click="reassigner">Réassigner</BaseButton>
        <BaseButton variant="danger" on-dark icon="corbeille" :disabled="!!enCours" :loading="enCours === 'suppression'" @click="supprimerPhotos(selection)">Supprimer</BaseButton>
        <BaseButton variant="lien" on-dark size="sm" class="!px-2" :disabled="!!enCours" @click="vider">Annuler</BaseButton>
      </div>
    </section>

    <PanneauPhoto v-model:open="photoOuverte" :photo-id="photoId" :supprimer-photos="supprimerPhotos" @modifiee="majEtiquettes" />
  </div>
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from 'axios';
import BaseButton from '../../components/base/BaseButton.vue';
import BaseIcon from '../../components/base/BaseIcon.vue';
import BaseSelect from '../../components/base/BaseSelect.vue';
import EmptyState from '../../components/base/EmptyState.vue';
import ErrorState from '../../components/base/ErrorState.vue';
import PageHeader from '../../components/base/PageHeader.vue';
import Skeleton from '../../components/base/Skeleton.vue';
import StatusBadge from '../../components/base/StatusBadge.vue';
import PanneauPhoto from '../../components/admin/PanneauPhoto.vue';
import VignetteAdmin from '../../components/admin/VignetteAdmin.vue';
import { STATUTS_PHOTO, jourHeure, pluriel } from '../../components/admin/formats';
import { messageErreur, useAsync } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';

const STATUTS = [
  { value: '', label: 'Tous les statuts' },
  { value: 'PENDING', label: 'En attente' },
  { value: 'APPROVED', label: 'Approuvées' },
  { value: 'REJECTED', label: 'Rejetées' },
];
const ANALYSES = [{ value: '', label: 'Toutes' }, { value: '1', label: 'Analyse échouée' }];
const LIMITE = 100;
const LOT_MAX = 500; // plafond d'ids par requête, côté API

const route = useRoute();
const router = useRouter();
const toast = useToast();
const confirmer = useConfirm();
const compterSignalements = inject('compterSignalements', () => {});

const { data: semaines } = useAsync(() => axios.get('/api/admin/semaines').then((r) => r.data), {
  initialData: [],
  onError: (err) => toast.error(messageErreur(err, "Les semaines n'ont pas pu être chargées. Recharge la page.")),
});
const choixSemaines = computed(() => semaines.value.map((s) => ({ value: String(s.id), label: s.nom })));

// --- Filtres : l'adresse fait foi (liens du tableau de bord, bouton Retour) ---
const filtreUrl = (cle) => computed({
  get: () => String(route.query[cle] || ''),
  set: (v) => router.replace({ query: { ...route.query, [cle]: v || undefined } }),
});
const fSemaine = filtreUrl('semaineId');
const fStatut = filtreUrl('statut');
const fAnalyse = filtreUrl('iaErreur');
const filtre = computed(() => !!(fSemaine.value || fStatut.value || fAnalyse.value));
const effacerFiltres = () => router.replace({ query: {} });

// --- Liste ---
const photos = ref([]);
const total = ref(0);
const loading = ref(false);
const erreur = ref('');
let page = 1;
let appel = 0;

async function lire(p) {
  const n = ++appel;
  loading.value = true;
  erreur.value = '';
  try {
    const params = { page: p, limite: LIMITE };
    if (fSemaine.value) params.semaineId = fSemaine.value;
    if (fStatut.value) params.statut = fStatut.value;
    if (fAnalyse.value) params.iaErreur = 1;
    const { data } = await axios.get('/api/admin/photos', { params });
    if (n !== appel) return;
    // Des photos envoyées entre deux pages décalent la liste : pas de doublon.
    const deja = new Set(p === 1 ? [] : photos.value.map((x) => x.id));
    photos.value = p === 1 ? data.photos : [...photos.value, ...data.photos.filter((x) => !deja.has(x.id))];
    total.value = data.page >= data.pages ? photos.value.length : data.total;
    page = p;
  } catch (err) {
    if (n === appel) erreur.value = messageErreur(err, "Les photos n'ont pas pu être chargées. Réessaie.");
  } finally {
    if (n === appel) loading.value = false;
  }
}
function charger() {
  vider();
  return lire(1);
}
const chargerPlus = () => lire(page + 1);

watch([fSemaine, fStatut, fAnalyse], () => {
  if (route.path.replace(/\/$/, '') !== '/admin/photos') return; // on quitte l'écran
  photos.value = [];
  charger();
});

const prenoms = (p) => p.tags.map((t) => t.campeur.prenom).join(', ');
const decrire = (p) => `Photo du ${jourHeure(p.uploadedAt)}${p.tags.length ? ` : ${prenoms(p)}` : ''}`;

// --- Sélection ---
const choix = ref(new Set());
const cible = ref('');
const enCours = ref(''); // '' | 'semaine' | 'suppression'
const selection = computed(() => photos.value.filter((p) => choix.value.has(p.id)));
const toutChoisi = computed(() => photos.value.length > 0 && choix.value.size === photos.value.length);

function basculer(id) {
  const s = new Set(choix.value);
  if (!s.delete(id)) s.add(id);
  choix.value = s;
}
function basculerTout() {
  choix.value = toutChoisi.value ? new Set() : new Set(photos.value.map((p) => p.id));
}
function vider() { choix.value = new Set(); cible.value = ''; }

const compter = (liste, statut) => liste.filter((p) => p.statut === statut).length;
function* lots(ids) { for (let i = 0; i < ids.length; i += LOT_MAX) yield ids.slice(i, i + LOT_MAX); }

async function reassigner() {
  const liste = selection.value;
  const semaineId = Number(cible.value);
  const nom = semaines.value.find((s) => s.id === semaineId)?.nom;
  const attente = compter(liste, 'PENDING');
  const oui = await confirmer({
    title: `Réassigner ${pluriel(liste.length, 'photo')} à « ${nom} » ?`,
    confirmLabel: 'Réassigner',
    consequences: [
      ...(attente ? [`${pluriel(attente, 'photo')} en attente : les noms proposés par la reconnaissance sont effacés, puis l'analyse reprend avec les visages de cette semaine.`] : []),
      ...(liste.length > attente ? ['Les photos déjà approuvées ou rejetées gardent leurs enfants nommés.'] : []),
      'Tu pourras les réassigner de nouveau au besoin.',
    ],
  });
  if (!oui) return;
  enCours.value = 'semaine';
  let faites = 0, reanalysees = 0;
  try {
    for (const ids of lots(liste.map((p) => p.id))) {
      const { data } = await axios.post('/api/admin/photos/reassign', { ids, semaineId });
      faites += data.reassignees;
      reanalysees += data.retraitees;
    }
    toast.success(`${pluriel(faites, 'photo réassignée', 'photos réassignées')}${reanalysees ? `, dont ${reanalysees} à réanalyser` : ''}.`);
    await charger();
  } catch (err) {
    toast.error(`${messageErreur(err, 'La réassignation a échoué.')}${faites ? ` ${pluriel(faites, 'photo')} déjà faites.` : ''}`);
    if (faites) await charger();
  } finally {
    enCours.value = '';
  }
}

/** Confirme puis supprime des photos (sélection, ou photo ouverte). Rend `true` si c'est fait. */
async function supprimerPhotos(liste) {
  const approuvees = compter(liste, 'APPROVED');
  const plusieurs = liste.length > 1;
  const oui = await confirmer({
    title: plusieurs ? `Supprimer ${liste.length} photos ?` : 'Supprimer cette photo ?',
    confirmLabel: plusieurs ? `Supprimer ${liste.length} photos` : 'Supprimer la photo',
    destructive: true,
    consequences: [
      ...(approuvees ? [plusieurs
        ? `${pluriel(approuvees, 'photo approuvée disparaîtra', 'photos approuvées disparaîtront')} des galeries des parents.`
        : 'Elle disparaîtra de la galerie des parents.'] : []),
      'Les fichiers, les enfants nommés, les notifications et les signalements liés sont effacés.',
      'La suppression est irréversible.',
    ],
  });
  if (!oui) return false;
  enCours.value = 'suppression';
  let faites = 0;
  try {
    for (const ids of lots(liste.map((p) => p.id))) {
      faites += (await axios.post('/api/admin/photos/delete', { ids })).data.supprimees;
    }
    toast.success(`${pluriel(faites, 'photo supprimée', 'photos supprimées')}.`);
    return true;
  } catch (err) {
    toast.error(`${messageErreur(err, 'La suppression a échoué.')}${faites ? ` ${pluriel(faites, 'photo')} déjà supprimées.` : ''}`);
    return false;
  } finally {
    enCours.value = '';
    if (faites) {
      compterSignalements();
      charger();
    }
  }
}

// --- Correction d'une photo ; ?photo=12 l'ouvre directement (lien des signalements) ---
const photoOuverte = ref(false);
const photoId = ref(null);
function ouvrir(id) { photoId.value = id; photoOuverte.value = true; }
watch(() => route.query.photo, (id) => { if (Number(id) > 0) ouvrir(Number(id)); }, { immediate: true });
watch(photoOuverte, (v) => {
  if (!v && route.query.photo) router.replace({ query: { ...route.query, photo: undefined } });
});
function majEtiquettes({ id, tags }) {
  photos.value = photos.value.map((p) => (p.id === id ? { ...p, tags } : p));
}

charger();
</script>

<style scoped>
.barre-selection { bottom: calc(var(--nav-haut, 0px) + 12px); }
</style>
