<template>
  <div class="flex flex-col gap-7">
    <PageHeader class="!p-0" size="xl" eyebrow="Administration" title="Campeurs">
      <template #action>
        <BaseButton variant="feu" icon="telecharger" :disabled="!semaines.length" @click="importOuvert = true">Importer une semaine</BaseButton>
        <BaseButton variant="fantome" icon="plus" :disabled="!semaines.length" @click="ajoutOuvert = true">Ajouter un campeur</BaseButton>
        <BaseButton variant="fantome" icon="visages" @click="enrolementOuvert = true">Enregistrer les visages</BaseButton>
      </template>
    </PageHeader>

    <section aria-label="Filtres" class="flex flex-col gap-4">
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr]">
        <BaseField v-model="recherche" label="Rechercher" type="search" placeholder="Prénom ou nom" autocomplete="off" class="sm:col-span-2 xl:col-span-1" />
        <BaseSelect v-model="filtreSemaine" label="Semaine" :options="choixSemaines" />
        <BaseSelect v-model="tri" label="Trier par" :options="TRIS" />
      </div>
      <label class="flex min-h-cible w-fit cursor-pointer items-center gap-3 font-bold">
        <input v-model="sansPhotoSeulement" type="checkbox" class="h-6 w-6 shrink-0 cursor-pointer accent-encre" />
        Seulement les campeurs sans photo
      </label>
    </section>

    <div v-if="loading && !campeurs" aria-busy="true" class="flex flex-col gap-3">
      <span class="sr-only" role="status">Chargement des campeurs</span>
      <Skeleton v-for="n in 6" :key="n" shape="block" :height="60" />
    </div>
    <ErrorState v-else-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />
    <EmptyState v-else-if="!campeurs?.length && !semaines.length" icon="calendrier" title="Aucun campeur" description="Crée d'abord une semaine, puis importe ses campeurs.">
      <template #action><BaseButton to="/admin/semaines">Aller aux semaines</BaseButton></template>
    </EmptyState>
    <EmptyState v-else-if="!campeurs?.length" icon="visages" title="Aucun campeur" description="Importe le fichier CampBrain de la semaine, ou ajoute les campeurs un par un." />
    <EmptyState v-else-if="!affiches.length" icon="recherche" title="Aucun campeur trouvé" description="Aucun campeur ne correspond à ces filtres.">
      <template #action><BaseButton variant="fantome" @click="effacerFiltres">Effacer les filtres</BaseButton></template>
    </EmptyState>

    <template v-else>
      <p class="m-0 text-[15px] text-encre-60" role="status">
        {{ affiches.length === campeurs.length ? pluriel(campeurs.length, 'campeur') : `${affiches.length} sur ${pluriel(campeurs.length, 'campeur')}` }}
      </p>
      <TableauAdmin legende="Campeurs" :colonnes="COLONNES" :lignes="affiches" :busy="loading">
        <template #nom="{ ligne }"><span class="font-extrabold">{{ ligne.prenom }} {{ ligne.nom }}</span></template>
        <template #semaine="{ ligne }">{{ ligne.semaine.nom }}</template>
        <template #photos="{ ligne }">
          <StatusBadge v-if="!ligne.nbPhotos" tone="attention" label="Aucune" />
          <template v-else>{{ ligne.nbPhotos }}</template>
        </template>
        <template #visage="{ ligne }"><StatusBadge v-bind="VISAGES[ligne.statut] || VISAGES.AUCUN" /></template>
        <template #actions="{ ligne }">
          <div class="flex gap-2 md:justify-end">
            <BaseButton variant="fantome" size="sm" icon="crayon" icon-only @click="corriger(ligne)">Corriger le nom de {{ ligne.prenom }} {{ ligne.nom }}</BaseButton>
            <BaseButton variant="fantome" size="sm" icon="corbeille" icon-only :loading="suppression === ligne.id" @click="supprimer(ligne)">Supprimer {{ ligne.prenom }} {{ ligne.nom }}</BaseButton>
          </div>
        </template>
      </TableauAdmin>
    </template>

    <PanneauImport v-model:open="importOuvert" :semaines="semaines" :semaine-initiale="filtreSemaine" @importe="execute" />
    <PanneauAjoutCampeur v-model:open="ajoutOuvert" :semaines="semaines" :semaine-initiale="filtreSemaine" @ajoute="execute" />
    <PanneauEnrolement v-model:open="enrolementOuvert" :semaines="semaines" :semaine-initiale="filtreSemaine" @enrole="execute" />

    <BaseModal v-model:open="nomOuvert" title="Corriger le nom" :persistent="enCours">
      <form id="form-nom" class="flex flex-col gap-5" novalidate @submit.prevent="enregistrerNom">
        <BaseField v-model.trim="form.prenom" label="Prénom" autocomplete="off" required data-autofocus :error="erreurs.prenom" />
        <BaseField v-model.trim="form.nom" label="Nom" autocomplete="off" required :error="erreurs.nom" />
        <p v-if="erreurs.general" role="alert" class="m-0 font-bold text-feu-texte">{{ erreurs.general }}</p>
      </form>
      <template #footer="{ close }">
        <BaseButton variant="fantome" :disabled="enCours" @click="close()">Annuler</BaseButton>
        <BaseButton type="submit" form="form-nom" :loading="enCours">Enregistrer</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import axios from 'axios';
import BaseButton from '../../components/base/BaseButton.vue';
import BaseField from '../../components/base/BaseField.vue';
import BaseModal from '../../components/base/BaseModal.vue';
import BaseSelect from '../../components/base/BaseSelect.vue';
import EmptyState from '../../components/base/EmptyState.vue';
import ErrorState from '../../components/base/ErrorState.vue';
import PageHeader from '../../components/base/PageHeader.vue';
import Skeleton from '../../components/base/Skeleton.vue';
import StatusBadge from '../../components/base/StatusBadge.vue';
import PanneauAjoutCampeur from '../../components/admin/PanneauAjoutCampeur.vue';
import PanneauEnrolement from '../../components/admin/PanneauEnrolement.vue';
import PanneauImport from '../../components/admin/PanneauImport.vue';
import TableauAdmin from '../../components/admin/TableauAdmin.vue';
import { pluriel } from '../../components/admin/formats';
import { messageErreur, useAsync } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';

const COLONNES = [
  { cle: 'nom', label: 'Campeur' },
  { cle: 'semaine', label: 'Semaine' },
  { cle: 'photos', label: 'Photos approuvées' },
  { cle: 'visage', label: 'Visage' },
  { cle: 'actions', label: 'Actions' },
];
const TRIS = [{ value: 'nom', label: 'Nom' }, { value: 'photos', label: 'Moins de photos' }];
const VISAGES = {
  CONFIRME: { tone: 'ok', label: 'Enregistré' },
  PARTIEL: { tone: 'attention', label: 'Partiel' },
  AUCUN: { tone: 'neutre', label: 'Aucun visage' },
};

const route = useRoute();
const toast = useToast();
const confirmer = useConfirm();

// Filtres de départ fournis par le tableau de bord (?semaine=3&tri=photos).
const filtreSemaine = ref(Number(route.query.semaine) || '');
const tri = ref(route.query.tri === 'photos' ? 'photos' : 'nom');
const recherche = ref('');
const sansPhotoSeulement = ref(false);

const { data: semaines } = useAsync(() => axios.get('/api/admin/semaines').then((r) => r.data), {
  initialData: [],
  onError: (err) => toast.error(messageErreur(err, "Les semaines n'ont pas pu être chargées. Recharge la page.")),
});
const choixSemaines = computed(() => [{ value: '', label: 'Toutes les semaines' }, ...semaines.value.map((s) => ({ value: s.id, label: s.nom }))]);

const { data: campeurs, loading, error, errorMessage, execute: lancer, retry } = useAsync(() => axios
  .get('/api/campeurs', { params: filtreSemaine.value ? { semaine: filtreSemaine.value } : {} })
  .then((r) => r.data));
const execute = () => lancer();
watch(filtreSemaine, execute);

const affiches = computed(() => {
  let liste = campeurs.value || [];
  if (sansPhotoSeulement.value) liste = liste.filter((c) => !c.nbPhotos);
  const q = recherche.value.trim().toLowerCase();
  if (q) liste = liste.filter((c) => `${c.prenom} ${c.nom}`.toLowerCase().includes(q));
  // L'API trie déjà par nom ; le tri est stable.
  return tri.value === 'photos' ? [...liste].sort((a, b) => a.nbPhotos - b.nbPhotos) : liste;
});
function effacerFiltres() { recherche.value = ''; sansPhotoSeulement.value = false; }

const importOuvert = ref(false);
const ajoutOuvert = ref(false);
const enrolementOuvert = ref(false);

// --- Correction du nom ---
const nomOuvert = ref(false);
const form = ref({ id: null, prenom: '', nom: '' });
const erreurs = ref({});
const enCours = ref(false);
function corriger(c) {
  form.value = { id: c.id, prenom: c.prenom, nom: c.nom };
  erreurs.value = {};
  nomOuvert.value = true;
}
async function enregistrerNom() {
  if (enCours.value) return;
  const { id, prenom, nom } = form.value;
  const e = {};
  if (!prenom) e.prenom = 'Entre le prénom.';
  if (!nom) e.nom = 'Entre le nom.';
  erreurs.value = e;
  if (Object.keys(e).length) return;
  enCours.value = true;
  try {
    await axios.put(`/api/admin/campeurs/${id}`, { prenom, nom });
    toast.success(`Nom corrigé : ${prenom} ${nom}.`);
    nomOuvert.value = false;
    execute();
  } catch (err) {
    erreurs.value = { general: messageErreur(err, "Le nom n'a pas pu être enregistré. Réessaie.") };
  } finally {
    enCours.value = false;
  }
}

// --- Suppression ---
const suppression = ref(null);
async function supprimer(c) {
  const nbReferences = c.faceProfiles?.length || 0;
  const oui = await confirmer({
    title: `Supprimer ${c.prenom} ${c.nom} ?`,
    confirmLabel: 'Supprimer le campeur',
    destructive: true,
    consequences: [
      'Les fiches de ses parents sont supprimées : ils perdent leur accès, sauf s\'ils ont un autre enfant inscrit.',
      `Ses données de reconnaissance faciale sont effacées${nbReferences ? `, avec ${pluriel(nbReferences, 'photo')} de référence` : ''}.`,
      `Son nom est retiré des photos${c.nbPhotos ? ` (${pluriel(c.nbPhotos, 'photo approuvée', 'photos approuvées')})` : ''}. Les photos elles-mêmes sont conservées.`,
      'La suppression est irréversible.',
    ],
  });
  if (!oui) return;
  suppression.value = c.id;
  try {
    const { data } = await axios.delete(`/api/admin/campeurs/${c.id}`);
    if (data.gabarit?.enFile) {
      toast.info(`${c.prenom} ${c.nom} est supprimé de l'application. La reconnaissance faciale n'a pas répondu : l'effacement de ses données de visage sera réessayé automatiquement.`, { duration: 12000 });
    } else {
      toast.success(`${c.prenom} ${c.nom} a été supprimé.`);
    }
    execute();
  } catch (err) {
    toast.error(messageErreur(err, "Le campeur n'a pas pu être supprimé. Réessaie."));
  } finally {
    suppression.value = null;
  }
}
</script>
