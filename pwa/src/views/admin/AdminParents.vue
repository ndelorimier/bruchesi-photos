<template>
  <div class="flex flex-col gap-7">
    <PageHeader class="!p-0" size="xl" eyebrow="Administration" title="Parents" />

    <PanneauInvitations :en-attente="data?.enAttente || 0" @termine="execute(data?.page || 1)" />

    <BaseField v-model="recherche" class="max-w-xl" label="Rechercher" type="search" placeholder="Courriel du parent ou nom de l'enfant" autocomplete="off" maxlength="100" />

    <div v-if="loading && !data" aria-busy="true" class="flex flex-col gap-3">
      <span class="sr-only" role="status">Chargement des parents</span>
      <Skeleton v-for="n in 6" :key="n" shape="block" :height="64" />
    </div>
    <ErrorState v-else-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />
    <EmptyState v-else-if="!data?.parents.length && qAffiche" icon="recherche" title="Aucun parent trouvé" :description="`Aucun résultat pour « ${qAffiche} ».`">
      <template #action><BaseButton variant="fantome" @click="recherche = ''">Effacer la recherche</BaseButton></template>
    </EmptyState>
    <EmptyState v-else-if="!data?.parents.length" icon="profil" title="Aucun parent" description="Les parents s'ajoutent avec l'import des campeurs.">
      <template #action><BaseButton to="/admin/campeurs">Aller aux campeurs</BaseButton></template>
    </EmptyState>

    <template v-else>
      <p class="m-0 text-[15px] text-encre-60" role="status">
        {{ pluriel(data.total, 'fiche') }}{{ qAffiche ? ` pour « ${qAffiche} »` : '' }}. Un parent a une fiche par enfant.
      </p>
      <TableauAdmin legende="Parents" :colonnes="COLONNES" :lignes="data.parents" :busy="loading">
        <template #email="{ ligne }">
          <span class="block break-all font-extrabold">{{ ligne.email }}</span>
          <span v-if="ligne.prenom" class="block text-[15px] font-medium text-encre-60">{{ ligne.prenom }}</span>
        </template>
        <template #enfant="{ ligne }">
          <span class="block">{{ ligne.campeur.prenom }} {{ ligne.campeur.nom }}</span>
          <span class="block text-[15px] font-medium text-encre-60">{{ ligne.campeur.semaine.nom }}</span>
        </template>
        <template #compte="{ ligne }"><StatusBadge v-bind="etatCompte(ligne)" /></template>
        <template #reco="{ ligne }">
          <StatusBadge :tone="ligne.consentementBiometrie ? 'ok' : 'neutre'" :label="ligne.consentementBiometrie ? 'Consentie' : 'Non consentie'" />
        </template>
        <template #actions="{ ligne }">
          <div class="flex gap-2 md:justify-end">
            <BaseButton variant="fantome" size="sm" icon="courriel" :loading="envoi === ligne.id" :disabled="!!envoi && envoi !== ligne.id" @click="envoyerLien(ligne)">
              {{ ligne.invite ? 'Renvoyer le lien' : 'Envoyer le lien' }}<span class="sr-only"> à {{ ligne.email }}</span>
            </BaseButton>
            <BaseButton variant="fantome" size="sm" icon="corbeille" icon-only :loading="suppression === ligne.id" @click="supprimer(ligne)">
              Supprimer {{ ligne.email }}, parent de {{ ligne.campeur.prenom }}
            </BaseButton>
          </div>
        </template>
      </TableauAdmin>
      <PaginationAdmin :page="data.page" :pages="data.pages" :loading="loading" label="Pages de parents" @change="execute" />
    </template>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../../components/base/BaseButton.vue';
import BaseField from '../../components/base/BaseField.vue';
import EmptyState from '../../components/base/EmptyState.vue';
import ErrorState from '../../components/base/ErrorState.vue';
import PageHeader from '../../components/base/PageHeader.vue';
import Skeleton from '../../components/base/Skeleton.vue';
import StatusBadge from '../../components/base/StatusBadge.vue';
import PaginationAdmin from '../../components/admin/PaginationAdmin.vue';
import PanneauInvitations from '../../components/admin/PanneauInvitations.vue';
import TableauAdmin from '../../components/admin/TableauAdmin.vue';
import { pluriel } from '../../components/admin/formats';
import { messageErreur, useAsync } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';

const COLONNES = [
  { cle: 'email', label: 'Parent' },
  { cle: 'enfant', label: 'Enfant' },
  { cle: 'compte', label: 'Compte' },
  { cle: 'reco', label: 'Reconnaissance' },
  { cle: 'actions', label: 'Actions' },
];
const LIMITE = 50;

const toast = useToast();
const confirmer = useConfirm();

const recherche = ref('');
/** Recherche des résultats affichés (la saisie peut être en avance). */
const qAffiche = ref('');
const { data, loading, error, errorMessage, execute, retry } = useAsync(charger);

async function charger(page = 1) {
  const q = recherche.value.trim();
  const lire = (p) => axios.get('/api/admin/parents', { params: { page: p, limite: LIMITE, ...(q ? { q } : {}) } }).then((r) => r.data);
  let reponse = await lire(page);
  // La dernière page s'est vidée (suppression) : on recule.
  if (page > 1 && page > reponse.pages) reponse = await lire(Math.max(1, reponse.pages));
  if (q === recherche.value.trim()) qAffiche.value = q;
  return reponse;
}

let minuterie = null;
watch(recherche, (v, avant) => {
  clearTimeout(minuterie);
  if (v.trim() === avant.trim()) return;
  minuterie = setTimeout(() => execute(1), 300);
});
onBeforeUnmount(() => clearTimeout(minuterie));

function etatCompte(p) {
  if (p.compteActif) return { tone: 'ok', label: 'Actif' };
  return p.invite ? { tone: 'info', label: 'Invité, jamais connecté' } : { tone: 'attention', label: 'Jamais invité' };
}

const envoi = ref(null);
async function envoyerLien(p) {
  envoi.value = p.id;
  try {
    const { data: r } = await axios.post(`/api/admin/parents/${p.id}/resend-link`);
    toast.success(r.message);
    if (!p.invite) execute(data.value?.page || 1);
  } catch (err) {
    toast.error(messageErreur(err, "Le lien n'a pas pu être envoyé. Réessaie."));
  } finally {
    envoi.value = null;
  }
}

const suppression = ref(null);
async function supprimer(p) {
  const enfant = `${p.campeur.prenom} ${p.campeur.nom}`;
  const oui = await confirmer({
    title: `Supprimer ${p.email}, parent de ${enfant} ?`,
    confirmLabel: 'Supprimer le parent',
    destructive: true,
    consequences: [
      `Ce parent ne verra plus les photos de ${p.campeur.prenom}. Ses liens d'accès, ses alertes et son historique sont effacés.`,
      "S'il a un autre enfant inscrit, il garde son accès pour cet enfant.",
      `${enfant}, ses photos et ses données de visage ne sont pas supprimés.`,
      'La suppression est irréversible.',
    ],
  });
  if (!oui) return;
  suppression.value = p.id;
  try {
    await axios.delete(`/api/admin/parents/${p.id}`);
    toast.success(`${p.email} a été supprimé.`);
    execute(data.value?.page || 1);
  } catch (err) {
    toast.error(messageErreur(err, "Le parent n'a pas pu être supprimé. Réessaie."));
  } finally {
    suppression.value = null;
  }
}
</script>
