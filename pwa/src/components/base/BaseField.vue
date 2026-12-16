<template>
  <div class="flex flex-col gap-2" :class="onDark ? 'sur-encre' : ''">
    <label
      :for="idChamp"
      class="text-[15px] font-bold leading-snug"
      :class="[hideLabel ? 'sr-only' : '', onDark ? 'text-creme' : 'text-encre']"
    >
      {{ label }}
      <span v-if="optional" class="font-medium" :class="onDark ? 'text-encre-brume' : 'text-encre-60'"> (facultatif)</span>
    </label>

    <div class="relative flex">
      <textarea
        v-if="multiline"
        :id="idChamp"
        ref="champ"
        v-model="valeur"
        v-bind="$attrs"
        :name="name || undefined"
        :autocomplete="autocomplete || undefined"
        :placeholder="placeholder || undefined"
        :required="required || undefined"
        :disabled="disabled || undefined"
        :readonly="readonly || undefined"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="decritPar"
        class="w-full min-w-0 rounded-champ border-filet bg-papier px-4 text-base text-encre placeholder:text-encre-60 disabled:cursor-not-allowed disabled:bg-sable disabled:text-encre-60"
        :class="['min-h-[104px] py-3 leading-normal', error ? 'border-feu-texte' : 'border-encre', readonly ? '!bg-sable' : '']"
        :rows="rows"
        @blur="emit('blur', $event)"
      />
      <input
        v-else
        :id="idChamp"
        ref="champ"
        v-model="valeur"
        v-bind="$attrs"
        :name="name || undefined"
        :autocomplete="autocomplete || undefined"
        :placeholder="placeholder || undefined"
        :required="required || undefined"
        :disabled="disabled || undefined"
        :readonly="readonly || undefined"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="decritPar"
        class="w-full min-w-0 rounded-champ border-filet bg-papier px-4 text-base text-encre placeholder:text-encre-60 disabled:cursor-not-allowed disabled:bg-sable disabled:text-encre-60"
        :class="['h-champ', error ? 'border-feu-texte' : 'border-encre', readonly ? '!bg-sable' : '', $slots.after ? 'pr-14' : '']"
        :type="type"
        @blur="emit('blur', $event)"
      />
      <div v-if="$slots.after" class="sur-clair absolute inset-y-0 right-1 flex items-center">
        <slot name="after" />
      </div>
    </div>

    <p v-if="help || $slots.help" :id="idAide" class="text-[15px] leading-snug" :class="onDark ? 'text-encre-brume' : 'text-encre-60'">
      <slot name="help">{{ help }}</slot>
    </p>

    <!-- L'erreur n'est jamais portée par la couleur seule : icône + texte. -->
    <p
      v-if="error"
      :id="idErreur"
      role="alert"
      class="flex items-start gap-2 text-[15px] font-bold leading-snug"
      :class="onDark ? 'text-feu-doux' : 'text-feu-texte'"
    >
      <BaseIcon name="alerte" :size="18" stroke-width="2.2" class="mt-0.5" />
      <span>{{ error }}</span>
    </p>
  </div>
</template>

<script setup>
import { computed, ref, useSlots } from 'vue';
import BaseIcon from './BaseIcon.vue';
import { useUid } from '../../composables/useUid';

defineOptions({ inheritAttrs: false });

const props = defineProps({
  /** Libellé visible, toujours fourni (jamais un simple `placeholder`). */
  label: { type: String, required: true },
  /** Garde le libellé pour les lecteurs d'écran mais le masque à l'œil (champ de recherche). */
  hideLabel: { type: Boolean, default: false },
  type: { type: String, default: 'text' },
  /** `textarea` au lieu de `input`. */
  multiline: { type: Boolean, default: false },
  rows: { type: [Number, String], default: 4 },
  /** Texte d'aide sous le champ. */
  help: { type: String, default: '' },
  /** Message d'erreur : s'il est fourni, le champ est marqué invalide. */
  error: { type: String, default: '' },
  /** Valeur HTML `autocomplete` (email, current-password, new-password, name, one-time-code…). */
  autocomplete: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  name: { type: String, default: '' },
  id: { type: String, default: '' },
  required: { type: Boolean, default: false },
  /** Ajoute « (facultatif) » au libellé. */
  optional: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
  /** Le champ est posé sur un fond encre. */
  onDark: { type: Boolean, default: false },
});

const emit = defineEmits(['blur']);

/** v-model ; les modificateurs `.trim` et `.number` sont pris en charge par Vue. */
const valeur = defineModel({ type: [String, Number], default: '' });

const uid = useUid('champ');
const idChamp = computed(() => props.id || uid);
const idAide = `${uid}-aide`;
const idErreur = `${uid}-erreur`;
const champ = ref(null);
const slots = useSlots();

const decritPar = computed(() => {
  const ids = [];
  if (props.error) ids.push(idErreur);
  if (props.help || slots.help) ids.push(idAide);
  return ids.length ? ids.join(' ') : undefined;
});

defineExpose({
  /** Place le curseur dans le champ. */
  focus: () => champ.value?.focus(),
  /** L'élément `input` ou `textarea` natif. */
  el: champ,
});
</script>
