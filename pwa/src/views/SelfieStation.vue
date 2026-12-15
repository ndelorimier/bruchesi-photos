<template>
  <div class="text-encre">
    <div class="mx-auto max-w-2xl">
      <PageHeader eyebrow="Équipe" title="Station selfie" size="sm">Une photo nette du visage aide à reconnaître l'enfant sur les photos du camp.</PageHeader>

      <!-- 1. Trouver le campeur -->
      <section v-if="!campeur" class="flex flex-col gap-4 px-6" aria-label="Choisir un campeur">
        <BaseField ref="champRecherche" v-model="texte" label="Chercher un campeur" type="search" autocomplete="off" enterkeyhint="search" help="Tape au moins deux lettres du prénom ou du nom." />

        <div v-if="loading && !resultats.length" aria-busy="true" class="flex flex-col gap-2">
          <Skeleton v-for="n in 3" :key="n" shape="block" :height="64" />
        </div>
        <ErrorState v-else-if="error" title="La recherche a échoué" message="Vérifie la connexion, puis réessaie." :retrying="loading" @retry="retry" />
        <EmptyState v-else-if="cherche && !resultats.length" icon="recherche" :title="`Aucun campeur pour « ${cherche} »`" description="Vérifie l'orthographe, ou essaie seulement le nom de famille." />
        <ul v-else-if="cherche" class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Campeurs trouvés">
          <li v-for="c in resultats" :key="c.id">
            <button type="button" class="flex min-h-[64px] w-full cursor-pointer items-center gap-3 rounded-champ border-filet border-encre bg-papier px-4 py-2 text-left text-encre hover:bg-sable" @click="choisir(c)">
              <span class="min-w-0 flex-1">
                <span class="block text-base font-bold">{{ c.prenom }} {{ c.nom }}</span>
                <span class="block text-sm text-encre-60">{{ c.semaine?.nom }}</span>
              </span>
              <StatusBadge v-if="aProfil(c, 'SELFIE_STATION')" tone="ok" icon="coche" label="Selfie fait" />
              <BaseIcon name="chevron-droite" :size="20" stroke-width="2.4" />
            </button>
          </li>
        </ul>
        <p class="sr-only" role="status">{{ cherche && !loading && !error ? `${resultats.length} ${resultats.length > 1 ? 'campeurs trouvés' : 'campeur trouvé'}` : '' }}</p>
      </section>

      <!-- 2. Photographier, vérifier, enregistrer -->
      <div v-else class="px-6">
        <BaseCard as="section" aria-labelledby="nom-campeur">
          <div class="flex flex-col gap-4">
            <div>
              <h2 id="nom-campeur" ref="nomCampeur" tabindex="-1" class="m-0 text-2xl font-extrabold tracking-titre">{{ campeur.prenom }} {{ campeur.nom }}</h2>
              <p class="m-0 text-[15px] text-encre-60">{{ campeur.semaine?.nom }}</p>
              <div class="mt-2 flex flex-wrap gap-2">
                <StatusBadge :tone="aProfil(campeur, 'PARENT_SUBMIT') ? 'ok' : 'neutre'" :icon="aProfil(campeur, 'PARENT_SUBMIT') ? 'coche' : ''" :label="aProfil(campeur, 'PARENT_SUBMIT') ? 'Photo du parent reçue' : 'Pas de photo du parent'" />
                <StatusBadge :tone="aProfil(campeur, 'SELFIE_STATION') ? 'ok' : 'neutre'" :icon="aProfil(campeur, 'SELFIE_STATION') ? 'coche' : ''" :label="aProfil(campeur, 'SELFIE_STATION') ? 'Selfie fait' : 'Selfie à faire'" />
              </div>
            </div>

            <div role="status" class="empty:hidden">
              <p v-if="resultat === 'enrole'" class="m-0 flex items-start gap-2 rounded-vignette bg-dispo-ok-fond px-3 py-2.5 text-[15px] font-bold leading-snug text-dispo-ok-texte">
                <BaseIcon name="coche" :size="20" stroke-width="2.4" /> <span>Photo enregistrée. La reconnaissance connaît maintenant {{ campeur.prenom }}.</span>
              </p>
              <p v-else-if="resultat === 'sans-consentement'" class="m-0 flex items-start gap-2 rounded-vignette bg-dispo-presque-fond px-3 py-2.5 text-[15px] font-bold leading-snug">
                <BaseIcon name="info" :size="20" /> <span>Photo enregistrée, mais la reconnaissance faciale reste désactivée : le parent n'a pas donné son consentement.</span>
              </p>
            </div>

            <template v-if="resultat">
              <BaseButton variant="feu" size="lg" block icon-end="fleche-droite" @click="suivant">Campeur suivant</BaseButton>
              <BaseButton variant="fantome" block icon="appareil-photo" @click="resultat = ''">Ajouter une autre photo</BaseButton>
            </template>

            <template v-else-if="apercu">
              <img :src="apercu.url" :alt="`Photo prise de ${campeur.prenom}`" class="mx-auto block max-h-[50vh] max-w-full rounded-vignette" />
              <p class="m-0 text-[15px] font-bold">Le visage est net, bien éclairé et seul sur la photo ?</p>
              <p v-if="erreur" role="alert" class="m-0 flex items-start gap-2 text-[15px] font-bold leading-snug text-feu-texte"><BaseIcon name="alerte" :size="20" /> <span>{{ erreur }}</span></p>
              <BaseButton variant="feu" size="lg" block icon="coche" :loading="envoi" loading-label="Enregistrement en cours" @click="enregistrer">Garder cette photo</BaseButton>
              <BaseButton variant="fantome" block icon="recharger" :disabled="envoi" @click="reprendre">Reprendre</BaseButton>
            </template>

            <template v-else>
              <CameraCapture @captured="montrer" />
              <BaseButton variant="fantome" block icon="dossier" @click="champFichier.click()">Importer une photo</BaseButton>
              <input ref="champFichier" type="file" accept="image/*" class="hidden" aria-hidden="true" tabindex="-1" @change="importer" />
            </template>

            <BaseButton v-if="!resultat" variant="lien" size="sm" icon="fleche-gauche" class="self-start" :disabled="envoi" @click="suivant">Choisir un autre campeur</BaseButton>
          </div>
        </BaseCard>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue';
import axios from 'axios';
import { useAsync } from '../composables/useAsync';
import BaseButton from '../components/base/BaseButton.vue';
import BaseCard from '../components/base/BaseCard.vue';
import BaseField from '../components/base/BaseField.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import EmptyState from '../components/base/EmptyState.vue';
import ErrorState from '../components/base/ErrorState.vue';
import PageHeader from '../components/base/PageHeader.vue';
import Skeleton from '../components/base/Skeleton.vue';
import StatusBadge from '../components/base/StatusBadge.vue';
import CameraCapture from '../components/CameraCapture.vue';
import { compresser } from '../components/equipe/compression';

const aProfil = (c, type) => !!c?.faceProfiles?.some((p) => p.type === type);

// ---- Recherche. `trouve` = { q, liste } : la question à laquelle la liste répond.
const texte = ref('');
const champRecherche = ref(null);
const { data: trouve, loading, error, execute, retry, reset } = useAsync(
  async (q) => ({ q, liste: (await axios.get('/api/campeurs', { params: { q } })).data }),
  { immediate: false, initialData: { q: '', liste: [] } },
);
const cherche = computed(() => trouve.value.q);
const resultats = computed(() => trouve.value.liste);

let minuterie = null;
watch(texte, (v) => {
  clearTimeout(minuterie);
  const q = v.trim();
  if (q.length < 2) { reset(); return; }
  minuterie = setTimeout(() => execute(q), 250);
});

// ---- Campeur choisi
const campeur = ref(null);
const nomCampeur = ref(null);
const champFichier = ref(null);
const apercu = shallowRef(null); // { fichier, url }
const envoi = ref(false);
const erreur = ref('');
const resultat = ref(''); // '' · enrole · sans-consentement

async function choisir(c) {
  campeur.value = c;
  resultat.value = '';
  await nextTick();
  nomCampeur.value?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

// Enchaîner : retour à la recherche pour l'enfant suivant.
async function suivant() {
  jeterApercu();
  campeur.value = null;
  resultat.value = '';
  texte.value = '';
  reset();
  await nextTick();
  champRecherche.value?.focus();
}

function jeterApercu() {
  if (apercu.value) URL.revokeObjectURL(apercu.value.url);
  apercu.value = null;
  erreur.value = '';
}
function montrer(fichier) {
  jeterApercu();
  apercu.value = { fichier, url: URL.createObjectURL(fichier) };
}
const reprendre = jeterApercu;

async function importer(e) {
  const f = e.target.files[0];
  e.target.value = '';
  // Photo de téléphone allégée : l'API refuse ici les fichiers de plus de 5 Mo.
  if (f) montrer(await compresser(f));
}

async function enregistrer() {
  if (envoi.value || !apercu.value) return;
  envoi.value = true;
  erreur.value = '';
  const formulaire = new FormData();
  formulaire.append('file', apercu.value.fichier, 'selfie.jpg');
  formulaire.append('type', 'SELFIE_STATION');
  try {
    const { data } = await axios.post(`/api/campeurs/${campeur.value.id}/enroll-profile`, formulaire);
    if (!campeur.value.faceProfiles) campeur.value.faceProfiles = [];
    campeur.value.faceProfiles.push({ type: 'SELFIE_STATION' });
    jeterApercu();
    resultat.value = data?.enrole === false ? 'sans-consentement' : 'enrole';
  } catch (err) {
    const statut = err.response?.status;
    if (!err.response) erreur.value = 'Pas de connexion. La photo n\'est pas enregistrée : réessaie quand le réseau revient.';
    else if (statut === 413) erreur.value = 'Cette photo est trop lourde (5 Mo au plus). Prends-la plutôt avec la caméra.';
    else if (statut === 400) erreur.value = err.response.data?.error || 'Photo refusée.';
    else if (statut === 404) erreur.value = 'Ce campeur n\'existe plus dans la liste.';
    else erreur.value = 'La photo n\'a pas pu être enregistrée. Vérifie qu\'un seul visage est bien visible, puis réessaie.';
  } finally {
    envoi.value = false;
  }
}

onUnmounted(() => { clearTimeout(minuterie); jeterApercu(); });
</script>
