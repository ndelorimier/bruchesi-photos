<template>
  <BaseModal v-model:open="open" title="Ajouter un campeur" description="Aucun courriel n'est envoyé : l'invitation du parent part de l'écran Parents." :persistent="enCours">
    <form :id="idForm" class="flex flex-col gap-5" novalidate @submit.prevent="ajouter">
      <div class="grid gap-5 sm:grid-cols-2">
        <BaseField v-model.trim="form.prenom" label="Prénom" autocomplete="off" required data-autofocus :error="erreurs.prenom" />
        <BaseField v-model.trim="form.nom" label="Nom" autocomplete="off" required :error="erreurs.nom" />
      </div>
      <BaseSelect v-model="form.semaineId" label="Semaine" placeholder="Choisir une semaine" :options="choix" required :error="erreurs.semaineId" />
      <div class="grid gap-5 sm:grid-cols-2">
        <BaseField v-model.trim="form.parentPrenom" label="Prénom du parent" autocomplete="off" optional />
        <BaseField v-model.trim="form.parentEmail" label="Courriel du parent" type="email" autocomplete="off" optional :error="erreurs.parentEmail" />
      </div>
      <p v-if="erreurs.general" role="alert" class="m-0 font-bold text-feu-texte">{{ erreurs.general }}</p>
    </form>
    <template #footer="{ close }">
      <BaseButton variant="fantome" :disabled="enCours" @click="close()">Annuler</BaseButton>
      <BaseButton type="submit" :form="idForm" :loading="enCours">Ajouter le campeur</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';
import BaseField from '../base/BaseField.vue';
import BaseModal from '../base/BaseModal.vue';
import BaseSelect from '../base/BaseSelect.vue';
import { messageErreur } from '../../composables/useAsync';
import { useToast } from '../../composables/useToast';
import { useUid } from '../../composables/useUid';

const props = defineProps({
  semaines: { type: Array, required: true },
  semaineInitiale: { type: [Number, String], default: '' },
});
const emit = defineEmits(['ajoute']);
const open = defineModel('open', { type: Boolean, default: false });

const toast = useToast();
const idForm = useUid('form-campeur');
const choix = computed(() => props.semaines.map((s) => ({ value: s.id, label: s.nom })));

const form = ref({});
const erreurs = ref({});
const enCours = ref(false);
watch(open, (v) => {
  if (!v) return;
  form.value = { prenom: '', nom: '', semaineId: props.semaineInitiale, parentPrenom: '', parentEmail: '' };
  erreurs.value = {};
}, { immediate: true });

async function ajouter() {
  if (enCours.value) return;
  const f = form.value;
  const e = {};
  if (!f.prenom) e.prenom = 'Entre le prénom.';
  if (!f.nom) e.nom = 'Entre le nom.';
  if (!f.semaineId) e.semaineId = 'Choisis une semaine.';
  // L'API ignore sans le dire un courriel invalide, et tout parent sans courriel : on prévient ici.
  if (f.parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.parentEmail)) e.parentEmail = 'Ce courriel est invalide.';
  else if (f.parentPrenom && !f.parentEmail) e.parentEmail = 'Ajoute le courriel du parent, ou efface son prénom.';
  erreurs.value = e;
  if (Object.keys(e).length) return;

  enCours.value = true;
  try {
    const { data } = await axios.post('/api/admin/campeurs', {
      prenom: f.prenom,
      nom: f.nom,
      semaineId: Number(f.semaineId),
      parents: f.parentEmail ? [{ prenom: f.parentPrenom, email: f.parentEmail }] : [],
    });
    const suite = data.parentsCrees ? " Son parent est ajouté : envoie l'invitation depuis l'écran Parents." : '';
    if (data.dejaExistant) toast.info(`${f.prenom} ${f.nom} était déjà dans cette semaine.${suite}`);
    else toast.success(`${f.prenom} ${f.nom} a été ajouté.${suite}`);
    open.value = false;
    emit('ajoute');
  } catch (err) {
    erreurs.value = { general: messageErreur(err, "Le campeur n'a pas pu être ajouté. Réessaie.") };
  } finally {
    enCours.value = false;
  }
}
</script>
