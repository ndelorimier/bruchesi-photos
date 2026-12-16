<template>
  <div class="min-h-screen bg-creme text-encre">
    <div class="sur-encre bg-encre text-creme" style="padding-top: calc(16px + env(safe-area-inset-top))">
      <div class="mx-auto max-w-2xl">
        <img
          src="/logo-signature-blanc.png" alt="Camp Bruchési" width="1042" height="417"
          class="ml-3 h-[72px] w-auto"
        />
        <PageHeader variant="encre" eyebrow="Bruchési Photos" title="Bienvenue" size="lg">
          Votre espace privé pour suivre les photos {{ prenoms.length ? deQui(enumerer(prenoms)) : 'de votre enfant' }} au camp.
        </PageHeader>
      </div>
    </div>
    <div aria-hidden="true" class="grid h-3 grid-cols-4">
      <div class="bg-feu" /><div class="bg-ciel" /><div class="bg-feu-doux" /><div class="bg-sable" />
    </div>

    <main class="mx-auto flex max-w-2xl flex-col gap-5 px-6 pb-8 pt-6">
      <!-- Confidentialité mise en évidence -->
      <BaseCard as="section" tone="ciel" padding="lg">
        <h2 class="m-0 flex items-center gap-2.5 text-xl font-extrabold leading-tight tracking-titre">
          <BaseIcon name="cadenas" class="shrink-0" /> Vos données restent au camp
        </h2>
        <p class="m-0 mt-3 text-base leading-normal">
          Les photos et les renseignements de votre enfant sont conservés sur le matériel du
          <strong>Camp Bruchési, ici au Québec</strong>. La reconnaissance faciale se fait
          <strong>sur nos propres serveurs</strong> : aucune photo ni aucun visage n'est envoyé à Google, Apple,
          Facebook ou à un autre géant du web.
        </p>
        <BaseButton variant="lien" size="sm" to="/confidentialite" class="mt-1">Lire la politique de confidentialité</BaseButton>
      </BaseCard>

      <p class="m-0 text-base text-encre-60" role="status">
        Pour bien démarrer, complétez ces trois étapes.
        <strong class="text-encre">{{ faits }} sur 3 {{ faits > 1 ? 'terminées' : 'terminée' }}.</strong>
      </p>

      <div v-if="loading" aria-busy="true" class="flex flex-col gap-5">
        <Skeleton shape="block" height="260" />
        <Skeleton shape="block" height="260" />
      </div>
      <ErrorState
        v-else-if="error" title="Impossible de charger votre dossier"
        message="Les deux premières étapes ne peuvent pas s'afficher. Vérifiez votre connexion internet, puis réessayez."
        @retry="retry"
      />
      <EmptyState
        v-else-if="!enfants.length" icon="profil" title="Aucun enfant rattaché à votre compte"
        description="Écrivez au camp pour que l'équipe corrige votre dossier."
      />
      <template v-else>
        <EtapeAccueil :numero="1" titre="Photo de référence" :faite="refFait">
          <PhotoReference :enfants="enfants" @envoyee="noterPhotoReference" />
        </EtapeAccueil>
        <EtapeAccueil :numero="2" titre="Reconnaissance faciale" :faite="consent">
          <ConsentementFacial :lignes="lignes" @change="noterConsentement" />
        </EtapeAccueil>
      </template>

      <EtapeAccueil :numero="3" titre="Notifications" :faite="push.subscribed.value">
        <ReglageNotifications :push="push" />
      </EtapeAccueil>

      <div class="flex flex-col gap-3 pt-2">
        <BaseButton variant="feu" size="lg" block icon-end="fleche-droite" @click="terminer">
          {{ faits === 3 ? 'Voir les photos' : 'Continuer vers les photos' }}
        </BaseButton>
        <p v-if="faits < 3" class="m-0 text-center text-[15px] text-encre-60">
          Rien ne presse : vous pourrez terminer ces étapes dans votre profil.
        </p>
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { usePush } from '../composables/usePush';
import BaseButton from '../components/base/BaseButton.vue';
import BaseCard from '../components/base/BaseCard.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import EmptyState from '../components/base/EmptyState.vue';
import ErrorState from '../components/base/ErrorState.vue';
import PageHeader from '../components/base/PageHeader.vue';
import Skeleton from '../components/base/Skeleton.vue';
import ConsentementFacial from '../components/parents/ConsentementFacial.vue';
import EtapeAccueil from '../components/parents/EtapeAccueil.vue';
import PhotoReference from '../components/parents/PhotoReference.vue';
import ReglageNotifications from '../components/parents/ReglageNotifications.vue';
import { deQui, enumerer } from '../components/parents/texte';
import { useEnfants } from '../components/parents/useEnfants';

const ONBOARDING_KEY = 'bruchesi_onboarding_v1';
const router = useRouter();
const push = usePush();
const { lignes, enfants, loading, error, retry, noterConsentement, noterPhotoReference } = useEnfants();

const prenoms = computed(() => [...new Set(enfants.value.map((c) => c.prenom))]);
// Une étape n'est terminée que si elle l'est pour tous les enfants.
const refFait = computed(() => enfants.value.length > 0 && enfants.value.every((c) => c.faceProfiles?.length > 0));
const consent = computed(() => lignes.value.length > 0 && lignes.value.every((p) => p.consentementBiometrie));
const faits = computed(() => [refFait.value, consent.value, push.subscribed.value].filter(Boolean).length);

onMounted(() => { push.refresh(); });

function terminer() {
  localStorage.setItem(ONBOARDING_KEY, '1');
  router.push('/');
}
</script>
