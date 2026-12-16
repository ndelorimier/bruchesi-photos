<template>
  <BaseModal
    v-model:open="open"
    title="Enregistrer les visages"
    description="Envoie à la reconnaissance faciale les photos de référence déjà reçues. Seuls les campeurs qui ont une photo de référence et le consentement d'un parent (Loi 25) sont enregistrés."
    :persistent="enCours"
  >
    <div class="flex flex-col gap-5">
      <BaseSelect v-model="semaineId" label="Semaine" :options="choix" :disabled="enCours" data-autofocus />

      <div v-if="verification" aria-busy="true">
        <span class="sr-only" role="status">Vérification en cours</span>
        <Skeleton :lines="3" />
      </div>
      <div v-else-if="apercu && !enCours" class="rounded-bloc bg-sable p-4" role="status">
        <p class="m-0 text-lg font-extrabold">
          {{ apercu.enrolables ? `${pluriel(apercu.enrolables, 'campeur')} à enregistrer (${pluriel(apercu.imagesAEnvoyer, 'photo')})` : 'Aucun campeur à enregistrer' }}
        </p>
        <ul v-if="apercu.dejaEnroles || apercu.sansConsentement || apercu.sansPhoto" class="m-0 mt-2 flex flex-col gap-1 pl-5">
          <li v-if="apercu.dejaEnroles">{{ apercu.dejaEnroles }} déjà enregistrés</li>
          <li v-if="apercu.sansConsentement">{{ apercu.sansConsentement }} avec photo mais sans consentement : ignorés</li>
          <li v-if="apercu.sansPhoto">{{ apercu.sansPhoto }} avec consentement mais sans photo de référence</li>
        </ul>
      </div>

      <div v-if="enCours">
        <label :for="idProgres" class="font-bold" role="status">{{ etape }}</label>
        <progress :id="idProgres" class="barre mt-2 block h-3 w-full" :max="total || 1" :value="faits" />
        <p class="m-0 mt-2 text-[15px] text-encre-60">Garde cette page ouverte jusqu'à la fin.</p>
      </div>

      <p v-if="resultat" role="status" class="m-0 font-bold">{{ resultat }}</p>
      <p v-if="erreur" role="alert" class="m-0 flex items-start gap-2 font-bold text-feu-texte">
        <BaseIcon name="alerte" :size="20" class="mt-0.5" />{{ erreur }}
      </p>
    </div>

    <template #footer="{ close }">
      <BaseButton variant="fantome" :disabled="enCours" @click="close()">Fermer</BaseButton>
      <BaseButton v-if="!apercu && !verification && !enCours" icon="recharger" @click="verifier">Vérifier de nouveau</BaseButton>
      <BaseButton v-else :disabled="!apercu?.enrolables" :loading="enCours" @click="enroler">Enregistrer les visages</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseModal from '../base/BaseModal.vue';
import BaseSelect from '../base/BaseSelect.vue';
import Skeleton from '../base/Skeleton.vue';
import { messageErreur } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';
import { useUid } from '../../composables/useUid';
import { pluriel } from './formats';

const props = defineProps({
  semaines: { type: Array, required: true },
  semaineInitiale: { type: [Number, String], default: '' },
});
const emit = defineEmits(['enrole']);
const open = defineModel('open', { type: Boolean, default: false });

const TAILLE_LOT = 4;
const URL = '/api/admin/enroll-campeurs';

const toast = useToast();
const confirmer = useConfirm();
const idProgres = useUid('progres');

const semaineId = ref('');
const choix = computed(() => [{ value: '', label: 'Toutes les semaines' }, ...props.semaines.map((s) => ({ value: s.id, label: s.nom }))]);
const portee = () => (semaineId.value ? { semaineId: Number(semaineId.value) } : {});

const apercu = ref(null);
const verification = ref(false);
const enCours = ref(false);
const etape = ref('');
const faits = ref(0);
const total = ref(0);
const resultat = ref('');
const erreur = ref('');
let appel = 0;

// L'aperçu suit la semaine choisie : jamais d'enregistrement sur une autre portée que celle montrée.
async function verifier() {
  const n = ++appel;
  apercu.value = null; resultat.value = ''; erreur.value = '';
  verification.value = true;
  try {
    const { data } = await axios.post(URL, portee());
    if (n === appel) apercu.value = data.apercu;
  } catch (err) {
    if (n === appel) erreur.value = messageErreur(err, 'La vérification a échoué. Réessaie.');
  } finally {
    if (n === appel) verification.value = false;
  }
}
watch(open, (v) => {
  if (!v) return;
  if (semaineId.value === props.semaineInitiale) verifier();
  else semaineId.value = props.semaineInitiale; // le changement lance la vérification
});
watch(semaineId, verifier);

async function enroler() {
  const ids = apercu.value?.eligibleIds || [];
  if (!ids.length) return;
  const oui = await confirmer({
    title: `Enregistrer le visage de ${pluriel(ids.length, 'campeur')} ?`,
    confirmLabel: 'Enregistrer les visages',
    consequences: [
      `${pluriel(apercu.value.imagesAEnvoyer, 'photo')} de référence seront envoyées à la reconnaissance faciale.`,
      'Les photos en attente d\'approbation seront ensuite analysées de nouveau.',
    ],
  });
  if (!oui) return;

  const base = portee(); // portée figée au lancement
  enCours.value = true; erreur.value = ''; resultat.value = '';
  faits.value = 0; total.value = ids.length;
  let enroles = 0, images = 0, echecs = 0;
  try {
    // Petits lots : chaque requête reste courte (limite d'environ 100 s de Cloudflare).
    for (let i = 0; i < ids.length; i += TAILLE_LOT) {
      etape.value = `${i} sur ${pluriel(ids.length, 'campeur')}`;
      const { data } = await axios.post(URL, { ...base, commit: true, campeurIds: ids.slice(i, i + TAILLE_LOT) });
      enroles += data.enroles || 0;
      images += data.imagesAjoutees || 0;
      echecs += data.erreurs?.length || 0;
      faits.value = Math.min(i + TAILLE_LOT, ids.length);
    }
    // Relance de l'analyse des photos en attente, une seule fois à la fin.
    etape.value = "Relance de l'analyse des photos en attente";
    const { data } = await axios.post(URL, { ...base, reprocess: true });
    const phrases = [`${pluriel(enroles, 'campeur enregistré', 'campeurs enregistrés')} avec ${pluriel(images, 'photo')}.`];
    if (data.retraitees) phrases.push(`${pluriel(data.retraitees, 'photo')} en attente à réanalyser.`);
    if (echecs) phrases.push(`${pluriel(echecs, 'campeur')} en échec, le plus souvent parce que la photo de référence ne montre pas de visage détectable.`);
    apercu.value = null;
    resultat.value = phrases.join(' ');
    toast.success('Enregistrement des visages terminé.');
  } catch (err) {
    apercu.value = null;
    erreur.value = `${messageErreur(err, "L'enregistrement s'est interrompu.")} ${pluriel(enroles, 'campeur')} déjà fait. Tu peux relancer sans risque de doublon.`;
  } finally {
    enCours.value = false;
    emit('enrole');
  }
}
</script>

<style scoped>
.barre { appearance: none; border: 2px solid var(--encre); border-radius: var(--rayon-pastille); background: var(--papier); overflow: hidden; }
.barre::-webkit-progress-bar { background: var(--papier); }
.barre::-webkit-progress-value { background: var(--encre); }
.barre::-moz-progress-bar { background: var(--encre); }
</style>
