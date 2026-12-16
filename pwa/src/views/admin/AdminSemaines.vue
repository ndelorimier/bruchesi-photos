<template>
  <div class="flex flex-col gap-7">
    <PageHeader class="!p-0" size="xl" eyebrow="Administration" title="Semaines">
      <template #action><BaseButton variant="feu" icon="plus" @click="ouvrir()">Créer une semaine</BaseButton></template>
    </PageHeader>

    <div v-if="loading && !semaines" aria-busy="true" class="flex flex-col gap-3">
      <span class="sr-only" role="status">Chargement des semaines</span>
      <Skeleton v-for="n in 4" :key="n" shape="block" :height="64" />
    </div>
    <ErrorState v-else-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />
    <EmptyState v-else-if="!semaines?.length" icon="calendrier" title="Aucune semaine" description="Crée une semaine pour pouvoir y importer des campeurs." />
    <TableauAdmin v-else legende="Semaines du camp" :colonnes="COLONNES" :lignes="semaines" :busy="loading">
      <template #nom="{ ligne }"><span class="font-extrabold">{{ ligne.nom }}</span></template>
      <template #dates="{ ligne }">{{ jourAnnee(ligne.dateDebut) }} au {{ jourAnnee(ligne.dateFin) }}</template>
      <template #campeurs="{ ligne }">{{ ligne._count.campeurs }}</template>
      <template #etat="{ ligne }"><StatusBadge v-bind="ETATS_SEMAINE[etatSemaine(ligne)]" /></template>
      <template #actions="{ ligne }">
        <div class="flex gap-2 md:justify-end">
          <BaseButton variant="fantome" size="sm" icon="crayon" icon-only @click="ouvrir(ligne)">Modifier {{ ligne.nom }}</BaseButton>
          <BaseButton variant="fantome" size="sm" icon="corbeille" icon-only :loading="suppression === ligne.id" @click="supprimer(ligne)">Supprimer {{ ligne.nom }}</BaseButton>
        </div>
      </template>
    </TableauAdmin>

    <BaseModal v-model:open="ouvert" :title="editee ? `Modifier « ${editee.nom} »` : 'Créer une semaine'" :persistent="enCours">
      <form id="form-semaine" class="flex flex-col gap-5" novalidate @submit.prevent="enregistrer">
        <BaseField v-model.trim="form.nom" label="Nom" placeholder="Semaine 1" autocomplete="off" required data-autofocus :error="erreurs.nom" />
        <div class="grid gap-5 sm:grid-cols-2">
          <BaseField v-model="form.dateDebut" label="Début" type="date" required :error="erreurs.dateDebut" />
          <BaseField v-model="form.dateFin" label="Fin" type="date" required :min="form.dateDebut || undefined" :error="erreurs.dateFin" />
        </div>
        <p v-if="nbJours > 0" class="m-0 font-bold" role="status">
          {{ jourSemaine(form.dateDebut) }} au {{ jourSemaine(form.dateFin) }} ({{ pluriel(nbJours, 'jour') }})
        </p>
        <p v-if="erreurs.general" role="alert" class="m-0 font-bold text-feu-texte">{{ erreurs.general }}</p>
      </form>
      <template #footer="{ close }">
        <BaseButton variant="fantome" :disabled="enCours" @click="close()">Annuler</BaseButton>
        <BaseButton type="submit" form="form-semaine" :loading="enCours">{{ editee ? 'Enregistrer' : 'Créer la semaine' }}</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import axios from 'axios';
import BaseButton from '../../components/base/BaseButton.vue';
import BaseField from '../../components/base/BaseField.vue';
import BaseModal from '../../components/base/BaseModal.vue';
import EmptyState from '../../components/base/EmptyState.vue';
import ErrorState from '../../components/base/ErrorState.vue';
import PageHeader from '../../components/base/PageHeader.vue';
import Skeleton from '../../components/base/Skeleton.vue';
import StatusBadge from '../../components/base/StatusBadge.vue';
import TableauAdmin from '../../components/admin/TableauAdmin.vue';
import { ETATS_SEMAINE, etatSemaine, jourAnnee, pluriel } from '../../components/admin/formats';
import { messageErreur, useAsync } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';

const COLONNES = [
  { cle: 'nom', label: 'Semaine' },
  { cle: 'dates', label: 'Dates' },
  { cle: 'campeurs', label: 'Campeurs' },
  { cle: 'etat', label: 'État' },
  { cle: 'actions', label: 'Actions' },
];

const toast = useToast();
const confirmer = useConfirm();
const { data: semaines, loading, error, errorMessage, execute, retry } = useAsync(() => axios.get('/api/admin/semaines').then((r) => r.data));

// --- Création et modification ---
const ouvert = ref(false);
const editee = ref(null);
const form = ref({ nom: '', dateDebut: '', dateFin: '' });
const erreurs = ref({});
const enCours = ref(false);

const minuit = (jour) => new Date(`${jour}T00:00:00`);
const jourSemaine = (jour) => minuit(jour).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
// Date ISO → valeur d'un champ date (AAAA-MM-JJ)
const versChamp = (d) => new Date(d).toISOString().slice(0, 10);
const nbJours = computed(() => {
  if (!form.value.dateDebut || !form.value.dateFin) return 0;
  return Math.round((minuit(form.value.dateFin) - minuit(form.value.dateDebut)) / 86_400_000) + 1;
});

function ouvrir(s = null) {
  editee.value = s;
  form.value = s
    ? { nom: s.nom, dateDebut: versChamp(s.dateDebut), dateFin: versChamp(s.dateFin) }
    : { nom: '', dateDebut: '', dateFin: '' };
  erreurs.value = {};
  ouvert.value = true;
}

async function enregistrer() {
  if (enCours.value) return;
  const e = {};
  if (!form.value.nom) e.nom = 'Donne un nom à la semaine.';
  if (!form.value.dateDebut) e.dateDebut = 'Choisis la date de début.';
  if (!form.value.dateFin) e.dateFin = 'Choisis la date de fin.';
  else if (form.value.dateDebut && nbJours.value < 1) e.dateFin = 'La fin doit être après le début.';
  erreurs.value = e;
  if (Object.keys(e).length) return;

  enCours.value = true;
  const corps = {
    nom: form.value.nom,
    dateDebut: minuit(form.value.dateDebut).toISOString(),
    dateFin: minuit(form.value.dateFin).toISOString(),
  };
  try {
    if (editee.value) await axios.put(`/api/admin/semaines/${editee.value.id}`, corps);
    else await axios.post('/api/admin/semaines', corps);
    toast.success(editee.value ? 'Semaine mise à jour.' : `Semaine « ${corps.nom} » créée.`);
    ouvert.value = false;
    execute();
  } catch (err) {
    erreurs.value = { general: messageErreur(err, "La semaine n'a pas pu être enregistrée. Réessaie.") };
  } finally {
    enCours.value = false;
  }
}

// --- Suppression ---
const suppression = ref(null);
async function supprimer(s) {
  // L'API refuse tant qu'il reste des campeurs : inutile de demander une confirmation.
  if (s._count.campeurs > 0) {
    toast.error(`« ${s.nom} » ne peut pas être supprimée : elle compte encore ${pluriel(s._count.campeurs, 'campeur')}. Supprime-les d'abord.`);
    return;
  }
  const oui = await confirmer({
    title: `Supprimer « ${s.nom} » ?`,
    confirmLabel: 'Supprimer la semaine',
    destructive: true,
    consequences: [
      "Aucun campeur n'y est rattaché.",
      "Ses photos, s'il y en a, sont conservées et passent à « Sans semaine ».",
      'La suppression est irréversible.',
    ],
  });
  if (!oui) return;
  suppression.value = s.id;
  try {
    await axios.delete(`/api/admin/semaines/${s.id}`);
    toast.success(`Semaine « ${s.nom} » supprimée.`);
    execute();
  } catch (err) {
    toast.error(messageErreur(err, "La semaine n'a pas pu être supprimée. Réessaie."));
  } finally {
    suppression.value = null;
  }
}
</script>
