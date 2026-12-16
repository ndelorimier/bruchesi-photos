<template>
  <div class="flex flex-col gap-4">
    <p class="m-0 text-base leading-normal text-encre-60">
      Une photo claire du visage de votre enfant, seul et de face, sert de modèle pour le reconnaître. L'équipe la
      vérifie avant de s'en servir, et elle n'apparaît pas dans votre album. Elle n'est utilisée pour la
      reconnaissance automatique que si vous avez autorisé la reconnaissance faciale.
    </p>

    <BaseSelect
      v-if="enfants.length > 1" v-model="choisi" label="Photo de quel enfant ?" :options="options" :disabled="envoi"
    />

    <p v-if="enfant" class="m-0" role="status">
      <StatusBadge
        v-if="enfant.faceProfiles?.length" size="md" tone="ok" icon="coche" :label="`Photo reçue pour ${enfant.prenom}`"
      />
      <StatusBadge v-else size="md" tone="attention" icon="appareil-photo" :label="`Aucune photo pour ${enfant.prenom}`" />
    </p>

    <input
      ref="fichier" type="file" accept="image/*" class="hidden" tabindex="-1" aria-hidden="true"
      @change="uploadRef"
    />
    <BaseButton
      block variant="fantome" icon="appareil-photo" :loading="envoi" loading-label="Envoi de la photo en cours"
      :aria-describedby="erreur ? `${uid}-erreur` : `${uid}-aide`" @click="fichier.click()"
    >
      {{ enfant?.faceProfiles?.length ? 'Envoyer une autre photo' : 'Choisir une photo' }}
    </BaseButton>
    <p :id="`${uid}-aide`" class="m-0 text-sm text-encre-60">JPG, PNG, WEBP ou HEIC, 5 Mo au plus.</p>
    <p v-if="erreur" :id="`${uid}-erreur`" role="alert" class="m-0 flex items-start gap-2 text-[15px] font-bold leading-snug text-feu-texte">
      <BaseIcon name="alerte" :size="18" class="mt-0.5 shrink-0" /><span>{{ erreur }}</span>
    </p>
    <p v-if="succes" role="status" class="m-0 text-[15px] font-bold leading-snug">{{ succes }}</p>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import axios from 'axios';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseSelect from '../base/BaseSelect.vue';
import StatusBadge from '../base/StatusBadge.vue';
import { messageErreur } from '../../composables/useAsync';
import { useUid } from '../../composables/useUid';
import { deQui } from './texte';

const props = defineProps({
  /** Fiches `campeur` de `GET /api/parents/me`. */
  enfants: { type: Array, required: true },
});
/** envoyee(campeurId) : la photo est reçue par le serveur. */
const emit = defineEmits(['envoyee']);

const uid = useUid('reference');
const fichier = ref(null);
const choisi = ref(props.enfants[0]?.id ?? '');
const envoi = ref(false);
const erreur = ref('');
const succes = ref('');

const enfant = computed(() => props.enfants.find((c) => c.id === choisi.value));
const options = computed(() => props.enfants.map((c) => {
  const homonyme = props.enfants.some((a) => a.id !== c.id && a.prenom === c.prenom && a.nom === c.nom);
  const nom = `${c.prenom} ${c.nom}`;
  return { value: c.id, label: homonyme && c.semaine?.nom ? `${nom} (${c.semaine.nom})` : nom };
}));

watch(choisi, () => { erreur.value = ''; succes.value = ''; });

async function uploadRef(e) {
  const file = e.target.files[0];
  erreur.value = '';
  succes.value = '';
  if (!file) return;
  envoi.value = true;
  const cible = enfant.value;
  try {
    const form = new FormData();
    form.append('file', file);
    // Plusieurs enfants : le serveur exige campeurId (sinon 400).
    if (cible) form.append('campeurId', cible.id);
    await axios.post('/api/parents/reference-photo', form);
    if (cible) emit('envoyee', cible.id);
    succes.value = `Merci ! La photo ${cible ? `${deQui(cible.prenom)} ` : ''}est envoyée. L'équipe doit encore la vérifier.`;
  } catch (err) {
    erreur.value = err?.response?.status === 413
      ? 'Cette photo est trop lourde (5 Mo au plus). Choisissez-en une plus petite, ou une capture d\'écran de la photo.'
      : messageErreur(err, 'La photo n\'a pas pu être envoyée. Vérifiez votre connexion, puis réessayez.');
  } finally {
    envoi.value = false;
    e.target.value = ''; // permet de re-sélectionner le même fichier
  }
}
</script>
