<template>
  <div
    ref="racine"
    role="dialog"
    aria-modal="true"
    aria-label="Visionneuse de photos"
    tabindex="-1"
    class="sur-encre fixed inset-0 z-50 flex touch-none select-none flex-col overscroll-contain bg-encre text-creme outline-none focus-visible:shadow-none"
  >
    <!-- Barre du haut -->
    <div class="flex shrink-0 items-center justify-between px-2.5 py-2.5"
      style="padding-top: calc(10px + env(safe-area-inset-top))">
      <button
        type="button" aria-label="Fermer et revenir à la galerie"
        class="flex h-cible w-cible cursor-pointer items-center justify-center rounded-pastille border-0 bg-transparent text-creme hover:bg-encre-survol"
        @click="fermer"
      ><BaseIcon name="fermer" stroke-width="2.2" /></button>
      <p aria-hidden="true" class="m-0 text-lg font-extrabold tabular-nums">
        {{ index + 1 }} <span class="text-encre-brume">/ {{ photos.length }}</span>
      </p>
      <span class="w-cible" />
    </div>
    <p class="sr-only" aria-live="polite" aria-atomic="true">
      Photo {{ index + 1 }} sur {{ photos.length }}. {{ noms }}. {{ dateStr }}
    </p>

    <!-- Zone image (zoom pincer / double-tap, balayage pour naviguer) -->
    <div
      ref="zone"
      class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
      @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp"
      @dblclick="onDblClick" @wheel.prevent="onWheel"
    >
      <img
        v-if="objUrl"
        ref="imgEl"
        :src="objUrl"
        :alt="noms ? `Photo de ${noms}` : 'Photo du camp'"
        class="max-h-full max-w-full object-contain will-change-transform"
        :class="{ 'motion-safe:transition-transform motion-safe:duration-200': !gesteEnCours }"
        :style="{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }"
        draggable="false"
      />
      <div v-else-if="erreurImg" role="alert" class="flex flex-col items-center gap-3 px-8 text-center">
        <p class="m-0 text-base">Cette photo n'a pas pu être chargée.</p>
        <BaseButton variant="fantome" size="sm" icon="recharger" on-dark @click="charger(index)">Réessayer</BaseButton>
      </div>
      <div v-else aria-busy="true" class="h-full w-full max-w-3xl p-4"><Skeleton shape="block" height="100%" class="opacity-20" /></div>

      <!-- Flèches (ordinateur surtout ; sur mobile on balaie) -->
      <button v-if="index > 0" type="button" aria-label="Photo précédente" class="fleche left-2" @click.stop="precedente">
        <BaseIcon name="chevron-gauche" :size="22" stroke-width="2.4" />
      </button>
      <button v-if="index < photos.length - 1" type="button" aria-label="Photo suivante" class="fleche right-2" @click.stop="suivante">
        <BaseIcon name="chevron-droite" :size="22" stroke-width="2.4" />
      </button>
    </div>

    <!-- Légende et actions -->
    <div class="shrink-0 px-6 pt-4" style="padding-bottom: calc(12px + env(safe-area-inset-bottom))">
      <div class="mx-auto flex max-w-5xl flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div class="min-w-0">
          <p v-if="noms" class="m-0 truncate text-[19px] font-extrabold leading-snug tracking-titre">{{ noms }}</p>
          <p v-if="dateStr" class="m-0 text-[15px] leading-snug text-encre-brume">{{ dateStr }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div class="flex w-full gap-2.5 sm:w-auto">
            <BaseButton variant="feu" icon="telecharger" class="flex-1 !px-4" on-dark :loading="dlBusy" loading-label="Téléchargement en cours" @click="telecharger">
              Enregistrer
            </BaseButton>
            <BaseButton v-if="partagePossible" variant="fantome" icon="partager" class="flex-1 !px-4" on-dark :loading="partageBusy" loading-label="Préparation du partage" @click="partager">
              Partager
            </BaseButton>
          </div>
          <BaseButton variant="lien" size="sm" on-dark @click="signalementOuvert = true">Signaler cette photo</BaseButton>
        </div>
      </div>
    </div>

    <SignalementModal v-if="photo" v-model:open="signalementOuvert" :photo-id="photo.id" />
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import axios from 'axios';
import BaseButton from './base/BaseButton.vue';
import BaseIcon from './base/BaseIcon.vue';
import Skeleton from './base/Skeleton.vue';
import SignalementModal from './parents/SignalementModal.vue';
import { datePhoto, enumerer, heureEnLettres, jourEnLettres, prenomsPhoto } from './parents/texte';
import { useToast } from '../composables/useToast';

const props = defineProps({
  photos: { type: Array, required: true },
  startIndex: { type: Number, default: 0 },
});
const emit = defineEmits(['close']);

const index = ref(Math.min(Math.max(props.startIndex, 0), props.photos.length - 1));
const objUrl = ref('');
const erreurImg = ref(false);
const dlBusy = ref(false);
const partageBusy = ref(false);
const signalementOuvert = ref(false);
const toast = useToast();
const racine = ref(null);
const zone = ref(null);
const imgEl = ref(null);

const estIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const photo = computed(() => props.photos[index.value]);
const noms = computed(() => enumerer(prenomsPhoto(photo.value)));
const dateStr = computed(() => {
  const d = datePhoto(photo.value);
  return d ? `Publiée : ${jourEnLettres(d).toLowerCase()} · ${heureEnLettres(d)}` : '';
});

// ————— Chargement des images —————
// Affichage = variante « medium » (légère, ~10× plus petite que l'originale :
// vital en cellulaire). Téléchargement = originale. Cache LRU borné (les blobs
// pleine résolution pèsent lourd en RAM sur iOS) + déduplication des requêtes
// en vol (sinon : double téléchargement du même fichier et object URL orphelin
// jamais révoqué quand on balaie plus vite que le réseau).
const cache = new Map();   // `${id}:m|o` → object URL
const enVol = new Map();   // `${id}:m|o` → Promise<object URL>
const MAX_CACHE = 8;
let fermee = false;

function cachePut(cle, url) {
  const ancien = cache.get(cle);
  if (ancien && ancien !== url) URL.revokeObjectURL(ancien);
  cache.set(cle, url);
  while (cache.size > MAX_CACHE) {
    const [vieuxCle, vieuxUrl] = cache.entries().next().value;
    if (vieuxUrl === objUrl.value) break; // jamais évincer l'image affichée
    cache.delete(vieuxCle);
    URL.revokeObjectURL(vieuxUrl);
  }
}

function fetchVariante(p, variante) {
  const cle = `${p.id}:${variante}`;
  if (cache.has(cle)) return Promise.resolve(cache.get(cle));
  if (enVol.has(cle)) return enVol.get(cle);
  const chemin = variante === 'm' ? `/api/photos/file/${p.id}/medium` : `/api/photos/file/${p.id}`;
  const prom = axios.get(chemin, { responseType: 'blob' })
    .then(res => {
      enVol.delete(cle);
      const url = URL.createObjectURL(res.data);
      if (fermee) { URL.revokeObjectURL(url); throw new Error('visionneuse fermée'); }
      cachePut(cle, url);
      return url;
    })
    .catch(err => { enVol.delete(cle); throw err; });
  enVol.set(cle, prom);
  return prom;
}

let requeteEnCours = 0;

async function charger(i) {
  const p = props.photos[i];
  if (!p) return;
  erreurImg.value = false;
  objUrl.value = cache.get(`${p.id}:m`) || '';
  if (!objUrl.value) {
    const jeton = ++requeteEnCours;
    try {
      const url = await fetchVariante(p, 'm');
      if (jeton === requeteEnCours && index.value === i) objUrl.value = url;
    } catch {
      if (jeton === requeteEnCours && index.value === i) erreurImg.value = true;
    }
  }
  // Précharge les voisines (mediums seulement) pour une navigation fluide.
  for (const j of [i + 1, i - 1]) {
    const v = props.photos[j];
    if (v) fetchVariante(v, 'm').catch(() => {});
  }
}

// Pas de `immediate` ici : `resetZoom` lit des refs déclarées plus bas, l'appel échouait
// à l'ouverture et la première photo ne se chargeait pas.
watch(index, i => { resetZoom(); charger(i); });
charger(index.value);

function fermer() { emit('close'); }
function precedente() { if (index.value > 0) index.value--; }
function suivante() { if (index.value < props.photos.length - 1) index.value++; }

// Partage de fichiers par la feuille du téléphone (absent de la plupart des ordinateurs).
const partagePossible = (() => {
  try {
    return !!navigator.canShare?.({ files: [new File([''], 'photo.jpg', { type: 'image/jpeg' })] });
  } catch { return false; }
})();

// Dernière originale reçue, gardée en mémoire : si le téléphone refuse le partage parce
// que le téléchargement a été trop long, un second toucher partage aussitôt.
let dernierFichier = null; // { id, fichier }

async function fichierOriginal(p) {
  if (dernierFichier?.id === p.id) return dernierFichier.fichier;
  const res = await axios.get(`/api/photos/file/${p.id}`, { responseType: 'blob' });
  const fichier = new File([res.data], `bruchesi-photo-${p.id}.jpg`, { type: res.data.type || 'image/jpeg' });
  dernierFichier = { id: p.id, fichier };
  return fichier;
}

// « Enregistrer » : sur iPhone/iPad, <a download> d'un object URL est peu fiable
// (silencieux en PWA installée, jamais dans Photos). La feuille de partage
// native permet « Enregistrer l'image » → Photos. Repli : téléchargement classique.
async function telecharger() {
  dlBusy.value = true;
  try {
    const fichier = await fichierOriginal(photo.value);
    if (estIOS && navigator.canShare?.({ files: [fichier] })) {
      try {
        await navigator.share({ files: [fichier] });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return; // le parent a annulé la feuille
        // NotAllowedError (activation expirée) ou autre → repli téléchargement
      }
    }
    const url = URL.createObjectURL(fichier);
    const a = document.createElement('a');
    a.href = url;
    a.download = fichier.name;
    a.click();
    // Révocation différée : Safari lit l'URL blob APRÈS le click.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    toast.error('La photo n\'a pas pu être enregistrée. Vérifiez votre connexion, puis réessayez.');
  } finally {
    dlBusy.value = false;
  }
}

async function partager() {
  partageBusy.value = true;
  try {
    const fichier = await fichierOriginal(photo.value);
    await navigator.share({ files: [fichier] });
  } catch (err) {
    if (err?.name === 'AbortError') return; // le parent a fermé la feuille de partage
    if (err?.name === 'NotAllowedError') toast.info('La photo est prête : touchez « Partager » encore une fois.');
    else toast.error('Le partage n\'a pas fonctionné. Vérifiez votre connexion, puis réessayez.');
  } finally {
    partageBusy.value = false;
  }
}

// ————— Zoom & gestes —————
const scale = ref(1);
const tx = ref(0);
const ty = ref(0);
const gesteEnCours = ref(false);
const MAX_SCALE = 4;

const pointeurs = new Map(); // pointerId → {x, y}
let pinch = null;            // {dist0, scale0, tx0, ty0, mx, my}
let pan = null;              // {x0, y0, tx0, ty0}
let swipe = null;            // {x0, y0, t0}
let tapCand = null;          // {id, x, y, t} — candidat tap (tactile) invalidé au moindre déplacement
let dernierTap = null;       // {x, y, t} — pour détecter le double-tap au RELÂCHEMENT
let doubleTapTactile = 0;    // évite que le dblclick synthétique re-bascule le zoom

function resetZoom() { scale.value = 1; tx.value = 0; ty.value = 0; }

// Borne le pan sur la taille RENDUE de l'image (object-contain : une photo
// portrait n'occupe qu'une partie de la zone) — clientWidth/Height ne sont pas
// affectés par transform, donc taille zoomée = clientWidth × scale.
function clampPan() {
  const el = zone.value;
  const im = imgEl.value;
  if (!el) return;
  const w = (im?.clientWidth || el.clientWidth) * scale.value;
  const h = (im?.clientHeight || el.clientHeight) * scale.value;
  const maxX = Math.max(0, (w - el.clientWidth) / 2);
  const maxY = Math.max(0, (h - el.clientHeight) / 2);
  tx.value = Math.min(maxX, Math.max(-maxX, tx.value));
  ty.value = Math.min(maxY, Math.max(-maxY, ty.value));
}

function zoomVers(cx, cy, nouveau) {
  const el = zone.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const mx = cx - r.left - r.width / 2;
  const my = cy - r.top - r.height / 2;
  const s0 = scale.value;
  const s = Math.min(MAX_SCALE, Math.max(1, nouveau));
  tx.value = mx - (mx - tx.value) * (s / s0);
  ty.value = my - (my - ty.value) * (s / s0);
  scale.value = s;
  if (s === 1) { tx.value = 0; ty.value = 0; } else clampPan();
}

function creerPinch() {
  const [a, b] = [...pointeurs.values()];
  pinch = {
    dist0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    scale0: scale.value, tx0: tx.value, ty0: ty.value,
    mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2,
  };
}

function onDown(e) {
  // Les taps sur les flèches/boutons ne sont pas des gestes.
  if (e.target.closest('button')) return;
  pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  // Capture sur la ZONE (stable), pas sur l'img (démontable) : sans capture, un
  // relâchement hors zone laisse un pointeur fantôme → pan sans bouton / pinch fou.
  try { zone.value?.setPointerCapture(e.pointerId); } catch { /* pointeur déjà inactif */ }
  gesteEnCours.value = true;

  if (pointeurs.size === 2) {
    creerPinch();
    pan = null; swipe = null; tapCand = null;
  } else if (pointeurs.size === 1) {
    if (scale.value > 1) pan = { x0: e.clientX, y0: e.clientY, tx0: tx.value, ty0: ty.value };
    else swipe = { x0: e.clientX, y0: e.clientY, t0: Date.now() };
    if (e.pointerType === 'touch') tapCand = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
  } else {
    // 3 doigts et plus : on gèle, la base sera recalculée au prochain changement.
    tapCand = null;
  }
}

function onMove(e) {
  if (!pointeurs.has(e.pointerId)) return;
  pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });

  // Un vrai tap ne bouge pas : >10 px = swipe ou pan, plus jamais un tap.
  if (tapCand && tapCand.id === e.pointerId
    && Math.hypot(e.clientX - tapCand.x, e.clientY - tapCand.y) > 10) {
    tapCand = null;
  }

  if (pinch && pointeurs.size === 2) {
    const [a, b] = [...pointeurs.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const el = zone.value;
    const r = el.getBoundingClientRect();
    const mx = pinch.mx - r.left - r.width / 2;
    const my = pinch.my - r.top - r.height / 2;
    const s = Math.min(MAX_SCALE, Math.max(1, pinch.scale0 * (dist / pinch.dist0)));
    tx.value = mx - (mx - pinch.tx0) * (s / pinch.scale0);
    ty.value = my - (my - pinch.ty0) * (s / pinch.scale0);
    scale.value = s;
    clampPan();
  } else if (pan && pointeurs.size === 1) {
    tx.value = pan.tx0 + (e.clientX - pan.x0);
    ty.value = pan.ty0 + (e.clientY - pan.y0);
    clampPan();
  }
}

function onUp(e) {
  if (!pointeurs.has(e.pointerId)) return;
  pointeurs.delete(e.pointerId);

  // Double-tap détecté au RELÂCHEMENT (immobile + bref), avec proximité spatiale :
  // deux balayages rapides successifs ne déclenchent plus de zoom accidentel.
  if (tapCand && tapCand.id === e.pointerId && Date.now() - tapCand.t < 300) {
    const maintenant = Date.now();
    if (dernierTap && maintenant - dernierTap.t < 350
      && Math.hypot(tapCand.x - dernierTap.x, tapCand.y - dernierTap.y) < 30) {
      zoomVers(tapCand.x, tapCand.y, scale.value > 1 ? 1 : 2.5);
      doubleTapTactile = maintenant;
      dernierTap = null;
      swipe = null;
    } else {
      dernierTap = { x: tapCand.x, y: tapCand.y, t: maintenant };
    }
  }
  tapCand = null;

  if (swipe && pointeurs.size === 0 && scale.value === 1) {
    const dx = e.clientX - swipe.x0;
    const dy = e.clientY - swipe.y0;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - swipe.t0 < 600) {
      dx < 0 ? suivante() : precedente();
    }
  }

  if (pointeurs.size === 2) {
    // 3 doigts → 2 : rebâtir la base du pinch sur la paire restante, sinon le
    // vieux dist0 fait sauter le zoom brutalement au prochain mouvement.
    creerPinch();
  } else {
    pinch = null;
  }
  if (pointeurs.size === 0) {
    pan = null; swipe = null;
    gesteEnCours.value = false;
    if (scale.value < 1.05) resetZoom();
  }
}

function onDblClick(e) {
  if (e.target.closest('button')) return;              // double-clic sur ‹ › = navigation, pas zoom
  if (Date.now() - doubleTapTactile < 500) return;      // déjà géré au toucher
  zoomVers(e.clientX, e.clientY, scale.value > 1 ? 1 : 2.5);
}

function onWheel(e) {
  zoomVers(e.clientX, e.clientY, scale.value * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
}

function onKey(e) {
  if (signalementOuvert.value) return; // la fenêtre du dessus gère son propre clavier
  if (e.key === 'Escape') fermer();
  else if (e.key === 'ArrowLeft') precedente();
  else if (e.key === 'ArrowRight') suivante();
  else if (e.key === 'Tab') garderFocus(e);
}

// Tab et Maj+Tab tournent à l'intérieur de la visionneuse.
function garderFocus(e) {
  const actif = document.activeElement;
  if (actif?.closest?.('[data-hors-piege]')) return; // messages affichés par-dessus
  const liste = [...racine.value.querySelectorAll('button:not([disabled])')];
  const premier = liste[0];
  const dernier = liste[liste.length - 1];
  const dehors = !racine.value.contains(actif) || actif === racine.value;
  if (e.shiftKey && (actif === premier || dehors)) { e.preventDefault(); dernier.focus(); }
  else if (!e.shiftKey && (actif === dernier || dehors)) { e.preventDefault(); premier.focus(); }
}

// À la première ou à la dernière photo, la flèche disparaît avec le focus : on le garde ici.
watch(index, async () => {
  await nextTick();
  if (racine.value && !racine.value.contains(document.activeElement)) racine.value.focus();
});

// Bouton retour Android / swipe-back iOS : ferme la visionneuse au lieu de
// quitter la galerie. On empile une entrée d'historique à l'ouverture ; la
// dépiler (popstate) ferme ; fermer par le bouton ou Échap dépile pour rester cohérent.
let fermeeParHistorique = false;
let adresseOuverture = '';
let origine = null;

function empiler() { history.pushState({ ...(history.state || {}), lightbox: true }, ''); }
function onPop() {
  // Formulaire de signalement ouvert : « retour » ne ferme que lui.
  if (signalementOuvert.value) { signalementOuvert.value = false; empiler(); return; }
  fermeeParHistorique = true;
  emit('close');
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  adresseOuverture = location.href;
  empiler();
  origine = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  racine.value.focus();
  window.addEventListener('popstate', onPop);
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('popstate', onPop);
  document.body.style.overflow = '';
  fermee = true; // les fetch encore en vol révoqueront leur URL eux-mêmes
  for (const url of cache.values()) URL.revokeObjectURL(url);
  cache.clear();
  // Session expirée : le routeur est déjà ailleurs, ne pas revenir en arrière.
  if (!fermeeParHistorique && location.href === adresseOuverture) history.back();
  if (origine && document.contains(origine)) origine.focus({ preventScroll: true });
});
</script>

<style scoped>
.fleche {
  @apply absolute top-1/2 flex h-cible w-cible -translate-y-1/2 cursor-pointer items-center justify-center rounded-pastille border-0 bg-encre text-creme hover:bg-encre-survol;
}
</style>
