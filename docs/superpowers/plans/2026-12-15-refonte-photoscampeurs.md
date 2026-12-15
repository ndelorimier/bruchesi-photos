# Plan de refonte — Bruchési Photos (15 décembre 2026)

Plan d'exécution par sous-agents. Il découle de trois audits (sécurité et vie
privée, architecture, expérience utilisateur) et de la maquette
<https://claude.ai/artifact/6fKpN2UawLcQVBRx91mvzX>.

Principe : des **vagues** successives. Dans une vague, les lots tournent en
parallèle parce qu'ils ne touchent **aucun fichier en commun**. Entre deux
vagues, la session principale relit, lance les tests et commite.

## Règles communes à tous les agents

À recopier en tête de chaque consigne.

1. Ne modifier que les fichiers listés dans son lot. Si un autre fichier doit
   changer, s'arrêter et le signaler dans le rapport.
2. Ne jamais commiter, pousser, déployer, ni lancer `docker compose`.
3. Ne jamais toucher à une base de données réelle. Les migrations s'écrivent à
   la main en SQL, sur le modèle de `api/prisma/migrations/20260707120000_visage_appris/`.
4. Seul le lot 1.0 modifie `api/prisma/schema.prisma`.
5. Chaque correctif d'API vient avec un test dans `api/tests/` ; lancer
   `npm test` dans `api/` avant de rendre le rapport et y coller le résultat.
6. Textes d'interface en français, vouvoiement pour les parents, tutoiement
   pour l'équipe, « courriel » et jamais « email ».
7. Rapport final : fichiers modifiés, ce qui est fait, ce qui ne l'est pas,
   résultat des tests. Pas de résumé flatteur.

## Décisions qui reviennent à Nicolas

Elles ne bloquent pas le départ, mais bloquent les lots indiqués.

| Décision | Bloque |
|---|---|
| Où vont les sauvegardes (hors du dossier synchronisé) et qui garde la clé de chiffrement | 1.C |
| Durée de conservation après la saison (valeur de `RETENTION_DAYS`) | 1.A |
| Durée de session des employés (7 jours aujourd'hui) | 1.B |
| Texte final de la politique de confidentialité, validation juridique, déclaration à la CAI | 4.A |
| Pousser ou non le dépôt vers un serveur distant | Vague 0 |

---

## Vague 0 — Filet de sécurité (session principale, pas de sous-agent)

Rien ne démarre avant : 51 fichiers modifiés et 3 migrations appliquées ne
sont dans aucun commit.

- Commiter l'existant par lots logiques (migrations et schéma, API, PWA,
  infrastructure).
- Retirer `pwa_dist/` du suivi git et l'ajouter à `.gitignore`.
- Ajouter `backups/` à `.gitignore` s'il n'y est pas.

**Terminé quand** : `git status` est propre et le dernier commit date d'aujourd'hui.

---

## Vague 1 — Correctifs critiques

### Lot 1.0 — Schéma (seul, avant les autres)

Fichiers : `api/prisma/schema.prisma`, un nouveau dossier dans `api/prisma/migrations/`.

Ajouter en une seule migration tout ce dont les lots suivants ont besoin :

- `AuditLog` (acteur, action, cible, date, détail JSON).
- `ConsentementHistorique` (parent, campeur, type, valeur, date).
- `SuppressionGabarit` (sujet CompreFace à supprimer, tentatives, dernière erreur).
- `Photo.iaTentatives` et `Photo.iaErreur`.
- `Employe.tokenVersion`.
- Contrainte unique sur `Notification` (parent, photo).
- `Signalement` (photo, parent, motif, statut, date).
- Jetons de lien magique et de réinitialisation stockés hachés.

**Terminé quand** : `npx prisma validate` passe et la migration SQL correspond au schéma.

### Puis trois lots en parallèle

**Lot 1.A — Rétention et consentement**
Fichiers : `api/src/services/retention.js`, `api/src/routes/campeurs.js`,
`api/src/routes/parents.js`, `docker-compose.yml`, `.env.example`, tests.

- Transmettre `RETENTION_DAYS` au conteneur `app`.
- Étendre la purge : photos de référence, gabarits CompreFace, campeurs et
  parents des saisons terminées.
- Station selfie : vérifier `consentementBiometrie` avant tout enrôlement ;
  sinon enregistrer la photo sans créer de gabarit.
- Liste blanche sur le champ `type` avant de construire un nom de fichier.
- Retrait du consentement : si CompreFace ne répond pas, inscrire la
  suppression dans `SuppressionGabarit` et la rejouer ; écrire chaque
  changement dans `ConsentementHistorique`.

**Lot 1.B — Authentification**
Fichiers : `api/src/middleware/auth.js`, `api/src/routes/auth.js`,
`api/src/routes/employes.js`, `api/src/services/email.js`, tests.

- Relire l'employé en base à chaque requête et comparer `tokenVersion` ;
  l'incrémenter au changement de mot de passe, de rôle et à la suppression.
- Normaliser le courriel (`trim`, minuscules) à la connexion.
- Envoyer le courriel après la réponse, pour un délai identique que le compte
  existe ou non.
- Générer les jetons avec `crypto.randomBytes(32)` et ne stocker que leur hachage.
- Lien magique à usage unique ; aligner les durées annoncées dans les
  courriels sur les durées réelles.

**Lot 1.C — Infrastructure** (mécanique : modèle moins coûteux)
Fichiers : `docker-compose.compreface.yml`, `scripts/backup.sh`,
`scripts/deploy.sh`, `nginx/nginx.conf`, `api/Dockerfile`, `api/src/server.js`.

- CompreFace lié à `127.0.0.1`, mot de passe lu dans l'environnement.
- Sauvegarde chiffrée, incluant les photos, avec code de sortie non nul en cas d'échec.
- Rédiger `docs/restauration.md` : la procédure, pas encore testée.
- Supprimer le bloc nginx `/photos/` inutilisé et la référence au service absent dans `deploy.sh`.
- Conteneur sans root, Node en version maintenue.
- `/api/health` interroge la base ; l'arrêt ferme le serveur HTTP.

**Terminé quand** : les tests passent, et un employé supprimé reçoit un 401 à
sa requête suivante (test à l'appui).

---

## Vague 2 — Fiabilité (trois lots en parallèle)

**Lot 2.A — Photos et notifications**
Fichiers : `api/src/routes/photos.js`, `api/src/services/push.js`,
`api/src/routes/push.js`, `api/src/middleware/upload.js`, tests.

- Approbation dans une transaction ; n'approuver que les photos `PENDING` existantes.
- Notifications envoyées après la réponse ; abonnements 404 et 410 supprimés.
- Vérifier le contenu réel du fichier, réencoder en JPEG, retirer la géolocalisation.
- Une seule compression, qualité 90 ; en-tête `Cache-Control: private` sur les images.
- Nouvelle route de signalement d'une photo par un parent.

**Lot 2.B — File de reconnaissance**
Fichiers : `api/src/services/faceQueue.js`, `api/src/services/compreface.js`,
`api/src/services/apprentissage.js`, `api/package.json`, `api/tests/faceQueue.test.js`.

- Compter les échecs en base (`iaTentatives`, `iaErreur`), attente croissante entre deux essais.
- Ne sonder CompreFace que si la file n'est pas vide.
- Déclarer la dépendance `form-data`.

**Lot 2.C — Administration**
Fichiers : `api/src/routes/admin.js`, `api/src/services/zip.js`, tests.

- Invitations en tâche de fond avec progression consultable.
- Pagination de `/admin/photos` et de `/admin/parents`.
- Supprimer `import-csv`, qui n'est plus appelé.
- Écrire dans `AuditLog` : suppressions, exports, changements de rôle, enrôlements.
- Tableau de bord : nombre de photos en erreur d'analyse, date de la dernière
  sauvegarde, campeurs sans photo depuis deux jours, signalements ouverts.

---

## Vague 3 — Fondations visuelles (un seul agent)

Fichiers : `pwa/tailwind.config.js`, `pwa/src/style.css`, `pwa/index.html`,
`pwa/package.json`, `pwa/src/main.js`, `pwa/src/App.vue`, `pwa/public/`,
`pwa/src/components/NavBar.vue`, nouveaux fichiers dans
`pwa/src/components/base/` et `pwa/src/composables/`.

Source de vérité : `../RefonteSiteweb_26-27/src/styles/tokens.css`, à lire, ne pas modifier.

- Couleurs : crème `#F4EDE0`, encre `#14233A`, feu `#E4642B`, feu-texte
  `#B4461A`, ciel `#A8D0E8`, feu-doux `#EFA57C`, sable `#EAE0CE`, papier `#FFFCF6`.
- Contrastes : jamais de texte clair sur feu ; encre sur feu, feu-texte sur crème.
- Polices Anton et Red Hat Display hébergées avec l'application
  (`@fontsource`) ; retirer l'appel à Google Fonts.
- Logos copiés depuis `../RefonteSiteweb_26-27/public/media/logo/`.
- Composants : `BaseButton`, `BaseField`, `BaseSelect`, `Card`, `StatusBadge`,
  `EmptyState`, `ErrorState`, `Skeleton`, `Toast`, `ConfirmDialog`, `Modal`
  accessible, `PageHeader`, composable `useAsync`.
- Barre du bas : icônes en SVG, quatre entrées au plus, déconnexion déplacée
  dans le profil.
- Aucun émoji dans l'interface ; cibles tactiles de 44 px ; focus visible.

**Terminé quand** : `npm run build` passe dans `pwa/` et aucune vue n'a encore changé.

---

## Vague 4 — Écrans (trois lots en parallèle)

Chaque agent reçoit le lien de la maquette et n'utilise que les composants de la vague 3.

**Lot 4.A — Parents**
Fichiers : `LoginView`, `AuthVerify`, `ResetPassword`, `Confidentialite`,
`ParentGallery`, `ParentAlerts`, `ParentProfile`, `ParentOnboarding`, et les
composants `ParentHeader`, `PhotoCard`, `PhotoLightbox`, `AuthImg`, `IosInstallHint`.

- Galerie : choix de l'enfant, regroupement par jour, pastille « Nouveau »,
  chargement des vignettes à l'approche de l'écran.
- État vide qui explique la cause (consentement, photo de référence) avec un lien vers le profil.
- Visionneuse : dialogue accessible, partage, « Ce n'est pas mon enfant », « Demander le retrait ».
- « Retour » de la politique : page précédente, et non l'écran de connexion.
- Profil : libellés lisibles à la place des valeurs brutes, erreur visible si le consentement échoue.

**Lot 4.B — Équipe**
Fichiers : `ApprovalQueue`, `UploadView`, `SelfieStation`, `GuideEmployes`,
et les composants `CameraCapture`, `PhotoTagger`.

- Approbation : états de chargement et d'erreur, « Approuver » dominant,
  rejet annulable pendant quelques secondes, `PhotoTagger` réutilisé.
- Envoi : file conservée dans IndexedDB, reprise automatique au retour du
  réseau, vignettes, vrai glisser-déposer.
- Selfie : choix de la caméra, aperçu avant envoi, « aucun résultat ».
- Guide : libellés alignés sur l'interface réelle.

**Lot 4.C — Administration**
Fichiers : `pwa/src/views/admin/` au complet.

- Menu latéral à l'ordinateur, onglets au téléphone, pleine largeur.
- Tableau de bord selon la maquette.
- Campeurs : la liste d'abord, les formulaires dans des panneaux.
- Parents : une ligne par parent, filtre par statut.
- Photos : pagination, messages visibles hors sélection.
- Remplacer `alert` et `confirm` par `Toast` et `ConfirmDialog`, avec les conséquences annoncées.
- Changement de rôle confirmé, impossible sur soi-même.

---

## Vague 5 — Vérification (un agent relecteur, puis la session principale)

- Relecture du diff complet par un agent qui n'a écrit aucun lot : sécurité, puis exactitude.
- `npm test` dans `api/`, `npm run build` dans `pwa/`.
- Lancer l'application et comparer chaque écran à la maquette, à 390 px et à 1360 px.
- Parcours complet à la main : invitation, connexion parent, envoi, analyse,
  approbation, galerie, retrait du consentement.
- Tester la restauration d'une sauvegarde sur une base vide.

---

## Plus tard (hors de ce plan)

- Table `Compte` : un parent, plusieurs enfants.
- Album de la semaine pour les photos de groupe.
- Code à six chiffres pour l'iPhone installé, après validation sur appareil.
- Résumé quotidien par courriel, alerte d'équité, souvenir de fin de séjour.
- Découpage de `admin.js`, ESLint, intégration continue, mise à jour des dépendances.

---

## Ordre et parallélisme

| Vague | Agents en parallèle | Dépend de |
|---|---|---|
| 0 | aucun | — |
| 1.0 | 1 | 0 |
| 1.A, 1.B, 1.C | 3 | 1.0 |
| 2.A, 2.B, 2.C | 3 | 1 |
| 3 | 1 | 0 (peut tourner pendant la vague 2) |
| 4.A, 4.B, 4.C | 3 | 2 et 3 |
| 5 | 1 | 4 |
