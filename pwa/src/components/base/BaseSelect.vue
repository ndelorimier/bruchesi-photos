<template>
  <div class="flex flex-col gap-2" :class="onDark ? 'sur-encre' : ''">
    <label
      :for="idChamp"
      class="text-[15px] font-bold leading-snug"
      :class="[hideLabel ? 'sr-only' : '', onDark ? 'text-creme' : 'text-encre']"
    >
      {{ label }}
    </label>

    <div class="relative">
      <select
        :id="idChamp"
        ref="champ"
        v-model="valeur"
        v-bind="$attrs"
        :name="name || undefined"
        :required="required || undefined"
        :disabled="disabled || undefined"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="decritPar"
        class="h-champ w-full min-w-0 cursor-pointer appearance-none rounded-champ border-filet bg-papier pl-4 pr-12 text-base text-encre disabled:cursor-not-allowed disabled:bg-sable disabled:text-encre-60"
        :class="error ? 'border-feu-texte' : 'border-encre'"
      >
        <option v-if="placeholder" value="" disabled>{{ placeholder }}</option>
        <slot>
          <option
            v-for="option in optionsNormalisees"
            :key="String(option.value)"
            :value="option.value"
            :disabled="option.disabled || undefined"
          >
            {{ option.label }}
          </option>
        </slot>
      </select>
      <BaseIcon name="chevron-bas" :size="20" stroke-width="2.4" class="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-encre" />
    </div>

    <p v-if="help || $slots.help" :id="idAide" class="text-[15px] leading-snug" :class="onDark ? 'text-encre-brume' : 'text-encre-60'">
      <slot name="help">{{ help }}</slot>
    </p>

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
  label: { type: String, required: true },
  hideLabel: { type: Boolean, default: false },
  /**
   * Choix : des chaînes, ou des objets `{ value, label, disabled? }`.
   * Les valeurs gardent leur type (un nombre reste un nombre).
   * Peut être remplacé par des `<option>` dans l'emplacement par défaut.
   */
  options: { type: Array, default: () => [] },
  /** Première ligne non sélectionnable (« Choisir une semaine »), affichée quand la valeur est ''. */
  placeholder: { type: String, default: '' },
  help: { type: String, default: '' },
  error: { type: String, default: '' },
  name: { type: String, default: '' },
  id: { type: String, default: '' },
  required: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  onDark: { type: Boolean, default: false },
});

const valeur = defineModel({ default: '' });

const optionsNormalisees = computed(() =>
  props.options.map((o) => (o !== null && typeof o === 'object' ? o : { value: o, label: String(o) })),
);

const uid = useUid('choix');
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

defineExpose({ focus: () => champ.value?.focus(), el: champ });
</script>
