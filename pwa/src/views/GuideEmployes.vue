<template>
  <div class="min-h-screen bg-creme text-gray-900 pb-24">
    <!-- En-tête -->
    <div class="bg-gradient-to-b from-brand-500 to-brand-600 px-5 pt-8 pb-7 text-center">
      <div class="inline-block bg-white rounded-xl px-4 py-2 mb-3">
        <img src="/logo-campbru.png" alt="Camp Bruchési" class="h-12 w-auto" />
      </div>
      <h1 class="text-2xl font-extrabold">Guide de l'équipe</h1>
      <p class="text-white/90 text-sm mt-1">Tout ce qu'il faut savoir pour utiliser Bruchési Photos</p>
    </div>

    <div class="max-w-2xl mx-auto p-4 space-y-4">
      <!-- Vue d'ensemble -->
      <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 text-sm text-gray-700 leading-relaxed">
        <p class="font-semibold text-gray-900 mb-1">📋 En bref</p>
        Le déroulement habituel : <span class="text-brand-400">créer la semaine</span> →
        <span class="text-brand-400">importer les enfants</span> →
        <span class="text-brand-400">inviter les parents</span> →
        <span class="text-brand-400">ajouter les photos</span> →
        <span class="text-brand-400">identifier les enfants</span> →
        <span class="text-brand-400">approuver</span>. Les parents reçoivent alors les photos de leur enfant.
      </div>

      <!-- Rôles -->
      <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-2 text-sm">
        <p class="font-semibold">👥 Qui peut faire quoi ?</p>
        <ul class="space-y-1 text-gray-700">
          <li><span class="role role-admin">Admin</span> tout : semaines, enfants, parents, équipe, correction des photos.</li>
          <li><span class="role role-appro">Approbateur</span> identifie et approuve les photos, + tout ce que fait le photographe.</li>
          <li><span class="role role-photo">Photographe</span> ajoute des photos et enrôle les visages (Selfie Station).</li>
        </ul>
      </div>

      <!-- Étapes -->
      <section v-for="(e, i) in etapes" :key="i" class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 space-y-2">
        <div class="flex items-center gap-3">
          <span class="num">{{ i + 1 }}</span>
          <h2 class="font-bold flex-1">{{ e.titre }}</h2>
          <span class="role" :class="e.roleCls">{{ e.role }}</span>
        </div>
        <ol class="list-decimal pl-8 space-y-1.5 text-sm text-gray-700 leading-relaxed">
          <li v-for="(p, j) in e.points" :key="j" v-html="p"></li>
        </ol>
        <p v-if="e.astuce" class="text-xs text-brand-800 bg-brand-50 border border-brand-200 rounded-lg px-3 py-2">
          💡 {{ e.astuce }}
        </p>
      </section>

      <div class="bg-white border border-gray-200 shadow-sm rounded-xl p-4 text-sm text-gray-500 text-center">
        Une question ? Contacte l'administrateur (ndelorimier@campbruchesi.ca).
      </div>
    </div>
  </div>
</template>

<script setup>
const A = 'role-admin', AP = 'role-appro', T = 'role-photo';
const etapes = [
  {
    titre: 'Se connecter', role: 'Tous', roleCls: T,
    points: [
      'Ouvre <b>photobruchesi.ca</b> sur ton téléphone ou ordinateur.',
      'Sur l\'écran de connexion, choisis <b>« Accès employé / admin »</b>.',
      'Entre ton courriel et ton mot de passe. Mot de passe oublié ? Utilise le lien sous le formulaire.',
    ],
    astuce: 'Ajoute le site à ton écran d\'accueil (menu du navigateur → « Ajouter à l\'écran d\'accueil ») pour l\'ouvrir comme une appli.',
  },
  {
    titre: 'Créer une semaine de camp', role: 'Admin', roleCls: A,
    points: [
      'Va dans <b>⚙️ Administration → 📅 Semaines</b>.',
      'Dans « Créer une semaine », donne un <b>nom</b> (ex. « Semaine 1 ») et choisis les <b>dates de début et de fin</b>.',
      'Clique sur <b>Créer la semaine</b>. Elle apparaît dans la liste au-dessus (modifiable ✏️ ou supprimable 🗑️).',
    ],
    astuce: 'Crée les semaines avant d\'importer les enfants : chaque enfant doit être rattaché à une semaine.',
  },
  {
    titre: 'Importer les enfants', role: 'Admin', roleCls: A,
    points: [
      'Va dans <b>⚙️ Administration → 🏕️ Campeurs</b>.',
      'Choisis la <b>semaine</b>, puis dépose le fichier <b>.xlsx exporté de CampBrain</b> (« Camper Applications »).',
      'Vérifie l\'aperçu (enfants + parents détectés, doublons ignorés), puis confirme l\'import.',
      'Pour ajouter un enfant à la main : remplis « Ajouter un enfant » (prénom, nom, semaine, courriels des parents).',
    ],
    astuce: 'L\'import n\'envoie AUCUN courriel aux parents : l\'invitation se fait séparément (étape suivante). Un parent avec plusieurs enfants n\'est jamais dupliqué.',
  },
  {
    titre: 'Inviter les parents', role: 'Admin', roleCls: A,
    points: [
      'Va dans <b>⚙️ Administration → 👪 Parents</b>.',
      'Le bandeau orange indique combien de parents n\'ont <b>jamais été invités</b> — clique <b>« Envoyer les invitations »</b>.',
      'Chaque parent reçoit un courriel avec un lien d\'accès personnel et les étapes à suivre.',
      'Besoin de renvoyer un lien à un parent précis ? Bouton <b>« ✉️ Renvoyer le lien »</b> sur sa fiche.',
    ],
    astuce: 'Les statuts (🟢 Actif / ⚪ Jamais connecté / ✉️ Invité / 🔐 Reco consentie) t\'aident à suivre qui a activé son compte.',
  },
  {
    titre: 'Ajouter des photos', role: 'Tous', roleCls: T,
    points: [
      'Va dans <b>📤 Upload</b>.',
      'Choisis d\'abord la <b>semaine de camp</b> (obligatoire) : les photos y seront rattachées.',
      'Glisse-dépose ou sélectionne les photos (JPG/PNG), puis clique <b>Uploader</b>.',
      'Les photos partent en <b>file d\'approbation</b> — elles ne sont PAS encore visibles par les parents.',
    ],
    astuce: 'Choisir la bonne semaine est important : la reconnaissance faciale ne cherchera que parmi les enfants de cette semaine.',
  },
  {
    titre: 'Identifier les enfants sur les photos', role: 'Approbateur', roleCls: AP,
    points: [
      'Va dans <b>✅ Approbation</b>. Chaque photo en attente s\'affiche avec sa semaine.',
      'Si la reconnaissance faciale est active, les enfants reconnus sont <b>déjà proposés</b> — vérifie-les.',
      'Pour ajouter un enfant : tape son nom dans <b>« Qui est sur la photo ? »</b> et sélectionne-le (limité aux enfants de la semaine).',
      'Retire une mauvaise identification avec le <b>×</b> sur l\'étiquette.',
    ],
    astuce: 'Une photo sans aucun enfant identifié ne sera vue par AUCUN parent. Identifie tout le monde avant d\'approuver.',
  },
  {
    titre: 'Approuver ou rejeter', role: 'Approbateur', roleCls: AP,
    points: [
      '<b>✓ Approuver</b> : la photo devient visible par les parents des enfants identifiés, qui reçoivent une notification.',
      '<b>✗ Rejeter</b> : la photo est écartée (floue, ratée, à ne pas diffuser).',
    ],
    astuce: 'Une fois approuvée, seuls les parents des enfants identifiés voient la photo — jamais les autres.',
  },
  {
    titre: 'Selfie Station (enrôler les visages)', role: 'Tous', roleCls: T,
    points: [
      'Va dans <b>🤳 Selfie</b> pour améliorer la reconnaissance automatique.',
      'Cherche un campeur, puis prends une photo de son visage <b>ou</b> importe une photo existante.',
      'Plus un enfant a de photos de référence nettes, mieux il sera reconnu automatiquement.',
    ],
    astuce: 'Les parents peuvent aussi envoyer une photo de référence depuis leur profil — ça compte aussi.',
  },
  {
    titre: 'Corriger une erreur sur des photos', role: 'Admin', roleCls: A,
    points: [
      'Va dans <b>⚙️ Administration → 🖼️ Photos</b>.',
      'Filtre par semaine et/ou statut. Sélectionne une ou plusieurs photos (clic sur les vignettes).',
      '<b>↪ Réassigner</b> : déplace les photos vers la bonne semaine (utile si une fournée a été mise au mauvais endroit).',
      '<b>🗑 Supprimer</b> : efface définitivement les photos sélectionnées (retirées aussi des galeries des parents).',
    ],
    astuce: 'En réassignant, les photos encore en attente sont automatiquement ré-analysées par la reconnaissance de la nouvelle semaine.',
  },
];
</script>

<style scoped>
.num {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; border-radius: 9999px; background: #EB7F3D;
  color: #fff; font-weight: 800; font-size: 14px; flex-shrink: 0;
}
.role {
  font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 9999px; white-space: nowrap;
}
.role-admin { background: rgba(147, 51, 234, 0.12); color: #7e22ce; }
.role-appro { background: rgba(22, 163, 74, 0.12); color: #15803d; }
.role-photo { background: rgba(235, 127, 61, 0.15); color: #b85621; }
</style>
