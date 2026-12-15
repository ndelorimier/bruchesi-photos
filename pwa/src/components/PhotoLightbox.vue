<template>
  <div class="fixed inset-0 z-50 bg-black flex flex-col select-none touch-none overscroll-contain">
    <!-- Barre du haut -->
    <div class="flex items-center justify-between px-3 py-2.5 text-white shrink-0 bg-black/60"
      style="padding-top: calc(0.625rem + env(safe-area-inset-top))">
      <button @click="fermer" class="p-2 -m-1 text-2xl leading-none hover:text-gray-300" aria-label="Fermer">✕</button>
      <span class="text-sm text-gray-300">{{ index + 1 }} / {{ photos.length }}</span>
      <button @click="telecharger" :disabled="dlBusy"
        class="p-2 -m-1 text-sm font-medium text-white hover:text-gray-300 disabled:opacity-40 flex items-center gap-1"
        aria-label="Enregistrer la photo">
        {{ dlBusy ? '…' : '⬇ Enregistrer' }}
      </button>
    </div>

    <!-- Zone image (zoom pincer / double-tap, balayage pour naviguer) -->
    <div
      ref="zone"
      class="relative flex-1 overflow-hidden flex items-center justify-center"
      @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp"
      @dblclick="onDblClick" @wheel.prevent="onWheel"
    >
      <img
        v-if="objUrl"
        ref="imgEl"
        :src="objUrl"
        alt="Photo"
        class="max-w-full max-h-full object-contain will-change-transform"
        :class="{ 'transition-transform duration-200': !gesteEnCours }"
        :style="{ transform: `translate(${tx}px, ${ty}px) scale(${scale})` }"
        draggable="false"
      />
      <div v-else-if="erreurImg" class="text-center text-gray-300 px-8 space-y-3">
        <p class="text-sm">Impossible de charger la photo.</p>
        <button @click="charger(index)" class="bg-white/10 hover:bg-white/20 rounded-lg px-4 py-2 text-sm">↻ Réessayer</button>
      </div>
      <div v-else class="w-10 h-10 border-4 border-white/20 border-t-white rounded-full animate-spin"></div>

      <!-- Flèches (desktop surtout ; sur mobile on balaie) -->
      <button v-if="index > 0" @click.stop="precedente"
        class="absolute left-1 top-1/2 -translate-y-1/2 text-white/70 hover:text-white text-4xl px-2 py-4"
        aria-label="Photo précédente">‹</button>
      <button v-if="index < photos.length - 1" @click.stop="suivante"
        class="absolute right-1 top-1/2 -translate-y-1/2 text-white/70 hover:text-white text-4xl px-2 py-4"
        aria-label="Photo suivante">›</button>
    </div>

    <!-- Légende -->
    <div class="px-4 py-3 text-center shrink-0 bg-black/60"
      style="padding-bottom: calc(0.75rem + env(safe-area-inset-bottom))">
      <p v-if="noms" class="text-white text-sm font-medium">{{ noms }}</p>
      <p v-if="dateStr" class="text-gray-400 text-xs mt-0.5">{{ dateStr }}</p>
      <p v-if="dlErreur" class="text-red-400 text-xs mt-1">{{ dlErreur }}</p>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import axios from 'axios';

const props = defineProps({
  photos: { type: Array, required: true },
  startIndex: { type: Number, default: 0 },
});
const emit = defineEmits(['close']);

const index = ref(Math.min(Math.max(props.startIndex, 0), props.photos.length - 1));
const objUrl = ref('');
const erreurImg = ref(false);
const dlBusy = ref(false);
const dlErreur = ref('');
const zone = ref(null);
const imgEl = ref(null);

const estIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const photo = computed(() => props.photos[index.value]);
const noms = computed(() =>
  [...new Set((photo.value?.tags || []).map(t => t.campeur?.prenom).filter(Boolean))].join(', ')
);
const dateStr = computed(() => {
  const d = photo.value?.approuveAt || photo.value?.createdAt;
  return d ? new Date(d).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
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

watch(index, i => { resetZoom(); charger(i); }, { immediate: true });

function fermer() { emit('close'); }
function precedente() { if (index.value > 0) index.value--; }
function suivante() { if (index.value < props.photos.length - 1) index.value++; }

// « Enregistrer » : sur iPhone/iPad, <a download> d'un object URL est peu fiable
// (silencieux en PWA installée, jamais dans Photos). La feuille de partage
// native permet « Enregistrer l'image » → Photos. Repli : téléchargement classique.
async function telecharger() {
  dlErreur.value = '';
  dlBusy.value = true;
  try {
    const p = photo.value;
    const res = await axios.get(`/api/photos/file/${p.id}`, { responseType: 'blob' });
    const fichier = new File([res.data], `bruchesi-photo-${p.id}.jpg`, { type: res.data.type || 'image/jpeg' });
    if (estIOS && navigator.canShare?.({ files: [fichier] })) {
      try {
        await navigator.share({ files: [fichier] });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return; // le parent a annulé la feuille
        // NotAllowedError (activation expirée) ou autre → repli téléchargement
      }
    }
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = fichier.name;
    a.click();
    // Révocation différée : Safari lit l'URL blob APRÈS le click.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch {
    dlErreur.value = 'Erreur lors du téléchargement.';
  } finally {
    dlBusy.value = false;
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
  if (e.key === 'Escape') fermer();
  else if (e.key === 'ArrowLeft') precedente();
  else if (e.key === 'ArrowRight') suivante();
}

// Bouton retour Android / swipe-back iOS : ferme la visionneuse au lieu de
// quitter la galerie. On empile une entrée d'historique à l'ouverture ; la
// dépiler (popstate) ferme ; fermer par ✕/Escape dépile pour rester cohérent.
let fermeeParHistorique = false;
function onPop() { fermeeParHistorique = true; emit('close'); }

onMounted(() => {
  window.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  history.pushState({ ...(history.state || {}), lightbox: true }, '');
  window.addEventListener('popstate', onPop);
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('popstate', onPop);
  document.body.style.overflow = '';
  fermee = true; // les fetch encore en vol révoqueront leur URL eux-mêmes
  for (const url of cache.values()) URL.revokeObjectURL(url);
  cache.clear();
  if (!fermeeParHistorique) history.back();
});
</script>
