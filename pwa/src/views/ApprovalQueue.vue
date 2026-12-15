<template>
  <div class="text-encre">
    <PageHeader variant="encre" :eyebrow="surtitre" :title="titre">
      <template v-if="photos.length" #default>
        {{ nbPretes }} avec un enfant identifié<template v-if="photos.length - nbPretes"> · {{ photos.length - nbPretes }} sans enfant</template>
      </template>
      <template v-if="nbPretes" #action>
        <BaseButton variant="clair" size="sm" on-dark :loading="lotEnCours" loading-label="Approbation en cours" @click="approuverLot">
          {{ nbPretes > 1 ? `Approuver les ${nbPretes}` : 'Approuver la photo prête' }}
        </BaseButton>
      </template>
    </PageHeader>

    <div class="mx-auto max-w-3xl px-4 pt-4">
      <div v-if="loading && !photos.length" aria-busy="true" class="flex flex-col gap-4">
        <span class="sr-only" role="status">Chargement des photos à approuver</span>
        <Skeleton shape="block" ratio="4 / 3" />
        <Skeleton :lines="2" />
      </div>
      <ErrorState
        v-else-if="error && !photos.length"
        :message="error.response?.status === 403 ? 'Ton compte ne permet pas d\'approuver des photos. Demande ce droit à l\'administration.' : errorMessage"
        :retry="error.response?.status !== 403"
        :retrying="loading"
        @retry="retry"
      >
        <template v-if="error.response?.status === 403" #action><BaseButton size="sm" icon="envoyer" to="/upload">Envoyer des photos</BaseButton></template>
      </ErrorState>
      <EmptyState
        v-else-if="!photos.length"
        icon="valider"
        :title="traitees ? 'Tout est traité, bravo !' : 'Aucune photo en attente'"
        :description="traitees ? 'Les parents voient les photos approuvées de leur enfant.' : 'Les prochaines photos envoyées par l\'équipe arriveront ici.'"
      >
        <template #action>
          <BaseButton variant="fantome" icon="recharger" :loading="loading" @click="retry">Vérifier s'il y en a d'autres</BaseButton>
          <BaseButton icon="envoyer" to="/upload">Envoyer des photos</BaseButton>
        </template>
      </EmptyState>

      <article v-else aria-labelledby="titre-photo" class="flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <div class="min-w-0 flex-1">
            <h2 id="titre-photo" ref="titrePhoto" tabindex="-1" class="m-0 text-xl font-extrabold tracking-titre">Photo {{ index + 1 }} sur {{ photos.length }}</h2>
            <p class="m-0 flex items-center gap-1.5 text-[15px] text-encre-60">
              <BaseIcon name="calendrier" :size="16" />
              {{ photo.semaine ? photo.semaine.nom : 'Aucune semaine' }}
              <template v-if="photo._etat.boites.length"> · {{ resumeVisages }}</template>
            </p>
          </div>
          <BaseButton variant="fantome" size="sm" icon="chevron-gauche" icon-only :disabled="index === 0" @click="aller(index - 1)">Photo précédente</BaseButton>
          <BaseButton variant="fantome" size="sm" icon="chevron-droite" icon-only :disabled="index === photos.length - 1" @click="aller(index + 1)">Photo suivante</BaseButton>
        </div>

        <p v-if="photo._raison" role="alert" class="m-0 flex items-start gap-2 rounded-vignette bg-dispo-presque-fond px-3 py-2.5 text-[15px] font-bold leading-snug">
          <BaseIcon name="alerte" :size="20" class="text-feu-texte" /> <span>{{ photo._raison }}</span>
        </p>

        <EtiqueteurVisages :photo="photo" :etat="photo._etat" :campeurs="campeurs" hauteur-max="52vh" @change="photo._raison = ''" @pret="(v) => (imageVisible = v)" />

        <p v-if="avertissement" class="m-0 flex items-start gap-2 rounded-vignette bg-dispo-presque-fond px-3 py-2.5 text-[15px] font-bold leading-snug">
          <BaseIcon name="info" :size="20" /> <span>{{ avertissement }}</span>
        </p>
      </article>
    </div>

    <!-- Décision au pouce, juste au-dessus de la barre du bas. -->
    <div v-if="photo" class="sticky z-30 mt-4 border-t-2 border-encre bg-creme" style="bottom: var(--nav-haut, 0px)">
      <div class="mx-auto grid max-w-3xl grid-cols-[2fr_1fr] gap-2.5 px-4 py-3">
        <BaseButton variant="encre" size="lg" block icon="coche" class="!px-3" :loading="photo._action === 'approuver'" :disabled="!imageVisible || lotEnCours || photo._action === 'rejeter'" @click="approuver(photo)">Approuver</BaseButton>
        <BaseButton variant="fantome" size="lg" block class="!px-3" :loading="photo._action === 'rejeter'" :disabled="lotEnCours || photo._action === 'approuver'" @click="rejeter(photo)">Rejeter</BaseButton>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue';
import axios from 'axios';
import { messageErreur, useAsync } from '../composables/useAsync';
import { useConfirm } from '../composables/useConfirm';
import { useToast } from '../composables/useToast';
import BaseButton from '../components/base/BaseButton.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import EmptyState from '../components/base/EmptyState.vue';
import ErrorState from '../components/base/ErrorState.vue';
import PageHeader from '../components/base/PageHeader.vue';
import Skeleton from '../components/base/Skeleton.vue';
import EtiqueteurVisages from '../components/equipe/EtiqueteurVisages.vue';
import { creerEtat, enfantsIdentifies, nbSansNom, retirerEnfant } from '../components/equipe/etiquettes';

const LOT_MAX = 500; // limite de l'API par appel
const confirm = useConfirm();
const toast = useToast();

const photos = ref([]);
const campeurs = ref([]);
const index = ref(0);
const imageVisible = ref(false);
const lotEnCours = ref(false);
const traitees = ref(0);
const titrePhoto = ref(null);

const { error, errorMessage, loading, loaded, retry } = useAsync(async () => {
  const [pend, camps] = await Promise.all([axios.get('/api/photos/pending'), axios.get('/api/campeurs')]);
  campeurs.value = camps.data;
  photos.value = pend.data.map((p) => ({ ...p, _etat: creerEtat(p), _action: '', _raison: '' }));
  index.value = 0;
});

const photo = computed(() => photos.value[index.value] || null);
const aEnfant = (p) => enfantsIdentifies(p._etat).length > 0;
const pretes = computed(() => photos.value.filter((p) => aEnfant(p) && !p._action));
const nbPretes = computed(() => pretes.value.length);

const titre = computed(() => (photos.value.length ? `${photos.value.length} à approuver` : loaded.value ? 'Rien à approuver' : 'À approuver'));
const surtitre = computed(() => {
  const noms = new Set(photos.value.map((p) => p.semaine?.nom || ''));
  const [seul] = noms;
  return noms.size === 1 && seul ? `Équipe · ${seul}` : 'Équipe';
});

const resumeVisages = computed(() => {
  const n = photo.value._etat.boites.length;
  const r = n - nbSansNom(photo.value._etat);
  return `${n > 1 ? `${n} visages` : '1 visage'}, ${r} ${r > 1 ? 'reconnus' : 'reconnu'}`;
});

const avertissement = computed(() => {
  const p = photo.value;
  const reste = nbSansNom(p._etat);
  const sansEnfant = !aEnfant(p);
  if (sansEnfant && !p.iaTraitee) return 'L\'analyse des visages n\'est pas terminée. Tu peux ajouter les enfants toi-même, ou y revenir plus tard.';
  const personne = sansEnfant ? ' Sans enfant identifié, aucun parent ne verra cette photo.' : '';
  if (reste) return `${reste > 1 ? `${reste} visages restent à nommer. Touche un cadre pointillé.` : '1 visage reste à nommer. Touche le cadre pointillé.'}${personne}`;
  return personne.trim();
});

async function aller(i) {
  index.value = Math.max(0, Math.min(i, photos.value.length - 1));
  await nextTick();
  // Annonce la nouvelle photo et évite qu'une frappe répétée agisse sur elle.
  titrePhoto.value?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

/** Retire des photos de la file en gardant à l'écran celle qui y est, ou la suivante. */
function retirerDeLaFile(ids) {
  const partis = new Set(ids);
  const affichee = photo.value;
  const avant = photos.value.slice(0, index.value).filter((p) => partis.has(p.id)).length;
  const bouge = affichee && partis.has(affichee.id);
  photos.value = photos.value.filter((p) => !partis.has(p.id));
  const suivant = Math.max(0, Math.min(index.value - avant, photos.value.length - 1));
  if (bouge) aller(suivant);
  else index.value = suivant;
}

const DEJA = { APPROVED: 'approuvée', REJECTED: 'rejetée' };

async function approuver(p) {
  if (p._action) return;
  p._action = 'approuver';
  p._raison = '';
  try {
    const tags = enfantsIdentifies(p._etat).map((c) => ({ campeurId: c.id, confidence: 1 }));
    // Confirmations au niveau du visage : elles servent à l'apprentissage de la reconnaissance.
    const visages = p._etat.boites.filter((b) => b.campeurId).map((b) => ({ id: b.id, campeurId: b.campeurId }));
    await axios.post(`/api/photos/${p.id}/approve`, { tags, visages });
    traitees.value += 1;
    retirerDeLaFile([p.id]);
    toast.success('Photo approuvée', { duration: 2500 });
  } catch (err) {
    const { status, data } = err.response || {};
    if (status === 409) {
      toast.info(`Cette photo a déjà été ${DEJA[data?.statut] || 'traitée'} par quelqu'un d'autre.`);
      retirerDeLaFile([p.id]);
    } else if (status === 404) {
      toast.info('Cette photo n\'existe plus.');
      retirerDeLaFile([p.id]);
    } else if (status === 400 && data?.campeurIdsInvalides?.length) {
      oublierCampeurs(data.campeurIdsInvalides);
      p._raison = 'Un enfant identifié n\'existe plus dans la liste des campeurs. Il a été retiré : vérifie, puis approuve de nouveau.';
    } else {
      toast.error(messageErreur(err, 'La photo n\'a pas été approuvée. Vérifie la connexion, puis réessaie.'));
    }
  } finally {
    p._action = '';
  }
}

function oublierCampeurs(ids) {
  const partis = new Set(ids);
  campeurs.value = campeurs.value.filter((c) => !partis.has(c.id));
  for (const p of photos.value) ids.forEach((id) => retirerEnfant(p._etat, id));
}

async function rejeter(p) {
  if (p._action) return;
  // L'API ne sait pas remettre une photo rejetée en attente : on confirme avant.
  const oui = await confirm({
    title: 'Rejeter cette photo ?',
    confirmLabel: 'Rejeter la photo',
    destructive: true,
    consequences: ['Aucun parent ne la verra.', 'Elle quitte la file, sans retour possible depuis cet écran.'],
  });
  if (!oui || p._action) return;
  p._action = 'rejeter';
  try {
    await axios.post(`/api/photos/${p.id}/reject`);
    traitees.value += 1;
    retirerDeLaFile([p.id]);
    toast.info('Photo rejetée', { duration: 2500 });
  } catch (err) {
    const { status, data } = err.response || {};
    if (status === 409) {
      toast.info(`Cette photo a déjà été ${DEJA[data?.statut] || 'traitée'} par quelqu'un d'autre.`);
      retirerDeLaFile([p.id]);
    } else if (status === 404) {
      toast.info('Cette photo n\'existe plus.');
      retirerDeLaFile([p.id]);
    } else {
      toast.error(messageErreur(err, 'La photo n\'a pas été rejetée. Vérifie la connexion, puis réessaie.'));
    }
  } finally {
    p._action = '';
  }
}

const DEJA_TRAITEES = ['INTROUVABLE', 'DEJA_APPROUVEE', 'REJETEE'];
const RAISONS = {
  CAMPEUR_INVALIDE: 'Pas approuvée : un enfant identifié n\'existe plus dans la liste des campeurs. Touche Approuver : l\'application retirera cet enfant, et tu pourras vérifier.',
  ERREUR: 'Pas approuvée : le serveur a rencontré une erreur. Réessaie.',
  ID_INVALIDE: 'Pas approuvée : le serveur n\'a pas reconnu cette photo.',
};

async function approuverLot() {
  const lot = pretes.value.slice();
  if (!lot.length || lotEnCours.value) return;
  const sansNom = lot.filter((p) => nbSansNom(p._etat)).length;
  const reste = photos.value.length - lot.length;
  const consequences = ['Les parents des enfants identifiés recevront une notification.'];
  if (sansNom) consequences.push(sansNom > 1 ? `${sansNom} de ces photos ont encore un visage sans nom.` : 'Une de ces photos a encore un visage sans nom.');
  if (reste) consequences.push(reste > 1 ? `${reste} photos sans enfant identifié restent en attente.` : 'Une photo sans enfant identifié reste en attente.');
  const oui = await confirm({
    title: lot.length > 1 ? `Approuver ${lot.length} photos avec les enfants déjà identifiés ?` : 'Approuver la photo avec les enfants déjà identifiés ?',
    confirmLabel: lot.length > 1 ? `Approuver les ${lot.length}` : 'Approuver la photo',
    consequences,
  });
  if (!oui) return;

  lotEnCours.value = true;
  let approuvees = 0;
  let deja = 0;
  let gardees = 0;
  try {
    for (let i = 0; i < lot.length; i += LOT_MAX) {
      const items = lot.slice(i, i + LOT_MAX).map((p) => ({ id: p.id, campeurIds: enfantsIdentifies(p._etat).map((c) => c.id) }));
      const { data } = await axios.post('/api/photos/approve-bulk', { items });
      const aRetirer = [...(data.approuveesIds || [])];
      approuvees += aRetirer.length;
      for (const { id, raison } of data.ignorees || []) {
        if (DEJA_TRAITEES.includes(raison)) { aRetirer.push(id); deja += 1; continue; }
        const p = photos.value.find((x) => x.id === id);
        if (p && raison !== 'DOUBLON') { p._raison = RAISONS[raison] || RAISONS.ERREUR; gardees += 1; }
      }
      retirerDeLaFile(aRetirer);
    }
  } catch (err) {
    toast.error(messageErreur(err, 'L\'approbation du lot a échoué. Vérifie la connexion, puis réessaie.'));
  } finally {
    lotEnCours.value = false;
    traitees.value += approuvees;
  }
  if (approuvees) toast.success(approuvees > 1 ? `${approuvees} photos approuvées` : '1 photo approuvée');
  if (deja) toast.info(deja > 1 ? `${deja} photos avaient déjà été traitées par quelqu'un d'autre.` : 'Une photo avait déjà été traitée par quelqu\'un d\'autre.');
  if (gardees) {
    toast.error(gardees > 1 ? `${gardees} photos n'ont pas pu être approuvées. La raison est affichée sur chacune.` : 'Une photo n\'a pas pu être approuvée. La raison est affichée dessus.');
    const premiere = photos.value.findIndex((p) => p._raison);
    if (premiere !== -1) aller(premiere);
  }
}
</script>
