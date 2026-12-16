<template>
  <div class="flex flex-col gap-7">
    <PageHeader class="!p-0" size="xl" eyebrow="Administration" title="Signalements">
      Photos signalées par les parents. Traiter ou rejeter un signalement ne retire pas la photo : pour la retirer ou
      corriger les enfants nommés, ouvre-la dans l'écran des photos.
    </PageHeader>

    <div class="sm:max-w-xs">
      <BaseSelect v-model="statut" label="Afficher" :options="FILTRES" />
    </div>

    <div v-if="loading && !data" aria-busy="true" class="flex flex-col gap-4">
      <span class="sr-only" role="status">Chargement des signalements</span>
      <Skeleton v-for="n in 3" :key="n" shape="block" :height="200" />
    </div>
    <ErrorState v-else-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />
    <EmptyState
      v-else-if="!liste.length"
      icon="coche"
      :title="statut === 'OUVERT' ? 'Aucun signalement ouvert' : 'Aucun signalement ici'"
      :description="statut === 'OUVERT' ? 'Quand un parent signale une photo, elle apparaît ici.' : 'Change le filtre pour en voir d\'autres.'"
    />

    <template v-else>
      <h2 class="titre-section m-0">
        {{ FILTRES.find((f) => f.value === statut)?.label }}
        <span class="text-[15px] font-medium text-encre-60">{{ pluriel(data.total, 'signalement') }}</span>
      </h2>
      <ul class="m-0 flex list-none flex-col gap-4 p-0" :aria-busy="loading ? 'true' : undefined">
        <BaseCard v-for="s in liste" :key="s.id" as="li">
          <div class="flex flex-col gap-5 sm:flex-row">
            <VignetteAdmin :photo-id="s.photo.id" variante="medium" :alt="altPhoto(s)" class="aspect-[4/3] w-full shrink-0 sm:w-64 sm:self-start" />

            <div class="flex min-w-0 flex-1 flex-col gap-3">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="m-0 mr-1 text-xl font-extrabold tracking-titre">{{ MOTIFS[s.motif] || s.motif }}</h3>
                <StatusBadge :tone="STATUTS[s.statut].tone" :label="STATUTS[s.statut].label" />
              </div>

              <blockquote v-if="s.commentaire" class="m-0 whitespace-pre-line break-words rounded-champ bg-sable px-4 py-3 text-base">{{ s.commentaire }}</blockquote>

              <dl class="m-0 grid gap-x-4 gap-y-1 text-[15px] sm:grid-cols-[auto_1fr]">
                <dt class="text-encre-60">Parent</dt>
                <dd class="m-0 break-words font-bold">
                  <template v-if="s.parent">{{ nomParent(s.parent) }} <a :href="`mailto:${s.parent.email}`" class="font-medium text-encre underline hover:text-feu-texte">{{ s.parent.email }}</a></template>
                  <template v-else>Compte supprimé</template>
                </dd>
                <dt class="text-encre-60">Enfants nommés</dt>
                <dd class="m-0 font-bold">{{ enfants(s) || 'Aucun' }}</dd>
                <dt class="text-encre-60">Photo</dt>
                <dd class="m-0 font-bold">{{ STATUTS_PHOTO[s.photo.statut]?.label }}, envoyée le {{ jourHeure(s.photo.uploadedAt) }}</dd>
                <dt class="text-encre-60">Signalée le</dt>
                <dd class="m-0 font-bold">{{ jourHeure(s.createdAt) }}</dd>
                <template v-if="s.traiteAt">
                  <dt class="text-encre-60">Tranché le</dt>
                  <dd class="m-0 font-bold">{{ jourHeure(s.traiteAt) }}</dd>
                </template>
              </dl>

              <div class="mt-1 flex flex-wrap gap-2">
                <BaseButton size="sm" variant="fantome" icon="photos" :to="{ path: '/admin/photos', query: { photo: s.photo.id } }">Ouvrir la photo</BaseButton>
                <BaseButton v-if="s.statut !== 'TRAITE'" size="sm" icon="coche" :loading="enCours === `${s.id}-TRAITE`" :disabled="!!enCours" @click="trancher(s, 'TRAITE')">Marquer traité</BaseButton>
                <BaseButton v-if="s.statut !== 'REJETE'" size="sm" variant="fantome" icon="interdit" :loading="enCours === `${s.id}-REJETE`" :disabled="!!enCours" @click="trancher(s, 'REJETE')">Rejeter</BaseButton>
              </div>
            </div>
          </div>
        </BaseCard>
      </ul>
      <PaginationAdmin :page="data.page" :pages="data.pages" :loading="loading" label="Pages de signalements" @change="execute" />
    </template>
  </div>
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../../components/base/BaseButton.vue';
import BaseCard from '../../components/base/BaseCard.vue';
import BaseSelect from '../../components/base/BaseSelect.vue';
import EmptyState from '../../components/base/EmptyState.vue';
import ErrorState from '../../components/base/ErrorState.vue';
import PageHeader from '../../components/base/PageHeader.vue';
import Skeleton from '../../components/base/Skeleton.vue';
import StatusBadge from '../../components/base/StatusBadge.vue';
import PaginationAdmin from '../../components/admin/PaginationAdmin.vue';
import VignetteAdmin from '../../components/admin/VignetteAdmin.vue';
import { STATUTS_PHOTO, jourHeure, pluriel } from '../../components/admin/formats';
import { messageErreur, useAsync } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';

const MOTIFS = { PAS_MON_ENFANT: "Ce n'est pas mon enfant", DEMANDE_RETRAIT: 'Demande de retrait', AUTRE: 'Autre' };
const STATUTS = {
  OUVERT: { tone: 'attention', label: 'Ouvert' },
  TRAITE: { tone: 'ok', label: 'Traité' },
  REJETE: { tone: 'neutre', label: 'Rejeté' },
};
const FILTRES = [
  { value: 'OUVERT', label: 'Signalements ouverts' },
  { value: 'TRAITE', label: 'Signalements traités' },
  { value: 'REJETE', label: 'Signalements rejetés' },
];

const toast = useToast();
const confirmer = useConfirm();
const compterSignalements = inject('compterSignalements', () => {});

const statut = ref('OUVERT');
const { data, loading, error, errorMessage, execute, retry } = useAsync(charger, { immediate: false });
const liste = computed(() => data.value?.signalements || []);

async function charger(page = 1) {
  const lire = (p) => axios.get('/api/admin/signalements', { params: { statut: statut.value, page: p, limite: 20 } }).then((r) => r.data);
  const reponse = await lire(page);
  // La dernière page s'est vidée (signalements tranchés) : on recule.
  return page > 1 && page > reponse.pages ? lire(Math.max(1, reponse.pages)) : reponse;
}
watch(statut, () => { data.value = null; execute(1); }, { immediate: true });

const enfants = (s) => s.photo.tags.map((t) => `${t.campeur.prenom} ${t.campeur.nom}`).join(', ');
const altPhoto = (s) => `Photo signalée${enfants(s) ? ` : ${enfants(s)}` : ''}`;
const nomParent = (p) => [p.prenom, p.nom].filter(Boolean).join(' ');

const enCours = ref('');
async function trancher(s, nouveau) {
  const traite = nouveau === 'TRAITE';
  const consequences = [
    'La photo n\'est pas retirée et ses enfants nommés ne changent pas.',
    'Tu pourras changer ta réponse, mais pas rouvrir le signalement.',
  ];
  if (traite && s.motif === 'DEMANDE_RETRAIT' && s.photo.statut === 'APPROVED') {
    consequences.unshift('Le parent demande un retrait et la photo est encore visible dans les galeries.');
  }
  const oui = await confirmer({
    title: traite ? 'Marquer ce signalement comme traité ?' : 'Rejeter ce signalement ?',
    confirmLabel: traite ? 'Marquer traité' : 'Rejeter le signalement',
    consequences,
  });
  if (!oui) return;
  enCours.value = `${s.id}-${nouveau}`;
  try {
    await axios.put(`/api/admin/signalements/${s.id}`, { statut: nouveau });
    toast.success(traite ? 'Signalement marqué traité.' : 'Signalement rejeté.');
    compterSignalements();
    await execute(data.value?.page || 1);
  } catch (err) {
    toast.error(messageErreur(err, "Le signalement n'a pas pu être enregistré. Réessaie."));
  } finally {
    enCours.value = '';
  }
}
</script>
