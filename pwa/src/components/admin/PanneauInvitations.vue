<template>
  <BaseCard v-if="suivi || enAttente > 0" as="section" tone="feu-doux" padding="lg" aria-label="Invitations">
    <div v-if="suivi">
      <label :for="idProgres" class="text-lg font-extrabold">Envoi des invitations en cours</label>
      <progress :id="idProgres" class="barre mt-3 block h-3 w-full" :max="suivi.total || 1" :value="suivi.envoyees + suivi.echecs" />
      <p class="m-0 mt-2 font-medium">
        {{ suivi.envoyees + suivi.echecs }} sur {{ suivi.total }}<template v-if="suivi.echecs">, dont {{ pluriel(suivi.echecs, 'échec') }}</template>.
        L'envoi continue même si tu quittes cette page.
      </p>
    </div>
    <div v-else class="flex flex-wrap items-center justify-between gap-4">
      <div class="min-w-0 flex-1 basis-60">
        <p class="m-0 text-lg font-extrabold">{{ pluriel(enAttente, 'courriel') }} jamais {{ enAttente > 1 ? 'invités' : 'invité' }}</p>
        <p class="m-0 text-[15px]">Un seul envoi par courriel, même pour plusieurs enfants.</p>
      </div>
      <BaseButton icon="courriel" :loading="lancement" @click="envoyer">Envoyer les invitations</BaseButton>
    </div>
  </BaseCard>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';
import BaseCard from '../base/BaseCard.vue';
import { messageErreur } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';
import { useUid } from '../../composables/useUid';
import { pluriel } from './formats';

const props = defineProps({
  /** Courriels jamais invités et pas encore actifs (toute la base). */
  enAttente: { type: Number, required: true },
});
const emit = defineEmits(['termine']);

const INTERVALLE_MS = 2500;
const ECHECS_RESEAU_MAX = 5;

const toast = useToast();
const confirmer = useConfirm();
const idProgres = useUid('progres');

const lancement = ref(false);
/** Tâche suivie : { tacheId, total, envoyees, echecs } */
const suivi = ref(null);
let minuterie = null;
let demonte = false;
let echecsReseau = 0;

onBeforeUnmount(() => { demonte = true; clearTimeout(minuterie); });

async function envoyer() {
  const n = props.enAttente;
  const oui = await confirmer({
    title: `Envoyer ${pluriel(n, 'invitation')} ?`,
    confirmLabel: n > 1 ? `Envoyer ${n} courriels` : 'Envoyer le courriel',
    consequences: [
      `${pluriel(n, 'courriel')} ${n > 1 ? 'partiront' : 'partira'} tout de suite, avec un lien d'accès valable 7 jours.`,
      'Un courriel envoyé ne peut pas être rappelé.',
    ],
  });
  if (!oui) return;
  lancement.value = true;
  try {
    const { data } = await axios.post('/api/admin/parents/invite-pending');
    if (demonte) return;
    if (data.enCours) {
      if (data.dejaEnCours) toast.info('Un envoi était déjà en cours : voici sa progression.');
      echecsReseau = 0;
      suivi.value = data;
      planifier();
    } else {
      terminer(data);
    }
  } catch (err) {
    toast.error(messageErreur(err, "L'envoi n'a pas pu être lancé. Réessaie."));
  } finally {
    lancement.value = false;
  }
}

function planifier() {
  clearTimeout(minuterie);
  if (!demonte) minuterie = setTimeout(suivre, INTERVALLE_MS);
}

async function suivre() {
  try {
    const { data } = await axios.get(`/api/admin/parents/invitations/${suivi.value.tacheId}`);
    if (demonte) return;
    echecsReseau = 0;
    if (data.statut === 'TERMINEE') return terminer(data);
    suivi.value = data;
  } catch (err) {
    if (demonte) return;
    const inconnue = err.response?.status === 404;
    if (inconnue || ++echecsReseau >= ECHECS_RESEAU_MAX) {
      suivi.value = null;
      toast.info(inconnue
        ? "Le suivi de cet envoi n'est plus disponible. La liste montre qui a été invité."
        : "Le suivi de l'envoi est interrompu. Recharge la page pour voir qui a été invité.");
      emit('termine');
      return;
    }
  }
  planifier();
}

function terminer({ envoyees, echecs, total }) {
  suivi.value = null;
  if (!total) toast.info('Aucune invitation à envoyer.');
  else if (echecs) toast.error(`${pluriel(envoyees, 'invitation envoyée', 'invitations envoyées')}, ${pluriel(echecs, 'échec')}. Les parents en échec restent à inviter.`);
  else toast.success(`${pluriel(envoyees, 'invitation envoyée', 'invitations envoyées')}.`);
  emit('termine');
}
</script>

<style scoped>
.barre { appearance: none; border: 2px solid var(--encre); border-radius: var(--rayon-pastille); background: var(--papier); overflow: hidden; }
.barre::-webkit-progress-bar { background: var(--papier); }
.barre::-webkit-progress-value { background: var(--encre); }
.barre::-moz-progress-bar { background: var(--encre); }
</style>
