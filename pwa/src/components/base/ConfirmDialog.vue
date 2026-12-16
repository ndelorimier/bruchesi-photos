<template>
  <BaseModal
    v-model:open="open"
    role="alertdialog"
    size="sm"
    :title="title"
    :description="message"
    :persistent="loading"
    :close-on-backdrop="false"
    hide-close
    @close="emit('cancel')"
  >
    <!-- Conséquences annoncées avant le geste : ce qui sera perdu, ce qui sera prévenu. -->
    <template v-if="consequences.length || $slots.default" #default>
      <slot>
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          <li v-for="(ligne, i) in consequences" :key="i" class="flex items-start gap-2 text-base leading-snug">
            <BaseIcon :name="destructive ? 'alerte' : 'info'" :size="20" class="mt-0.5" :class="destructive ? 'text-feu-texte' : 'text-encre'" />
            <span>{{ ligne }}</span>
          </li>
        </ul>
      </slot>
    </template>

    <template #footer>
      <!-- Le focus arrive sur « Annuler » : la touche Entrée ne déclenche jamais l'action par accident. -->
      <BaseButton variant="fantome" :disabled="loading" data-autofocus @click="annuler">{{ cancelLabel }}</BaseButton>
      <BaseButton :variant="destructive ? 'danger' : 'encre'" :loading="loading" @click="emit('confirm')">
        {{ confirmLabel }}
      </BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import BaseModal from './BaseModal.vue';
import BaseButton from './BaseButton.vue';
import BaseIcon from './BaseIcon.vue';

defineProps({
  /** La question, avec l'objet nommé (« Supprimer la photo de Léa ? »). */
  title: { type: String, required: true },
  /** Phrase d'explication sous le titre. */
  message: { type: String, default: '' },
  /** Conséquences, une par ligne (« Les parents ne la verront plus. »). */
  consequences: { type: Array, default: () => [] },
  /** Verbe de l'action, jamais « OK » ni « Oui » (« Supprimer la photo »). */
  confirmLabel: { type: String, required: true },
  cancelLabel: { type: String, default: 'Annuler' },
  /** Action irréversible : bouton « danger » et icônes d'alerte. */
  destructive: { type: Boolean, default: false },
  /** L'action est en cours : le bouton tourne, la fenêtre ne se ferme plus. */
  loading: { type: Boolean, default: false },
});

/**
 * confirm : le bouton d'action a été activé (la fenêtre reste ouverte : au parent de la fermer).
 * cancel  : « Annuler » ou Échap (la fenêtre est déjà fermée).
 */
const emit = defineEmits(['confirm', 'cancel']);

/** v-model:open */
const open = defineModel('open', { type: Boolean, default: false });

function annuler() {
  open.value = false;
  emit('cancel');
}
</script>
