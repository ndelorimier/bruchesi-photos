<template>
  <BaseModal
    v-model:open="ouvert"
    title="Signaler cette photo"
    description="Votre message est envoyé à l'équipe du camp, qui vérifiera la photo. Elle reste visible d'ici là."
    :persistent="envoi"
  >
    <form :id="idForm" novalidate class="flex flex-col gap-5" @submit.prevent="envoyer">
      <fieldset class="m-0 min-w-0 border-0 p-0" :aria-describedby="erreurMotif ? idErreur : undefined">
        <legend class="mb-2 p-0 text-[15px] font-bold">Que se passe-t-il ?</legend>
        <div class="flex flex-col gap-2">
          <label
            v-for="(m, i) in MOTIFS" :key="m.valeur"
            class="flex min-h-champ cursor-pointer items-center gap-3 rounded-champ border-filet border-encre px-4 py-2"
            :class="motif === m.valeur ? 'bg-ciel' : 'bg-papier hover:bg-sable'"
          >
            <input
              v-model="motif" type="radio" :name="idForm" :value="m.valeur"
              class="h-5 w-5 shrink-0 accent-encre" :data-autofocus="i === 0 ? '' : undefined"
              @change="erreurMotif = ''"
            />
            <span class="min-w-0">
              <span class="block font-bold leading-snug">{{ m.titre }}</span>
              <span class="block text-sm leading-snug" :class="motif === m.valeur ? 'text-encre' : 'text-encre-60'">{{ m.aide }}</span>
            </span>
          </label>
        </div>
        <p v-if="erreurMotif" :id="idErreur" role="alert" class="m-0 mt-2 text-[15px] font-bold text-feu-texte">{{ erreurMotif }}</p>
      </fieldset>

      <BaseField
        v-model="commentaire" label="Un mot pour l'équipe" optional multiline rows="3" maxlength="500"
        :help="`${commentaire.length} caractères sur 500`"
      />

      <p v-if="erreur" role="alert" class="m-0 flex items-start gap-2 text-[15px] font-bold leading-snug text-feu-texte">
        <BaseIcon name="alerte" :size="18" class="mt-0.5 shrink-0" /><span>{{ erreur }}</span>
      </p>
    </form>

    <template #footer="{ close }">
      <BaseButton variant="fantome" :disabled="envoi" @click="close()">Annuler</BaseButton>
      <BaseButton type="submit" :form="idForm" :loading="envoi" loading-label="Envoi en cours">Envoyer le signalement</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';
import BaseField from '../base/BaseField.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseModal from '../base/BaseModal.vue';
import { messageErreur } from '../../composables/useAsync';
import { useToast } from '../../composables/useToast';
import { useUid } from '../../composables/useUid';

const props = defineProps({ photoId: { type: Number, required: true } });
const ouvert = defineModel('open', { type: Boolean, default: false });

const MOTIFS = [
  { valeur: 'PAS_MON_ENFANT', titre: 'Ce n\'est pas mon enfant', aide: 'La photo s\'est retrouvée dans votre album par erreur.' },
  { valeur: 'DEMANDE_RETRAIT', titre: 'Je demande le retrait de la photo', aide: 'Vous préférez qu\'elle ne soit plus en ligne.' },
  { valeur: 'AUTRE', titre: 'Autre raison', aide: 'Expliquez-nous en quelques mots ci-dessous.' },
];

const toast = useToast();
const idForm = useUid('signalement');
const idErreur = `${idForm}-erreur`;
const motif = ref('');
const commentaire = ref('');
const erreurMotif = ref('');
const erreur = ref('');
const envoi = ref(false);

watch(ouvert, (v) => {
  if (!v) return;
  motif.value = '';
  commentaire.value = '';
  erreurMotif.value = '';
  erreur.value = '';
});

function messageEchec(err) {
  switch (err?.response?.status) {
    case 403: return 'Vous n\'avez plus accès à cette photo. Elle ne peut donc pas être signalée d\'ici : écrivez au camp si elle vous inquiète.';
    case 404: return 'Cette photo n\'est plus en ligne. Il n\'y a plus rien à signaler.';
    case 429: return 'Vous avez envoyé plusieurs signalements en peu de temps. Réessayez dans une quinzaine de minutes.';
    default: return err?.response?.status === 400
      ? messageErreur(err)
      : 'L\'envoi n\'a pas fonctionné. Vérifiez votre connexion internet, puis réessayez.';
  }
}

async function envoyer() {
  if (envoi.value) return;
  erreur.value = '';
  if (!motif.value) { erreurMotif.value = 'Choisissez une raison.'; return; }
  envoi.value = true;
  try {
    const corps = { motif: motif.value };
    if (commentaire.value.trim()) corps.commentaire = commentaire.value.trim();
    const res = await axios.post(`/api/photos/${props.photoId}/signalement`, corps);
    ouvert.value = false;
    if (res.data?.dejaSignale) {
      // Le serveur garde le premier signalement tel quel : on ne laisse pas croire que le nouveau est ajouté.
      toast.info('Vous aviez déjà signalé cette photo et l\'équipe doit encore y répondre. Ce nouveau message n\'a pas été ajouté.', { duration: 10000 });
    } else {
      toast.success('Merci, votre signalement est envoyé à l\'équipe du camp.');
    }
  } catch (err) {
    erreur.value = messageEchec(err);
  } finally {
    envoi.value = false;
  }
}
</script>
