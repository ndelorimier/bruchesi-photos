<template>
  <div class="min-h-screen bg-creme text-encre">
    <main class="mx-auto max-w-2xl">
      <div class="px-6" style="padding-top: calc(12px + env(safe-area-inset-top))">
        <BaseButton variant="lien" size="sm" icon="fleche-gauche" @click="retour">Retour</BaseButton>
      </div>
      <PageHeader title="Politique de confidentialité">
        Bruchési Photos — protection des renseignements personnels
      </PageHeader>

      <div class="flex flex-col gap-7 px-6 pb-10 text-base leading-relaxed">
        <div class="flex items-start gap-3 rounded-bloc bg-feu-doux p-4 text-[15px] font-medium leading-snug">
          <BaseIcon name="alerte" class="shrink-0" />
          <p class="m-0">Brouillon à faire valider par une personne responsable juridiquement avant la mise en service avec de vraies données. Les coordonnées et délais ci-dessous sont à confirmer.</p>
        </div>

        <section>
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">1. Qui est responsable</h2>
          <p class="m-0">Le Camp Bruchési est responsable des renseignements personnels recueillis via l'application Bruchési Photos. Pour toute question ou pour exercer vos droits, contactez le responsable de la protection des renseignements personnels : <span class="font-bold">[courriel / téléphone à compléter]</span>.</p>
        </section>

        <section>
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">2. Renseignements recueillis</h2>
          <ul class="m-0 list-disc space-y-1.5 pl-5">
            <li>Identité de l'enfant (prénom, nom) et la semaine de camp.</li>
            <li>Coordonnées du parent (prénom, courriel).</li>
            <li>Photos prises durant les activités du camp.</li>
            <li><b>Données biométriques</b> : empreintes faciales générées à partir des photos, <b>uniquement si vous y consentez</b>, pour identifier automatiquement votre enfant.</li>
          </ul>
        </section>

        <section>
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">3. Finalités</h2>
          <p class="m-0">Ces renseignements servent à : partager avec vous les photos de votre enfant, vous aviser des nouvelles photos, et — avec votre consentement — associer automatiquement les photos au bon enfant par reconnaissance faciale.</p>
        </section>

        <section>
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">4. Consentement</h2>
          <p class="m-0">Le traitement biométrique (reconnaissance faciale) repose sur votre <b>consentement explicite</b>, donné depuis votre profil. Vous pouvez le <b>retirer en tout temps</b> ; l'identification se fera alors manuellement par l'équipe.</p>
        </section>

        <section class="rounded-bloc bg-ciel p-5">
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">5. Traitement local — vos données restent au camp</h2>
          <p class="m-0">Les photos et les données biométriques sont traitées et conservées <b>localement, sur l'équipement du Camp Bruchési</b>, ici au Québec (serveur et appareil de traitement sur place). <b>Rien n'est transmis à Google, Apple, Facebook</b> ni à aucun service infonuagique tiers pour la reconnaissance faciale.</p>
        </section>

        <section>
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">6. Conservation et destruction</h2>
          <p class="m-0">Les photos et les empreintes faciales sont conservées pour la durée nécessaire à la saison de camp, puis détruites automatiquement <span class="font-bold">[délai à confirmer, ex. à la fin de la saison]</span>. Les empreintes faciales d'un enfant sont supprimées dès le retrait du consentement.</p>
        </section>

        <section>
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">7. Vos droits</h2>
          <p class="m-0">Vous pouvez demander l'accès, la rectification ou la suppression des renseignements de votre enfant, et retirer votre consentement. Pour exercer ces droits, contactez le responsable indiqué à la section 1.</p>
        </section>

        <section>
          <h2 class="m-0 mb-2 text-xl font-extrabold leading-tight tracking-titre">8. Sécurité</h2>
          <p class="m-0">L'accès est protégé par mot de passe (équipe) ou lien sécurisé (parents), les échanges sont chiffrés (HTTPS), et chaque parent ne voit que les photos de son ou ses enfants.</p>
        </section>

        <div>
          <BaseButton variant="fantome" icon="fleche-gauche" @click="retour">Retour</BaseButton>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router';
import BaseButton from '../components/base/BaseButton.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import PageHeader from '../components/base/PageHeader.vue';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const auth = useAuthStore();

// Page précédente de l'application ; si la page a été ouverte directement, l'accueil
// (le routeur y choisit l'écran selon le compte) ou la connexion.
function retour() {
  if (window.history.state?.back) router.back();
  else router.push(auth.user ? '/' : '/login');
}
</script>
