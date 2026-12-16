<template>
  <div class="min-h-screen bg-creme text-encre">
    <ParentHeader />
    <main class="mx-auto max-w-2xl">
      <PageHeader eyebrow="Votre compte" title="Mon profil" size="lg" />

      <div class="flex flex-col gap-9 px-6 pb-8">
        <!-- Dossier : une panne ici ne bloque pas les autres réglages -->
        <div v-if="loading" aria-busy="true" class="flex flex-col gap-4">
          <p class="sr-only" role="status">Chargement de votre dossier</p>
          <Skeleton shape="block" height="96" />
          <Skeleton :lines="4" />
          <Skeleton shape="block" height="52" />
        </div>
        <ErrorState
          v-else-if="error" title="Impossible de charger votre dossier"
          message="Vérifiez votre connexion internet, puis réessayez." @retry="retry"
        />
        <EmptyState
          v-else-if="!enfants.length" icon="profil" title="Aucun enfant rattaché à votre compte"
          description="Écrivez au camp pour que l'équipe corrige votre dossier."
        />
        <template v-else>
          <section>
            <h2 class="titre-section m-0 mb-4">{{ enfants.length > 1 ? 'Mes enfants' : 'Mon enfant' }}</h2>
            <ul class="m-0 flex list-none flex-col gap-3 p-0">
              <BaseCard v-for="f in fiches" :key="f.id" as="li">
                <p class="m-0 text-lg font-extrabold leading-snug">{{ f.campeur.prenom }} {{ f.campeur.nom }}</p>
                <p v-if="f.semaine" class="m-0 text-[15px] text-encre-60">{{ f.semaine }}</p>
                <StatusBadge class="mt-3" :tone="f.etat.tone" :icon="f.etat.icon" :label="f.etat.label" />
                <p class="m-0 mt-2 text-[15px] leading-snug text-encre-60">{{ f.etat.aide }}</p>
              </BaseCard>
            </ul>
          </section>

          <section>
            <h2 class="titre-section m-0 mb-4">Reconnaissance faciale</h2>
            <ConsentementFacial :lignes="lignes" @change="noterConsentement" />
          </section>

          <section>
            <h2 class="titre-section m-0 mb-4">Photo de référence</h2>
            <PhotoReference :enfants="enfants" @envoyee="noterPhotoReference" />
          </section>
        </template>

        <section>
          <h2 class="titre-section m-0 mb-4">Notifications</h2>
          <ReglageNotifications :push="push" />
        </section>

        <section class="flex flex-col items-center gap-3 border-t border-encre/30 pt-6" aria-label="Votre compte">
          <BaseButton variant="fantome" icon="deconnexion" block @click="logout">Me déconnecter</BaseButton>
          <BaseButton variant="lien" size="sm" to="/bienvenue">Revoir le guide d'accueil</BaseButton>
          <BaseButton variant="lien" size="sm" to="/confidentialite">Politique de confidentialité</BaseButton>
        </section>
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useConfirm } from '../composables/useConfirm';
import { usePush } from '../composables/usePush';
import BaseButton from '../components/base/BaseButton.vue';
import BaseCard from '../components/base/BaseCard.vue';
import EmptyState from '../components/base/EmptyState.vue';
import ErrorState from '../components/base/ErrorState.vue';
import PageHeader from '../components/base/PageHeader.vue';
import Skeleton from '../components/base/Skeleton.vue';
import StatusBadge from '../components/base/StatusBadge.vue';
import ParentHeader from '../components/ParentHeader.vue';
import ConsentementFacial from '../components/parents/ConsentementFacial.vue';
import PhotoReference from '../components/parents/PhotoReference.vue';
import ReglageNotifications from '../components/parents/ReglageNotifications.vue';
import { periodeSemaine } from '../components/parents/texte';
import { useEnfants } from '../components/parents/useEnfants';

const auth = useAuthStore();
const router = useRouter();
const demander = useConfirm();
const push = usePush();
const { lignes, enfants, loading, error, retry, noterConsentement, noterPhotoReference } = useEnfants();

const fiches = computed(() => lignes.value.filter((p) => p.campeur).map((p) => ({
  id: p.id,
  campeur: p.campeur,
  semaine: [p.campeur.semaine?.nom, periodeSemaine(p.campeur.semaine)].filter(Boolean).join(' · '),
  etat: etat(p),
})));

onMounted(() => { push.refresh(); });

/** Où en est la reconnaissance de cet enfant, en mots (statuts AUCUN, PARTIEL, CONFIRME de l'API). */
function etat({ campeur, consentementBiometrie }) {
  if (campeur.statut === 'CONFIRME') {
    return { tone: 'ok', icon: 'coche', label: 'Reconnaissance prête', aide: 'L\'équipe a vérifié ses photos de référence.' };
  }
  if (campeur.statut === 'PARTIEL') {
    return { tone: 'info', icon: 'info', label: 'Reconnaissance à améliorer', aide: 'Elle fonctionne avec une seule photo. Une deuxième la rendrait plus fiable.' };
  }
  if (!consentementBiometrie) {
    return { tone: 'neutre', icon: 'interdit', label: 'Identification à la main', aide: 'Sans votre autorisation, l\'équipe identifie ses photos elle-même.' };
  }
  if (campeur.faceProfiles?.length) {
    return { tone: 'info', icon: 'horloge', label: 'Vérification en attente', aide: 'La photo de référence est reçue ; l\'équipe doit encore la vérifier.' };
  }
  return { tone: 'attention', icon: 'appareil-photo', label: 'Photo de référence manquante', aide: 'Ajoutez-en une plus bas pour que l\'on puisse reconnaître votre enfant.' };
}

async function logout() {
  const oui = await demander({
    title: 'Vous déconnecter ?',
    consequences: [
      'Les notifications s\'arrêteront sur cet appareil.',
      'Pour revenir, vous demanderez un nouveau lien de connexion par courriel.',
    ],
    confirmLabel: 'Me déconnecter',
    cancelLabel: 'Rester connecté',
  });
  if (!oui) return;
  auth.logout();
  router.push('/login');
}
</script>
