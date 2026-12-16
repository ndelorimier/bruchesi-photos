<template>
  <div class="text-encre" @dragenter.prevent="survol = true" @dragover.prevent="survol = true" @dragleave="quitterZone" @drop.prevent="deposer">
    <div class="mx-auto max-w-2xl">
      <PageHeader eyebrow="Équipe" title="Envoyer des photos" size="sm" />

      <div class="flex flex-col gap-4 px-6">
        <ErrorState
          v-if="erreurSemaines && !semaines.length"
          title="Les semaines n'ont pas pu être chargées"
          message="Vérifie la connexion, puis réessaie. Tes photos choisies restent dans la liste."
          :retrying="chargementSemaines"
          @retry="chargerSemaines"
        />
        <div v-else-if="chargementSemaines && !semaines.length" aria-busy="true"><Skeleton shape="block" :height="84" /></div>
        <template v-else>
          <BaseSelect
            :model-value="file.semaineId"
            label="Semaine de camp"
            placeholder="Choisir la semaine"
            :options="optionsSemaines"
            :disabled="file.enCours || !semaines.length"
            :error="semaineManquante ? 'Choisis la semaine avant d\'envoyer.' : ''"
            help="La reconnaissance des visages ne cherche que parmi les campeurs de cette semaine."
            @update:model-value="choisirSemaine"
          />
          <p v-if="!semaines.length" class="m-0 text-[15px] font-bold">Aucune semaine de camp n'existe encore. Demande à l'administration d'en créer une.</p>
        </template>

        <!-- Choix des photos. Dans l'application : appareil natif. Sur le web : champs de fichier. -->
        <div class="grid grid-cols-2 gap-2.5">
          <BaseButton variant="feu" size="lg" icon="appareil-photo" class="!px-2 !text-[15px]" :disabled="!file.semaineId || capture" @click="native ? prendrePhoto() : champAppareil.click()">
            Appareil photo
          </BaseButton>
          <BaseButton variant="fantome" size="lg" icon="photos" class="!px-2 !text-[15px]" :disabled="!file.semaineId || capture" @click="native ? choisirGalerie() : champGalerie.click()">
            Galerie
          </BaseButton>
        </div>
        <input ref="champAppareil" type="file" accept="image/*" capture="environment" class="hidden" aria-hidden="true" tabindex="-1" @change="choisirFichiers" />
        <input ref="champGalerie" type="file" accept="image/*" multiple class="hidden" aria-hidden="true" tabindex="-1" @change="choisirFichiers" />

        <div
          v-if="!native"
          class="hidden min-h-[96px] items-center justify-center gap-3 rounded-bloc border-filet border-dashed border-encre px-4 text-center text-[15px] font-bold sm:flex"
          :class="survol ? 'bg-ciel' : 'bg-papier'"
        >
          <BaseIcon name="envoyer" />
          {{ file.semaineId ? 'Dépose les photos ici' : 'Choisis d\'abord une semaine, puis dépose les photos ici' }}
        </div>
        <p class="m-0 text-[15px] leading-snug text-encre-60">Les photos sont allégées automatiquement avant l'envoi.</p>

        <div role="status" class="flex flex-col gap-2 empty:hidden">
          <div v-if="!file.enLigne" class="flex items-center gap-3 rounded-bloc bg-ciel px-4 py-3 text-sm font-bold leading-snug">
            <BaseIcon name="hors-ligne" />
            <p class="m-0">{{ texteHorsLigne }}</p>
          </div>
          <div v-if="!file.gardee && nbNonEnvoyees" class="flex items-center gap-3 rounded-bloc bg-dispo-presque-fond px-4 py-3 text-sm font-bold leading-snug">
            <BaseIcon name="alerte" class="text-feu-texte" />
            <p class="m-0">Cet appareil ne peut pas garder les photos en réserve. Laisse l'application ouverte jusqu'à la fin de l'envoi.</p>
          </div>
          <div v-if="file.retrouvees && nbNonEnvoyees && !file.enCours" class="flex items-center gap-3 rounded-bloc bg-ciel px-4 py-3 text-sm font-bold leading-snug">
            <BaseIcon name="info" />
            <p class="m-0">{{ file.retrouvees > 1 ? `${file.retrouvees} photos de la dernière fois ont été retrouvées.` : 'Une photo de la dernière fois a été retrouvée.' }} Vérifie la semaine avant d'envoyer.</p>
          </div>
        </div>
      </div>

      <section v-if="file.elements.length" class="px-6 pt-5" aria-labelledby="titre-file">
        <div class="titre-section">
          <h2 id="titre-file" class="m-0 text-xl font-extrabold tracking-titre">File d'envoi</h2>
          <span class="text-sm font-bold tracking-normal text-encre-60">{{ nbFaits }} sur {{ file.elements.length }} {{ nbFaits > 1 ? 'envoyées' : 'envoyée' }}</span>
        </div>
        <div v-if="file.enCours" role="progressbar" aria-label="Envoi de toutes les photos" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="progressionGlobale" class="mt-3 h-2.5 overflow-hidden rounded-pastille bg-sable">
          <div class="h-full bg-encre transition-[width] duration-200" :style="{ width: `${progressionGlobale}%` }" />
        </div>

        <ul class="m-0 list-none p-0">
          <LigneEnvoi
            v-for="e in file.elements"
            :key="e.id"
            :element="e"
            :en-ligne="file.enLigne"
            @reessayer="relancer(e)"
            @retirer="retirer(e)"
          />
        </ul>

        <div v-if="!file.enCours" class="flex flex-wrap gap-x-6 pt-1">
          <BaseButton v-if="nbFaits && nbNonEnvoyees" variant="lien" size="sm" @click="retirerEnvoyees">Masquer les photos envoyées</BaseButton>
          <BaseButton variant="lien" size="sm" @click="demanderVider">Vider la liste</BaseButton>
        </div>
      </section>
    </div>

    <!-- Actions au pouce, juste au-dessus de la barre du bas. -->
    <div v-if="file.enCours || nbPrets || nbEchecs || (nbEnAttente && file.enLigne)" class="sticky z-30 mt-4 border-t-2 border-encre bg-creme" style="bottom: var(--nav-haut, 0px)">
      <div class="mx-auto flex max-w-2xl flex-col gap-2.5 px-6 py-3">
        <BaseButton v-if="nbPrets || (nbEnAttente && !file.enCours)" variant="feu" size="lg" block icon="envoyer" @click="lancer">
          {{ libelleEnvoi }}
        </BaseButton>
        <BaseButton v-else-if="file.enCours" variant="feu" size="lg" block loading loading-label="Envoi en cours">
          Envoi… {{ nbFaits }} sur {{ file.elements.length }}
        </BaseButton>
        <BaseButton v-if="nbEchecs && !file.enCours" variant="fantome" block icon="recharger" @click="relancer()">
          {{ nbEchecs > 1 ? `Réessayer les ${nbEchecs} échecs` : 'Réessayer l\'échec' }}
        </BaseButton>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import axios from 'axios';
import { isNative } from '../platform';
import { useConfirm } from '../composables/useConfirm';
import { useToast } from '../composables/useToast';
import BaseButton from '../components/base/BaseButton.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import BaseSelect from '../components/base/BaseSelect.vue';
import ErrorState from '../components/base/ErrorState.vue';
import PageHeader from '../components/base/PageHeader.vue';
import Skeleton from '../components/base/Skeleton.vue';
import LigneEnvoi from '../components/equipe/LigneEnvoi.vue';
import {
  ajouter, choisirSemaine, envoyer, file, nbEchecs, nbEnAttente, nbFaits, nbNonEnvoyees, nbPrets,
  ouvrirFile, progressionGlobale, reessayer, retirer, retirerEnvoyees, vider,
} from '../components/equipe/fileEnvoi';

const CLE_SEMAINES = 'bruchesi_semaines_equipe';
const confirm = useConfirm();
const toast = useToast();
const native = isNative();

const champAppareil = ref(null);
const champGalerie = ref(null);
const capture = ref(false);
const survol = ref(false);
const semaineManquante = computed(() => !file.semaineId && nbNonEnvoyees.value > 0);

// ---- Semaines. La dernière liste reçue (noms et dates seulement) est gardée pour
// pouvoir préparer un envoi hors ligne.
const semaines = ref([]);
const chargementSemaines = ref(false);
const erreurSemaines = ref(false);

async function chargerSemaines() {
  chargementSemaines.value = true;
  erreurSemaines.value = false;
  try {
    semaines.value = (await axios.get('/api/semaines')).data;
    try { localStorage.setItem(CLE_SEMAINES, JSON.stringify(semaines.value)); } catch { /* stockage bloqué */ }
    // Semaine supprimée depuis : ne pas envoyer vers une semaine qui n'existe plus.
    if (file.semaineId && !file.enCours && !semaines.value.some((s) => s.id === file.semaineId)) choisirSemaine('');
  } catch {
    erreurSemaines.value = true;
    try { semaines.value = JSON.parse(localStorage.getItem(CLE_SEMAINES)) || []; } catch { semaines.value = []; }
  } finally {
    chargementSemaines.value = false;
  }
}

const formatJour = new Intl.DateTimeFormat('fr-CA', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const optionsSemaines = computed(() => {
  const d = new Date();
  const jour = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return semaines.value.map((s) => {
    const debut = String(s.dateDebut).slice(0, 10);
    const fin = String(s.dateFin).slice(0, 10);
    const dates = `${formatJour.format(new Date(debut))} au ${formatJour.format(new Date(fin))}`;
    return { value: s.id, label: `${s.nom} · ${dates}${debut <= jour && jour <= fin ? ' (en cours)' : ''}` };
  });
});

onMounted(async () => {
  await ouvrirFile();
  chargerSemaines();
});

// ---- Choix des photos
function choisirFichiers(e) {
  ajouter(Array.from(e.target.files));
  e.target.value = '';
}

function quitterZone(e) {
  if (!e.currentTarget.contains(e.relatedTarget)) survol.value = false;
}
function deposer(e) {
  survol.value = false;
  if (!file.semaineId) { toast.info('Choisis d\'abord la semaine de camp.'); return; }
  const tous = Array.from(e.dataTransfer?.files || []);
  // Un HEIC arrive souvent sans type : on se fie alors à l'extension.
  const images = tous.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name));
  ajouter(images);
  if (images.length < tous.length) toast.info('Les fichiers qui ne sont pas des images ont été laissés de côté.');
}

const estAnnulation = (err) => /cancel|annul/i.test(err?.message || '');

async function prendrePhoto() {
  capture.value = true;
  try {
    const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
    const photo = await Camera.getPhoto({ quality: 90, resultType: CameraResultType.Uri, source: CameraSource.Camera, saveToGallery: true });
    const blob = await (await fetch(photo.webPath)).blob();
    ajouter([new File([blob], `photo-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' })]);
  } catch (err) {
    if (!estAnnulation(err)) toast.error('L\'appareil photo n\'a pas pu s\'ouvrir. Vérifie la permission dans les réglages du téléphone.');
  } finally {
    capture.value = false;
  }
}

async function choisirGalerie() {
  capture.value = true;
  try {
    const { Camera } = await import('@capacitor/camera');
    const res = await Camera.pickImages({ quality: 90 });
    let n = file.elements.length;
    for (const p of res.photos || []) {
      const blob = await (await fetch(p.webPath)).blob();
      n += 1;
      ajouter([new File([blob], `photo-${Date.now()}-${n}.jpg`, { type: blob.type || 'image/jpeg' })]);
    }
  } catch (err) {
    if (!estAnnulation(err)) toast.error('La galerie n\'a pas pu s\'ouvrir. Vérifie la permission dans les réglages du téléphone.');
  } finally {
    capture.value = false;
  }
}

// ---- Envoi
const libelleEnvoi = computed(() => {
  const n = nbPrets.value || nbEnAttente.value;
  if (file.enCours) return n > 1 ? `Ajouter ${n} photos à l'envoi` : 'Ajouter la photo à l\'envoi';
  if (!file.enLigne) return n > 1 ? `Envoyer ${n} photos au retour du réseau` : 'Envoyer au retour du réseau';
  return n > 1 ? `Envoyer ${n} photos` : 'Envoyer la photo';
});

const texteHorsLigne = computed(() => {
  const n = nbEnAttente.value;
  if (n) return `Hors ligne. ${n > 1 ? `${n} photos partiront toutes seules` : 'Une photo partira toute seule'} au retour du réseau, si l'application est ouverte.`;
  return 'Hors ligne. Tu peux choisir des photos : elles restent ici jusqu\'au retour du réseau.';
});

function lancer() {
  file.retrouvees = 0;
  if (file.semaineId) envoyer();
  else toast.info('Choisis d\'abord la semaine de camp.');
}
function relancer(element) {
  if (file.semaineId) reessayer(element);
  else toast.info('Choisis d\'abord la semaine de camp.');
}

async function demanderVider() {
  const n = nbNonEnvoyees.value;
  if (n && !(await confirm({
    title: 'Vider la liste ?',
    confirmLabel: 'Vider la liste',
    destructive: true,
    consequences: [
      n > 1 ? `${n} photos ne sont pas encore envoyées et ne partiront pas.` : 'Une photo n\'est pas encore envoyée et ne partira pas.',
      'Les photos de la galerie du téléphone ne sont pas touchées.',
    ],
  }))) return;
  vider();
}
</script>
