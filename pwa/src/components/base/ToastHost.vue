<template>
  <!-- Monté une seule fois dans App.vue. La zone existe en permanence : un lecteur
       d'écran n'annonce que ce qui est AJOUTÉ à une zone `role="status"` déjà présente. -->
  <Teleport to="body">
    <div
      role="status"
      aria-live="polite"
      aria-atomic="false"
      data-hors-piege
      class="sur-encre pointer-events-none fixed inset-x-0 z-toast flex flex-col items-center gap-2 px-3"
      :style="{ bottom: 'calc(max(var(--nav-haut, 0px), env(safe-area-inset-bottom)) + 12px)' }"
    >
      <TransitionGroup
        enter-active-class="motion-safe:transition motion-safe:duration-200 motion-safe:ease-sortie"
        leave-active-class="motion-safe:transition motion-safe:duration-150"
        enter-from-class="opacity-0 motion-safe:translate-y-2"
        leave-to-class="opacity-0"
      >
        <div
          v-for="m in visibles"
          :key="m.id"
          class="pointer-events-auto flex min-h-[56px] w-full max-w-md items-center gap-2 rounded-[28px] border-filet border-creme bg-encre py-1.5 pl-4 pr-1.5 text-[15px] font-bold leading-snug text-creme"
          @mouseenter="toast.pause(m.id)"
          @mouseleave="toast.resume(m.id)"
          @focusin="toast.pause(m.id)"
          @focusout="toast.resume(m.id)"
        >
          <!-- Le ton n'est jamais porté par la couleur seule : icône + préfixe lu. -->
          <BaseIcon v-if="m.tone === 'succes'" name="coche" :size="20" stroke-width="2.4" class="text-feu" />
          <BaseIcon v-else-if="m.tone === 'erreur'" name="alerte" :size="20" stroke-width="2.2" class="text-feu-doux" />
          <p class="m-0 min-w-0 flex-1 py-1.5">
            <span v-if="m.tone === 'erreur'" class="sr-only">Erreur : </span>{{ m.message }}
          </p>
          <button
            v-if="m.action"
            type="button"
            class="min-h-cible shrink-0 cursor-pointer rounded-pastille border-0 bg-feu px-4 text-sm font-extrabold text-encre hover:bg-feu-survol"
            @click="toast.runAction(m.id)"
          >
            {{ m.action.label }}
          </button>
          <button
            type="button"
            class="flex h-cible w-cible shrink-0 cursor-pointer items-center justify-center rounded-pastille border-0 bg-transparent text-creme hover:bg-encre-survol"
            @click="toast.dismiss(m.id)"
          >
            <BaseIcon name="fermer" :size="20" stroke-width="2.4" />
            <span class="sr-only">Fermer le message</span>
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<script setup>
import { computed } from 'vue';
import BaseIcon from './BaseIcon.vue';
import { useToast } from '../../composables/useToast';

const toast = useToast();
const visibles = computed(() => toast.toasts.slice(0, toast.maxVisibles));
</script>
