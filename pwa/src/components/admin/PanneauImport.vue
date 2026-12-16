<template>
  <BaseModal
    v-model:open="open"
    size="lg"
    title="Importer une semaine"
    description="Fichier CampBrain « Camper Applications », au format .xlsx. Un aperçu s'affiche avant tout enregistrement."
    :persistent="!!enCours"
  >
    <div class="flex flex-col gap-5">
      <BaseSelect v-model="semaineId" label="Semaine" placeholder="Choisir une semaine" :options="choix" :disabled="!!enCours" data-autofocus />

      <!-- Pas de champ de fichier dans les composants de base : champ natif, libellé habillé en bouton. -->
      <div class="relative">
        <input
          :id="idFichier"
          type="file"
          accept=".xlsx"
          class="peer sr-only"
          :disabled="!semaineId || !!enCours"
          @change="apercevoir"
        />
        <label
          :for="idFichier"
          class="flex min-h-champ items-center justify-center gap-2 rounded-champ border-filet border-dashed border-encre px-4 py-3 text-center font-extrabold peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-[3px] peer-focus-visible:outline-encre"
          :class="semaineId && !enCours ? 'cursor-pointer hover:bg-sable' : 'cursor-not-allowed bg-sable text-encre-60'"
        >
          <BaseIcon name="dossier" :size="20" />
          <span class="min-w-0 break-words">{{ libelleFichier }}</span>
        </label>
      </div>

      <p v-if="erreur" role="alert" class="m-0 flex items-start gap-2 font-bold text-feu-texte">
        <BaseIcon name="alerte" :size="20" class="mt-0.5" />{{ erreur }}
      </p>

      <section v-if="apercu" aria-labelledby="titre-apercu" class="rounded-bloc bg-sable p-4">
        <h3 id="titre-apercu" class="m-0 text-base font-extrabold">Aperçu pour « {{ apercu.semaine }} » ({{ pluriel(apercu.total, 'ligne') }})</h3>
        <ul class="m-0 mt-2 flex flex-col gap-1 pl-5">
          <li><strong>{{ pluriel(apercu.campeursCrees, 'campeur') }}</strong> à créer<template v-if="apercu.campeursExistants">, {{ apercu.campeursExistants }} déjà dans la semaine</template></li>
          <li><strong>{{ pluriel(apercu.parentsLies, 'lien parent', 'liens parents') }}</strong> à créer<template v-if="apercu.nouveauxParents">, dont {{ pluriel(apercu.nouveauxParents, 'nouveau courriel', 'nouveaux courriels') }}</template></li>
          <li v-if="apercu.sansParent">{{ pluriel(apercu.sansParent, 'campeur') }} sans courriel de parent</li>
          <li>Aucun courriel envoyé : les invitations partent de l'écran Parents</li>
        </ul>
        <div v-if="apercu.ignorees.length" class="mt-3">
          <p class="m-0 font-extrabold">{{ pluriel(apercu.ignorees.length, 'ligne ignorée', 'lignes ignorées') }}</p>
          <ul class="m-0 mt-1 pl-5">
            <li v-for="ig in apercu.ignorees.slice(0, 5)" :key="ig.ligne">Ligne {{ ig.ligne }} : {{ ig.raison }}</li>
            <li v-if="apercu.ignorees.length > 5">et {{ apercu.ignorees.length - 5 }} de plus</li>
          </ul>
        </div>
      </section>
    </div>

    <template #footer="{ close }">
      <BaseButton variant="fantome" :disabled="!!enCours" @click="close()">Annuler</BaseButton>
      <BaseButton :disabled="!apercu || rienAFaire" :loading="enCours === 'import'" @click="importer">
        {{ rienAFaire ? 'Rien à importer' : 'Importer' }}
      </BaseButton>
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
import { messageErreur } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';
import { useUid } from '../../composables/useUid';
import { pluriel } from './formats';

const props = defineProps({
  semaines: { type: Array, required: true },
  /** Semaine proposée à l'ouverture (filtre de la liste). */
  semaineInitiale: { type: [Number, String], default: '' },
});
const emit = defineEmits(['importe']);
const open = defineModel('open', { type: Boolean, default: false });

const toast = useToast();
const confirmer = useConfirm();
const idFichier = useUid('fichier');

const semaineId = ref('');
const fichier = ref(null);
const apercu = ref(null);
const erreur = ref('');
const enCours = ref(''); // '' | 'lecture' | 'import'

const choix = computed(() => props.semaines.map((s) => ({ value: s.id, label: s.nom })));
const rienAFaire = computed(() => !!apercu.value && !apercu.value.campeursCrees && !apercu.value.parentsLies);
const libelleFichier = computed(() => {
  if (!semaineId.value) return "Choisis d'abord une semaine";
  if (enCours.value === 'lecture') return 'Lecture du fichier';
  return fichier.value ? `${fichier.value.name} (changer)` : 'Choisir le fichier .xlsx';
});

function vider() { fichier.value = null; apercu.value = null; erreur.value = ''; }
watch(open, (v) => { if (v) { vider(); semaineId.value = props.semaineInitiale; } }, { immediate: true });
// L'aperçu ne vaut que pour la semaine choisie au moment de la lecture.
watch(semaineId, vider);

function corps(commit) {
  const form = new FormData();
  form.append('file', fichier.value);
  form.append('semaineId', semaineId.value);
  if (commit) form.append('commit', 'true');
  return form;
}

async function apercevoir(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !semaineId.value) return;
  vider();
  fichier.value = f;
  enCours.value = 'lecture';
  try {
    apercu.value = (await axios.post('/api/admin/import-xlsx', corps(false))).data;
  } catch (err) {
    fichier.value = null;
    erreur.value = messageErreur(err, "Le fichier n'a pas pu être lu. Vérifie que c'est bien l'export .xlsx de CampBrain.");
  } finally {
    enCours.value = '';
  }
}

async function importer() {
  const a = apercu.value;
  const oui = await confirmer({
    title: `Importer dans « ${a.semaine} » ?`,
    confirmLabel: 'Importer',
    consequences: [
      `${pluriel(a.campeursCrees, 'campeur')} et ${pluriel(a.parentsLies, 'lien parent', 'liens parents')} seront créés.`,
      'Aucun courriel ne sera envoyé.',
      "Il n'y a pas d'annulation en bloc : une erreur se corrige campeur par campeur.",
    ],
  });
  if (!oui) return;
  enCours.value = 'import';
  erreur.value = '';
  try {
    const r = (await axios.post('/api/admin/import-xlsx', corps(true))).data;
    toast.success(`Import terminé : ${pluriel(r.campeursCrees, 'campeur')} et ${pluriel(r.parentsLies, 'lien parent', 'liens parents')} créés. Envoie les invitations depuis l'écran Parents.`, { duration: 10000 });
    open.value = false;
    emit('importe');
  } catch (err) {
    erreur.value = messageErreur(err, "L'import a échoué. Tu peux le relancer : les campeurs déjà créés ne seront pas doublés.");
  } finally {
    enCours.value = '';
  }
}
</script>
