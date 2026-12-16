<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-col gap-2 text-base leading-normal text-encre-60">
      <p class="m-0">
        Pour retrouver votre enfant parmi toutes les photos, nos ordinateurs comparent son visage à celui de sa
        photo de référence. Tout se fait <strong class="text-encre">sur le matériel du Camp Bruchési</strong> :
        aucune photo ni aucun visage n'est envoyé à Google, Apple ou Facebook.
      </p>
      <p class="m-0">
        <strong class="text-encre">Si vous acceptez</strong>, le camp crée une empreinte du visage de votre enfant,
        et l'équipe retrouve ses photos plus facilement.
      </p>
      <p class="m-0">
        <strong class="text-encre">Si vous refusez</strong>, aucune empreinte n'est créée : l'équipe identifie votre
        enfant à la main, et vous recevez quand même ses photos.
      </p>
      <p class="m-0">
        La Loi 25 exige votre accord, et vous pouvez changer d'avis en tout temps.
        <router-link to="/confidentialite" class="font-bold text-encre underline decoration-2 underline-offset-4 hover:text-feu-texte">
          Politique de confidentialité
        </router-link>
      </p>
    </div>

    <p class="m-0" role="status">
      <StatusBadge v-if="tous" size="md" tone="ok" icon="coche" label="Reconnaissance faciale autorisée" />
      <StatusBadge v-else-if="autorises.length" size="md" tone="attention" icon="info" :label="`Autorisée pour ${enumerer(autorises)} seulement`" />
      <StatusBadge v-else size="md" tone="neutre" icon="interdit" label="Reconnaissance faciale non autorisée" />
    </p>

    <p v-if="erreur" role="alert" class="m-0 flex items-start gap-2 text-[15px] font-bold leading-snug text-feu-texte">
      <BaseIcon name="alerte" :size="18" class="mt-0.5 shrink-0" /><span>{{ erreur }}</span>
    </p>

    <BaseButton v-if="!tous" block class="!whitespace-normal" :loading="enCours === 'accord'" :disabled="enCours === 'retrait'" @click="enregistrer(true)">
      J'autorise la reconnaissance faciale
    </BaseButton>
    <BaseButton v-if="autorises.length" block variant="fantome" class="!whitespace-normal" :loading="enCours === 'retrait'" :disabled="enCours === 'accord'" @click="retirer">
      Retirer mon autorisation
    </BaseButton>
    <p v-if="lignes.length > 1" class="m-0 text-sm text-encre-60">Votre choix s'applique à tous vos enfants.</p>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import StatusBadge from '../base/StatusBadge.vue';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';
import { enumerer } from './texte';

const props = defineProps({
  /** Lignes de `GET /api/parents/me` (une par enfant). */
  lignes: { type: Array, required: true },
});
/** change(consent) : le serveur a enregistré le nouveau choix. */
const emit = defineEmits(['change']);

const demander = useConfirm();
const toast = useToast();
const enCours = ref(''); // '' | 'accord' | 'retrait'
const erreur = ref('');

const avecAccord = computed(() => props.lignes.filter((p) => p.consentementBiometrie));
const autorises = computed(() => [...new Set(avecAccord.value.map((p) => p.campeur?.prenom || 'votre enfant'))]);
const tous = computed(() => props.lignes.length > 0 && avecAccord.value.length === props.lignes.length);

async function enregistrer(consent) {
  if (enCours.value) return;
  erreur.value = '';
  enCours.value = consent ? 'accord' : 'retrait';
  try {
    await axios.put('/api/parents/consent', { consent });
    emit('change', consent);
    toast.success(consent ? 'Merci, votre autorisation est enregistrée.' : 'Votre autorisation est retirée.');
  } catch {
    erreur.value = consent
      ? 'Votre autorisation n\'a pas été enregistrée. Vérifiez votre connexion, puis réessayez.'
      : 'Le retrait n\'a pas pu être confirmé. Vérifiez votre connexion, puis réessayez.';
  } finally {
    enCours.value = '';
  }
}

async function retirer() {
  const plusieurs = props.lignes.length > 1;
  const oui = await demander({
    title: 'Retirer votre autorisation ?',
    message: plusieurs ? 'Le retrait s\'applique à tous vos enfants.' : '',
    consequences: [
      plusieurs ? 'Les empreintes de leurs visages seront supprimées.' : 'L\'empreinte du visage de votre enfant sera supprimée.',
      'Les reconnaissances automatiques que l\'équipe n\'a pas encore confirmées seront effacées.',
      'Les photos déjà publiées restent dans votre album ; les prochaines seront identifiées à la main.',
      'La photo de référence déjà envoyée n\'est pas effacée par ce retrait : écrivez au camp pour la faire supprimer.',
    ],
    confirmLabel: 'Retirer mon autorisation',
    cancelLabel: 'Garder mon autorisation',
    destructive: true,
  });
  if (oui) await enregistrer(false);
}
</script>
