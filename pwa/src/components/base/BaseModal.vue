<template>
  <Teleport to="body">
    <Transition
      enter-active-class="motion-safe:transition-opacity motion-safe:duration-200"
      leave-active-class="motion-safe:transition-opacity motion-safe:duration-150"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
      @after-leave="emit('closed')"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-modale flex justify-center bg-encre/90"
        :class="position === 'bas' ? 'items-end' : 'items-end p-4 sm:items-center'"
        @mousedown.self="clicVoile"
      >
        <div
          ref="panneau"
          :role="role"
          aria-modal="true"
          :aria-labelledby="idTitre"
          :aria-describedby="description || $slots.description ? idDescription : undefined"
          tabindex="-1"
          class="sur-clair flex w-full flex-col border-filet border-encre bg-papier text-encre outline-none focus-visible:shadow-none"
          :class="[
            LARGEURS[size],
            position === 'bas'
              ? 'max-h-[calc(100dvh-24px)] rounded-t-bloc border-b-0'
              : 'max-h-[calc(100dvh-32px)] rounded-bloc',
          ]"
        >
          <div class="flex items-start justify-between gap-3 px-5 pt-5">
            <div class="min-w-0 flex-1">
              <h2 :id="idTitre" class="m-0 text-xl font-extrabold leading-tight tracking-titre" :class="hideTitle ? 'sr-only' : ''">
                <slot name="title">{{ title }}</slot>
              </h2>
              <p v-if="description || $slots.description" :id="idDescription" class="m-0 mt-2 text-base leading-normal text-encre-60">
                <slot name="description">{{ description }}</slot>
              </p>
            </div>
            <button
              v-if="!persistent && !hideClose"
              type="button"
              class="-mr-2 -mt-2 flex h-cible w-cible shrink-0 cursor-pointer items-center justify-center rounded-pastille border-0 bg-transparent text-encre hover:bg-sable"
              @click="fermer('bouton')"
            >
              <BaseIcon name="fermer" :size="22" stroke-width="2.4" />
              <span class="sr-only">Fermer</span>
            </button>
          </div>

          <div v-if="$slots.default" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
            <slot :close="fermer" />
          </div>

          <div
            v-if="$slots.footer"
            class="flex flex-col-reverse gap-3 px-5 pt-2 sm:flex-row sm:justify-end"
            :style="{ paddingBottom: position === 'bas' ? 'calc(20px + env(safe-area-inset-bottom))' : '20px' }"
          >
            <slot name="footer" :close="fermer" />
          </div>
          <div v-else :style="{ height: position === 'bas' ? 'env(safe-area-inset-bottom)' : '4px' }" />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script>
// État partagé par toutes les fenêtres : pile des fenêtres ouvertes (seule celle
// du dessus répond au clavier) et verrou de défilement de la page.
const pile = [];
let debordementInitial = '';
let margeInitiale = '';

function verrouillerPage() {
  if (pile.length !== 1) return;
  const corps = document.body;
  debordementInitial = corps.style.overflow;
  margeInitiale = corps.style.paddingRight;
  // Compense la disparition de la barre de défilement (ordinateur) : pas de saut de mise en page.
  const barre = window.innerWidth - document.documentElement.clientWidth;
  if (barre > 0) corps.style.paddingRight = `${barre}px`;
  corps.style.overflow = 'hidden';
}

function libererPage() {
  if (pile.length !== 0) return;
  document.body.style.overflow = debordementInitial;
  document.body.style.paddingRight = margeInitiale;
}

// Largeur maximale selon `size`.
const LARGEURS = { sm: 'max-w-[400px]', md: 'max-w-[520px]', lg: 'max-w-[720px]' };

const FOCALISABLES =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
</script>

<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import BaseIcon from './BaseIcon.vue';
import { useUid } from '../../composables/useUid';

const props = defineProps({
  /** Titre de la fenêtre : il lui sert de nom accessible. Remplaçable par l'emplacement `title`. */
  title: { type: String, default: '' },
  /** Garde le titre pour les lecteurs d'écran mais le masque à l'œil. */
  hideTitle: { type: Boolean, default: false },
  /** Phrase d'explication sous le titre (reliée par `aria-describedby`). */
  description: { type: String, default: '' },
  /** Largeur maximale : sm (400 px), md (520 px), lg (720 px). */
  size: { type: String, default: 'md', validator: (v) => ['sm', 'md', 'lg'].includes(v) },
  /** centre : fenêtre centrée (collée en bas sur téléphone) ; bas : panneau accroché au bas de l'écran. */
  position: { type: String, default: 'centre', validator: (v) => ['centre', 'bas'].includes(v) },
  /** `dialog`, ou `alertdialog` pour une confirmation qui exige une réponse. */
  role: { type: String, default: 'dialog', validator: (v) => ['dialog', 'alertdialog'].includes(v) },
  /** Ni Échap, ni clic sur le voile, ni bouton Fermer : il faut répondre (traitement en cours). */
  persistent: { type: Boolean, default: false },
  /** Un clic sur le voile ferme la fenêtre (jamais si `persistent`). */
  closeOnBackdrop: { type: Boolean, default: true },
  /** Retire le bouton Fermer de l'en-tête (la fenêtre garde Échap et ses propres boutons). */
  hideClose: { type: Boolean, default: false },
});

const emit = defineEmits(['close', 'closed']);

/** v-model:open */
const open = defineModel('open', { type: Boolean, default: false });

const uid = useUid('fenetre');
const idTitre = `${uid}-titre`;
const idDescription = `${uid}-description`;
const panneau = ref(null);
const jeton = {};
let origine = null;

function estAuDessus() {
  return pile[pile.length - 1] === jeton;
}

function focalisables() {
  if (!panneau.value) return [];
  return [...panneau.value.querySelectorAll(FOCALISABLES)].filter(
    (el) => el.getClientRects().length > 0 && !el.closest('[inert]'),
  );
}

/** Ferme la fenêtre. `raison` : 'echap', 'voile', 'bouton' ou une valeur libre. */
function fermer(raison = 'programme') {
  if (!open.value) return;
  open.value = false;
  emit('close', raison);
}

function clicVoile() {
  if (!props.persistent && props.closeOnBackdrop) fermer('voile');
}

function auClavier(e) {
  if (!estAuDessus()) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (!props.persistent) fermer('echap');
    return;
  }
  if (e.key !== 'Tab') return;
  // Piège de focus : Tab et Maj+Tab tournent à l'intérieur de la fenêtre.
  const liste = focalisables();
  if (!liste.length) {
    e.preventDefault();
    panneau.value?.focus();
    return;
  }
  const premier = liste[0];
  const dernier = liste[liste.length - 1];
  const actif = document.activeElement;
  if (e.shiftKey && (actif === premier || !panneau.value.contains(actif))) {
    e.preventDefault();
    dernier.focus();
  } else if (!e.shiftKey && (actif === dernier || !panneau.value.contains(actif))) {
    e.preventDefault();
    premier.focus();
  }
}

// Le focus sorti de la fenêtre (clic, lecteur d'écran) y est ramené.
function auFocus(e) {
  if (!estAuDessus() || !panneau.value || panneau.value.contains(e.target)) return;
  // Les messages (ToastHost) restent utilisables par-dessus une fenêtre.
  if (e.target instanceof Element && e.target.closest('[data-hors-piege]')) return;
  (focalisables()[0] || panneau.value).focus();
}

function ouvrir() {
  origine = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  pile.push(jeton);
  verrouillerPage();
  document.addEventListener('keydown', auClavier, true);
  document.addEventListener('focusin', auFocus, true);
  nextTick(() => {
    if (!panneau.value) return;
    // Focus initial : l'élément marqué `data-autofocus`, sinon la fenêtre elle-même
    // (le lecteur d'écran annonce alors son titre et sa description).
    const cible = panneau.value.querySelector('[data-autofocus]');
    (cible || panneau.value).focus();
  });
}

function refermer() {
  const i = pile.indexOf(jeton);
  if (i === -1) return;
  pile.splice(i, 1);
  document.removeEventListener('keydown', auClavier, true);
  document.removeEventListener('focusin', auFocus, true);
  libererPage();
  // Retour du focus à l'élément qui avait ouvert la fenêtre, s'il existe encore.
  const cible = origine;
  origine = null;
  if (cible && document.contains(cible)) cible.focus({ preventScroll: true });
}

watch(open, (v) => (v ? ouvrir() : refermer()), { immediate: true, flush: 'post' });
onBeforeUnmount(refermer);

defineExpose({ close: fermer, el: panneau });
</script>
