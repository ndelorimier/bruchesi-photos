<template>
  <div class="text-encre">
    <PageHeader variant="encre" eyebrow="Équipe" title="Guide de l'équipe">Tout ce qu'il faut savoir pour utiliser Bruchési Photos.</PageHeader>

    <div class="mx-auto flex max-w-2xl flex-col gap-8 px-6 pt-6">
      <section aria-labelledby="titre-bref">
        <h2 id="titre-bref" class="titre-section m-0">En bref</h2>
        <ol class="m-0 mt-3 flex list-none flex-wrap items-center gap-x-2 gap-y-2 p-0 text-[15px] font-bold">
          <li v-for="(e, i) in deroulement" :key="e" class="inline-flex items-center gap-2">
            <BaseIcon v-if="i" name="fleche-droite" :size="16" stroke-width="2.4" />{{ e }}
          </li>
        </ol>
        <p class="mb-0 mt-3 text-base leading-normal">Les parents reçoivent alors les photos de leur enfant.</p>
      </section>

      <section aria-labelledby="titre-roles">
        <h2 id="titre-roles" class="titre-section m-0">Qui peut faire quoi ?</h2>
        <dl class="m-0 mt-3 flex flex-col gap-3">
          <div v-for="r in roles" :key="r.nom" class="flex flex-col items-start gap-1.5">
            <dt><StatusBadge :tone="TONS[r.nom]" size="md" :label="r.nom" /></dt>
            <dd class="m-0 text-base leading-normal">{{ r.texte }}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="titre-etapes">
        <h2 id="titre-etapes" class="titre-section m-0">Étape par étape</h2>
        <ol class="m-0 list-none p-0">
          <li v-for="(e, i) in etapes" :key="e.titre" class="border-b border-encre/30 py-5 last:border-b-0">
            <div class="flex items-start gap-3">
              <span aria-hidden="true" class="w-7 shrink-0 text-xl font-extrabold leading-tight text-feu-texte">{{ i + 1 }}</span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <h3 class="m-0 text-lg font-extrabold leading-tight tracking-titre">{{ e.titre }}</h3>
                  <StatusBadge :tone="TONS[e.role]" :label="e.role" />
                </div>
                <ul class="m-0 mt-2.5 flex list-disc flex-col gap-1.5 pl-5 text-base leading-normal">
                  <li v-for="(p, j) in e.points" :key="j">
                    <template v-for="(morceau, k) in p.split('**')" :key="k"><strong v-if="k % 2" class="font-extrabold">{{ morceau }}</strong><template v-else>{{ morceau }}</template></template>
                  </li>
                </ul>
                <p v-if="e.astuce" class="m-0 mt-3 flex items-start gap-2 rounded-vignette bg-ciel px-3 py-2.5 text-[15px] font-medium leading-snug">
                  <BaseIcon name="info" :size="20" /> <span>{{ e.astuce }}</span>
                </p>
                <BaseButton v-if="e.lien" variant="lien" size="sm" icon-end="fleche-droite" :to="e.lien.to">{{ e.lien.texte }}</BaseButton>
              </div>
            </div>
          </li>
        </ol>
      </section>

      <BaseCard tone="sable">
        <p class="m-0 text-base leading-normal">Une question ? Écris à l'administrateur : <a class="font-bold text-encre underline underline-offset-4 [overflow-wrap:anywhere]" href="mailto:ndelorimier@campbruchesi.ca">ndelorimier@campbruchesi.ca</a></p>
      </BaseCard>
    </div>
  </div>
</template>

<script setup>
import BaseButton from '../components/base/BaseButton.vue';
import BaseCard from '../components/base/BaseCard.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import PageHeader from '../components/base/PageHeader.vue';
import StatusBadge from '../components/base/StatusBadge.vue';

const TONS = { Admin: 'accent', Approbateur: 'info', Photographe: 'neutre', Tous: 'neutre' };

const deroulement = ['Créer la semaine', 'Importer les enfants', 'Inviter les parents', 'Envoyer les photos', 'Identifier les enfants', 'Approuver'];

const roles = [
  { nom: 'Admin', texte: 'Tout : semaines, enfants, parents, équipe, correction des photos.' },
  { nom: 'Approbateur', texte: 'Identifie et approuve les photos, et fait tout ce que fait le photographe.' },
  { nom: 'Photographe', texte: 'Envoie des photos et enregistre les visages (station selfie).' },
];

// `**texte**` : gras. Les libellés cités sont ceux des écrans ; à mettre à jour avec eux.
const etapes = [
  {
    titre: 'Se connecter', role: 'Tous',
    points: [
      'Ouvre **photobruchesi.ca** sur ton téléphone ou ton ordinateur, ou l\'application de l\'équipe.',
      'Sur le site, choisis **Je fais partie de l\'équipe**.',
      'Entre ton courriel et ton mot de passe. Mot de passe oublié ? Utilise le lien du formulaire.',
    ],
    astuce: 'Ajoute le site à ton écran d\'accueil (menu du navigateur, « Ajouter à l\'écran d\'accueil ») pour l\'ouvrir comme une application.',
  },
  {
    titre: 'Créer une semaine de camp', role: 'Admin',
    points: [
      'Va dans **Plus**, **Administration**, **Semaines**.',
      'Touche **Créer une semaine**, donne un **nom** (par exemple « Semaine 1 ») et choisis les **dates de début et de fin**.',
      'Enregistre. La semaine apparaît dans la liste, où tu peux la modifier ou la supprimer.',
    ],
    astuce: 'Crée les semaines avant d\'importer les enfants : chaque enfant doit être rattaché à une semaine.',
  },
  {
    titre: 'Importer les enfants', role: 'Admin',
    points: [
      'Va dans **Plus**, **Administration**, **Campeurs**.',
      'Choisis la **semaine**, puis dépose le fichier **.xlsx exporté de CampBrain** (« Camper Applications »).',
      'Vérifie l\'aperçu (enfants et parents détectés, doublons ignorés), puis confirme l\'import.',
      'Tu peux aussi ajouter un enfant à la main : prénom, nom, semaine, courriels des parents.',
    ],
    astuce: 'L\'import n\'envoie aucun courriel aux parents : l\'invitation se fait séparément, à l\'étape suivante. Un parent avec plusieurs enfants n\'est jamais dupliqué.',
  },
  {
    titre: 'Inviter les parents', role: 'Admin',
    points: [
      'Va dans **Plus**, **Administration**, **Parents**.',
      'L\'écran indique combien de parents n\'ont **jamais été invités**. Envoie-leur les invitations d\'un coup.',
      'Chaque parent reçoit un courriel avec un lien d\'accès personnel et les étapes à suivre.',
      'Un parent a perdu son lien ? Renvoie-le depuis sa fiche.',
    ],
    astuce: 'L\'état affiché pour chaque parent (actif, jamais connecté, invité, reconnaissance consentie) t\'aide à suivre qui a activé son compte.',
  },
  {
    titre: 'Envoyer des photos', role: 'Tous',
    points: [
      'Va dans **Envoyer**.',
      'Choisis d\'abord la **semaine de camp** (obligatoire) : les photos y seront rattachées.',
      'Prends des photos avec **Appareil photo**, choisis-les dans la **Galerie**, ou dépose-les dans la page sur un ordinateur. Puis touche **Envoyer**.',
      'Pas de réseau ? Touche Envoyer quand même : les photos partent au retour du réseau, si l\'application est ouverte.',
      'Une photo en échec affiche sa raison. **Réessayer** ne renvoie que les échecs.',
      'Les photos vont dans la **file d\'approbation** : les parents ne les voient pas encore.',
    ],
    astuce: 'La bonne semaine est importante : la reconnaissance ne cherche que parmi les enfants de cette semaine.',
    lien: { to: '/upload', texte: 'Envoyer des photos' },
  },
  {
    titre: 'Identifier les enfants', role: 'Approbateur',
    points: [
      'Va dans **Approuver**. Les photos en attente passent une à la fois ; les flèches changent de photo.',
      'Les enfants reconnus ont un **cadre plein** avec leur prénom. Vérifie-les.',
      'Un **cadre pointillé** est un visage à nommer : touche-le, tape le nom et choisis l\'enfant (parmi ceux de la semaine).',
      'Un visage n\'a pas de cadre ? Touche **Ajouter un enfant**.',
      'Mauvais nom ? Touche le cadre pour le corriger, ou le nom sous la photo pour le retirer.',
    ],
    astuce: 'Une photo sans enfant identifié n\'est vue par aucun parent. Identifie tout le monde avant d\'approuver.',
    lien: { to: '/approbation', texte: 'Voir les photos à approuver' },
  },
  {
    titre: 'Approuver ou rejeter', role: 'Approbateur',
    points: [
      '**Approuver** : les parents des enfants identifiés voient la photo et reçoivent une notification.',
      '**Rejeter** : la photo est écartée (floue, ratée, à ne pas diffuser).',
      'Le bouton en haut de l\'écran approuve d\'un coup toutes les photos qui ont déjà un enfant identifié.',
    ],
    astuce: 'Seuls les parents des enfants identifiés voient la photo, jamais les autres.',
  },
  {
    titre: 'Enregistrer les visages (station selfie)', role: 'Tous',
    points: [
      'Va dans **Visages** pour améliorer la reconnaissance automatique.',
      'Cherche un campeur, puis prends une photo de son visage **ou** importe une photo existante.',
      'Vérifie la photo, puis touche **Garder cette photo**.',
      'Sans consentement du parent, la photo est enregistrée mais la reconnaissance reste désactivée pour cet enfant.',
    ],
    astuce: 'Plus un enfant a de photos de référence nettes, mieux il est reconnu. Les parents peuvent aussi en envoyer une depuis leur profil.',
    lien: { to: '/selfie-station', texte: 'Ouvrir la station selfie' },
  },
  {
    titre: 'Corriger une erreur sur des photos', role: 'Admin',
    points: [
      'Va dans **Plus**, **Administration**, **Photos**.',
      'Filtre par semaine ou par statut, puis sélectionne une ou plusieurs photos.',
      '**Réassigner** déplace les photos vers la bonne semaine.',
      '**Supprimer** efface définitivement les photos, aussi dans les galeries des parents.',
      'Pour changer les enfants identifiés, ouvre la modification de la photo.',
    ],
    astuce: 'Les photos encore en attente que tu réassignes sont analysées de nouveau avec les enfants de la nouvelle semaine.',
  },
];
</script>
