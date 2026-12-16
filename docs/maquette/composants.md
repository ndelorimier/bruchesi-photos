# Composants de base — Bruchési Photos

Contrat de la vague 3 pour les écrans de la vague 4. Les écrans se construisent
**uniquement** avec ces composants et les jetons de `pwa/tailwind.config.js` /
`pwa/src/style.css`. S'il manque quelque chose, on le signale : on n'invente pas
un bouton ou une fenêtre dans une vue.

- Composants : `pwa/src/components/base/`
- Composables : `pwa/src/composables/`
- Jetons : `docs/maquette/tokens-site.css` (source de vérité), repris dans
  `pwa/src/style.css` (variables CSS) et `pwa/tailwind.config.js` (classes).

## Règles visuelles

### Contrastes

| Texte | Fond | Rapport | Verdict |
|---|---|---|---|
| encre | feu | 4,62:1 | permis |
| crème, papier, blanc | feu | 2,93:1 | **interdit** |
| feu-texte | crème | 4,71:1 | permis |
| feu-texte | papier | 5,35:1 | permis |
| feu-texte | sable | 4,19:1 | interdit |
| feu | crème, papier | 2,93:1 | interdit pour du texte |
| feu | encre | 4,62:1 | permis (surtitre, icône active) |
| encre-60 | crème | 7,95:1 | permis (texte secondaire) |
| encre-brume | encre | 10,42:1 | permis (texte secondaire sur encre) |
| papier | feu-texte | 5,35:1 | permis (bouton « danger ») |

- Sur un aplat **feu**, le texte est toujours **encre** (`bg-feu text-encre`).
- Le texte orange sur fond clair est `text-feu-texte`, jamais `text-feu`.
- Le texte secondaire est `text-encre-60` (opaque), jamais une opacité.
- Un état n'est jamais porté par la couleur seule : libellé, icône ou graisse en plus.
- Pas de rouge dans la palette : le danger reste dans le feu (`feu-texte`) et se
  dit avec des mots.

### Typographie

- **Anton, en capitales : titres de page seulement** — un par écran, posé par
  `PageHeader` (classe `.titre-affiche`). Jamais dans une carte, un bouton, une fenêtre.
- **Red Hat Display pour tout le reste** : titres de section en 800
  (`.titre-section`, filet encre dessous), libellés en 700, texte courant en 400 ou 500.
- Surtitre : `.surtitre` (14 px, capitales espacées, feu-texte ; feu sur fond encre).
- Aucun texte sous 13 px (`text-etiquette`). Texte courant : 15 à 17 px.
- Les deux polices sont servies par l'application (`@fontsource`) : aucun appel à Google Fonts.

### Formes

- **Filets encre de 2 px** : `border-filet border-encre` (cartes, champs, boutons fantômes).
- **Pas d'ombre portée**, nulle part. Une surface se détache par son filet ou par son aplat.
- **Pastilles plates** : un aplat, coins `rounded-pastille`, ni contour ni ombre ni dégradé.
- Coins : `rounded-bloc` (16 px, cartes et panneaux), `rounded-champ` (12 px),
  `rounded-vignette` (10 px, photos), `rounded-pastille` (boutons, pastilles).
- **Aucun émoji** dans l'interface : les pictogrammes viennent de `BaseIcon`.
- Cibles tactiles : 44 px au moins (`min-h-cible`, `h-cible`, `w-cible`) ;
  champs et boutons principaux : 52 px (`h-champ`, `min-h-champ`).

### Focus

Anneau à deux tons posé par `style.css` sur tout élément focalisable : anneau encre
et halo crème sur fond clair. Sur un fond encre, poser `.sur-encre` sur le conteneur
(anneau crème, halo encre) ; `PageHeader` encre, `BaseCard` encre, `NavBar`,
`ToastHost` et les props `on-dark` le font déjà. Une zone claire posée dans un fond
encre reprend `.sur-clair`. Ne jamais écrire `outline-none` dans une vue.

### Textes

Français ; vouvoiement pour les parents, tutoiement pour l'équipe ; « courriel »,
jamais « email ». Un bouton porte un verbe (« Supprimer la photo »), jamais « OK ».

### Classes transitoires

L'échelle `brand-*` n'existe que pour les vues pas encore refaites. Ne pas
l'utiliser dans du nouveau code ; elle disparaîtra à la fin de la vague 4.

---

## Composants

### BaseButton

Bouton, lien interne ou lien externe selon les props. Toujours 44 px au moins.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `variant` | `feu` `encre` `clair` `fantome` `danger` `lien` | `encre` | `feu` : action principale de l'écran (texte encre) ; `encre` : action principale sobre ; `clair` : aplat crème pour fond encre ; `fantome` : contour 2 px ; `danger` : destructif ; `lien` : texte souligné |
| `size` | `sm` `md` `lg` | `md` | 44, 52 ou 56 px de haut |
| `to` | String, Object | — | Route interne (`router-link`) |
| `href` | String | — | Adresse externe (`a`) |
| `type` | String | `button` | Type du `button` natif (`submit` dans un formulaire) |
| `disabled` | Boolean | `false` | |
| `loading` | Boolean | `false` | Roue, clics bloqués, focus conservé (`aria-busy`) |
| `loadingLabel` | String | `Chargement en cours` | Lu pendant le chargement |
| `block` | Boolean | `false` | Pleine largeur |
| `icon`, `iconEnd` | String | — | Nom d'icône avant ou après le libellé |
| `iconOnly` | Boolean | `false` | Bouton carré ; le contenu de l'emplacement devient le nom accessible |
| `onDark` | Boolean | `false` | Posé sur fond encre (contour et focus crème) |

Événement : `click` (jamais émis si `disabled` ou `loading`). Emplacement : défaut (libellé).

```vue
<BaseButton variant="feu" icon="coche" :loading="enCours" @click="approuver">Approuver</BaseButton>
<BaseButton variant="fantome" to="/profil">Mon profil</BaseButton>
<BaseButton variant="fantome" icon="fermer" icon-only on-dark @click="fermer">Fermer</BaseButton>
```

### BaseField

Champ de texte (`input` ou `textarea`) avec son `label`, son aide et son erreur reliés.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `v-model` | String, Number | `''` | Valeur (`.trim`, `.number` acceptés) |
| `label` | String | **requis** | Libellé visible |
| `hideLabel` | Boolean | `false` | Libellé réservé aux lecteurs d'écran |
| `type` | String | `text` | `email`, `password`, `search`, `tel`, `number`… |
| `multiline` | Boolean | `false` | `textarea` ; `rows` (défaut 4) |
| `help` | String | — | Aide sous le champ |
| `error` | String | — | Message d'erreur ; marque le champ invalide (`aria-invalid`, `role="alert"`) |
| `autocomplete`, `placeholder`, `name`, `id` | String | — | Attributs natifs |
| `required`, `disabled`, `readonly` | Boolean | `false` | |
| `optional` | Boolean | `false` | Ajoute « (facultatif) » au libellé |
| `onDark` | Boolean | `false` | Posé sur fond encre |

Les autres attributs (`inputmode`, `maxlength`, `@keyup.enter`…) vont au champ natif.
Événement : `blur`. Emplacements : `help`, `after` (bouton dans le champ, à droite).
Exposé : `focus()`, `el`.

```vue
<BaseField v-model.trim="courriel" label="Courriel" type="email" autocomplete="email"
  :error="erreur" help="Celui que vous avez donné à l'inscription." required />
```

### BaseSelect

Liste déroulante native avec libellé, aide et erreur.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `v-model` | any | `''` | Valeur (le type des options est conservé) |
| `label` | String | **requis** | |
| `hideLabel` | Boolean | `false` | |
| `options` | Array | `[]` | Chaînes, ou `{ value, label, disabled? }` |
| `placeholder` | String | — | Première ligne non sélectionnable, affichée quand la valeur est `''` |
| `help`, `error`, `name`, `id` | String | — | |
| `required`, `disabled`, `onDark` | Boolean | `false` | |

Emplacements : défaut (des `<option>` à la place de `options`), `help`. Exposé : `focus()`, `el`.

```vue
<BaseSelect v-model="semaineId" label="Semaine" placeholder="Choisir une semaine"
  :options="semaines.map((s) => ({ value: s.id, label: s.nom }))" />
```

### BaseCard

Surface de contenu. Sans ombre : filet (papier) ou aplat (autres tons).

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `as` | String | `div` | Balise (`article`, `section`, `li`…) |
| `tone` | `papier` `ciel` `feu-doux` `sable` `encre` | `papier` | `papier` : filet encre 2 px ; les autres : aplat sans filet |
| `padding` | `none` `sm` `md` `lg` | `md` | Marge intérieure du contenu et du pied |

Emplacements : `media` (visuel à fond perdu), défaut, `footer`.

```vue
<BaseCard as="article">
  <template #media><AuthImg :src="photo.url" alt="" /></template>
  <StatusBadge tone="ok" label="Prête" />
</BaseCard>
```

### StatusBadge

Pastille d'état plate. Le libellé est obligatoire.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `tone` | `ok` `attention` `neutre` `info` `accent` | `neutre` | vert / orangé / gris / ciel / feu (texte encre) |
| `label` | String | — | Libellé (ou emplacement par défaut) |
| `icon` | String | — | Icône en renfort |
| `size` | `sm` `md` | `sm` | 13 px, ou 14 px sur 32 px de haut |

```vue
<StatusBadge tone="ok" icon="coche" label="Prête · 4 enfants reconnus" />
<StatusBadge tone="attention" label="1 visage à nommer" size="md" />
<StatusBadge tone="accent" :label="`${n} nouvelles`" />
```

### EmptyState

Zone vide expliquée : ce qui manque, pourquoi, quoi faire.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `title` | String | **requis** | |
| `description` | String | — | Remplaçable par l'emplacement par défaut |
| `icon` | String | — | |
| `headingLevel` | 2 à 4 | `2` | Niveau du titre |

Emplacements : défaut, `action`.

```vue
<EmptyState icon="photos" title="Aucune photo pour l'instant" description="Les premières photos arrivent en fin de journée.">
  <template #action><BaseButton variant="fantome" to="/alertes">Activer les alertes</BaseButton></template>
</EmptyState>
```

### ErrorState

Échec de chargement, avec relance. `role="alert"`.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `title` | String | `Le chargement a échoué` | |
| `message` | String | — | Détail lisible (`errorMessage` de `useAsync`) |
| `retry` | Boolean | `true` | Affiche le bouton de relance |
| `retryLabel` | String | `Réessayer` | |
| `retrying` | Boolean | `false` | Le bouton tourne |
| `headingLevel` | 2 à 4 | `2` | |

Événement : `retry`. Emplacements : défaut, `action`.

```vue
<ErrorState v-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />
```

### Skeleton

Gabarit de chargement, décoratif (`aria-hidden`). Le conteneur de la zone porte `aria-busy="true"`.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `shape` | `text` `block` `photo` `circle` | `text` | |
| `lines` | Number | `1` | Lignes (forme `text`) |
| `width`, `height` | Number, String | — | Pixels ou valeur CSS |
| `ratio` | String | — | Proportion CSS (`4 / 3`) ; `photo` est carrée par défaut |

```vue
<div v-if="loading" aria-busy="true" class="grid grid-cols-3 gap-2">
  <Skeleton v-for="n in 9" :key="n" shape="photo" />
</div>
```

### PageHeader

En-tête de page : surtitre, **le** titre Anton de l'écran, ligne d'information et action.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `title` | String | — | Écrit en casse normale ; les capitales viennent du style |
| `eyebrow` | String | — | Surtitre |
| `variant` | `clair` `encre` | `clair` | `encre` : bandeau sombre (écrans de l'équipe) |
| `size` | `sm` `md` `lg` `xl` | `md` | 34, 42, 52 px, ou 44 à 76 px (ordinateur) |

Emplacements : `eyebrow`, `title`, défaut (ligne sous le titre), `action`.

```vue
<PageHeader variant="encre" eyebrow="Équipe · Semaine 3" :title="`${n} à approuver`">
  9 prêtes · 3 avec un visage à nommer
  <template #action><BaseButton variant="clair" size="sm" on-dark>Approuver les 9</BaseButton></template>
</PageHeader>
```

### BaseIcon

Icône au trait (24 × 24, `currentColor`). Décorative sans `label`.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `name` | String | **requis** | Clé de `icones.js` |
| `size` | Number | `24` | Côté en pixels |
| `strokeWidth` | Number | `2` | 2,4 pour une entrée active ou une petite taille |
| `label` | String | — | Nom accessible (`role="img"`) |

Noms : `photos` `cloche` `profil` `valider` `envoyer` `visages` `menu` `guide`
`reglages` `deconnexion` `tableau-de-bord` · `fermer` `telecharger` `partager`
`corbeille` `crayon` `recherche` `plus` `moins` `coche` `recharger` `filtre`
`lien-externe` `copier` · `fleche-gauche|droite|haut|bas` `chevron-gauche|droite|haut|bas` ·
`appareil-photo` `hors-ligne` `calendrier` `equipe` `courriel` `cadenas` `oeil`
`oeil-barre` `horloge` `maison` `dossier` · `alerte` `info` `interdit`.
Pour en ajouter une : une entrée dans `icones.js` et son nom ici.

```vue
<BaseIcon name="cloche" />
<BaseIcon name="hors-ligne" label="Hors ligne" :size="20" />
```

### BaseModal

Fenêtre modale : `role="dialog"`, `aria-modal`, piège de focus, Échap, retour du
focus à l'élément d'origine, défilement de la page bloqué. Téléportée dans `body`.
Les fenêtres s'empilent (seule celle du dessus répond au clavier).

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `v-model:open` | Boolean | `false` | |
| `title` | String | — | Nom accessible de la fenêtre (obligatoire, ou emplacement `title`) |
| `hideTitle` | Boolean | `false` | Titre réservé aux lecteurs d'écran |
| `description` | String | — | Phrase sous le titre (`aria-describedby`) |
| `size` | `sm` `md` `lg` | `md` | 400, 520 ou 720 px au plus |
| `position` | `centre` `bas` | `centre` | `bas` : panneau accroché au bas de l'écran |
| `role` | `dialog` `alertdialog` | `dialog` | |
| `persistent` | Boolean | `false` | Ni Échap, ni voile, ni bouton Fermer (traitement en cours) |
| `closeOnBackdrop` | Boolean | `true` | |
| `hideClose` | Boolean | `false` | Retire le bouton Fermer |

Événements : `close(raison)` — `echap`, `voile`, `bouton`, `programme` ; `closed` (fin de l'animation).
Emplacements : `title`, `description`, défaut et `footer` (tous deux reçoivent `{ close }`).
Focus initial : l'élément marqué `data-autofocus`, sinon la fenêtre. Exposé : `close()`, `el`.

```vue
<BaseModal v-model:open="ouvert" title="Nommer ce visage">
  <BaseSelect v-model="campeurId" label="Enfant" :options="campeurs" data-autofocus />
  <template #footer="{ close }"><BaseButton variant="fantome" @click="close()">Annuler</BaseButton><BaseButton @click="nommer">Enregistrer</BaseButton></template>
</BaseModal>
```

### ConfirmDialog

Confirmation (`alertdialog`) : question, conséquences annoncées, bouton d'action
nommé. Le focus arrive sur « Annuler ». Dans la plupart des cas, passer par
`useConfirm()` ; ce composant sert quand l'action doit montrer son chargement
dans la fenêtre.

| Prop | Type | Défaut | Rôle |
|---|---|---|---|
| `v-model:open` | Boolean | `false` | |
| `title` | String | **requis** | La question, objet nommé |
| `message` | String | — | Phrase d'explication |
| `consequences` | String[] | `[]` | Une conséquence par ligne |
| `confirmLabel` | String | **requis** | Verbe de l'action |
| `cancelLabel` | String | `Annuler` | |
| `destructive` | Boolean | `false` | Bouton « danger », icônes d'alerte |
| `loading` | Boolean | `false` | Bouton en chargement, fenêtre verrouillée |

Événements : `confirm` (la fenêtre reste ouverte : au parent de la fermer), `cancel` (déjà fermée).
Emplacement : défaut (remplace la liste des conséquences).

```vue
<ConfirmDialog v-model:open="ouvert" title="Supprimer la photo de Léa ?" destructive :loading="enCours"
  :consequences="['Ses parents ne la verront plus.', 'La suppression est définitive.']"
  confirm-label="Supprimer la photo" @confirm="supprimer" />
```

### ToastHost et ConfirmHost

Hôtes sans prop ni événement, **déjà montés une seule fois dans `App.vue`**. Ne pas
les monter ailleurs. `ToastHost` affiche la file de `useToast()` (zone
`role="status"`, trois messages visibles au plus, au-dessus de la barre du bas) ;
`ConfirmHost` affiche les demandes de `useConfirm()`.

### NavBar

Barre du bas sur fond encre, montée dans `App.vue`. Aucune prop. Elle n'apparaît
ni sur les routes publiques ni hors session. Parents : Photos (`/`), Alertes
(`/alertes`), Profil (`/profil`). Équipe : Approuver (`/approbation`), Envoyer
(`/upload`), Visages (`/selfie-station`), Plus — panneau avec Guide (`/guide`),
Administration (`/admin`, rôle ADMIN) et Se déconnecter (avec confirmation).
Entrée active : `aria-current="page"`, trait feu, icône et libellé plus gras.
Elle publie sa hauteur réelle dans la variable CSS `--nav-haut`.

---

## Composables

### useToast()

Messages brefs. Utilisable partout, y compris hors d'un composant.

| Méthode | Rôle |
|---|---|
| `success(message, options?)` `info(…)` `error(…)` | Affiche un message ; rend son identifiant |
| `show({ message, tone, duration, action: { label, onClick }, onExpire })` | Forme complète ; `duration: 0` = reste jusqu'à fermeture |
| `undoable(message, { delay = 8000, label = 'Annuler' })` | Message avec bouton « Annuler » ; promesse : `true` si annulé, `false` si le délai est écoulé |
| `dismiss(id)`, `clear()` | Ferme un message, ou tous |

Durées : 5 s, 8 s avec action ou pour une erreur. Le délai s'arrête au survol et au focus.
Faire l'action d'abord et la défaire si `undoable` rend `true` (une action remise
à la fin du délai serait perdue si l'onglet se ferme).

```js
const toast = useToast();
await rejeter(photo);
if (await toast.undoable('Photo rejetée')) await restaurer(photo);
```

### useConfirm()

Rend une fonction `confirm(options)` qui rend une promesse : `true` si l'action
est confirmée, `false` sinon. Options : `title` et `confirmLabel` (requis),
`message`, `consequences` (tableau), `cancelLabel`, `destructive`.

```js
const confirm = useConfirm();
const oui = await confirm({ title: 'Retirer Léa de la semaine 3 ?', confirmLabel: 'Retirer Léa', destructive: true,
  consequences: ['Ses photos de la semaine ne seront plus visibles par ses parents.'] });
```

### useAsync(fn, options?)

États d'un appel : chargement, erreur, données, relance. Si deux appels se
chevauchent, seul le dernier lancé compte.

| Option | Défaut | Rôle |
|---|---|---|
| `immediate` | `true` | Lancer tout de suite |
| `initialData` | `null` | Valeur de `data` avant le premier résultat |
| `resetOnExecute` | `false` | Vider `data` à chaque lancement |
| `defaultMessage` | message générique | Quand l'API ne fournit pas de message |
| `onError` | — | Rappel en cas d'échec |

Rend : `data`, `error`, `errorMessage` (le champ `error` de la réponse de l'API,
sinon le message par défaut), `loading`, `loaded`, `status` (`idle` `loading`
`error` `success`), `execute(...args)` (ne lève pas : rend `undefined` en cas
d'échec), `retry()` (mêmes arguments), `reset()`. Aussi exporté : `messageErreur(err)`.

```js
const { data: photos, loading, error, errorMessage, retry } = useAsync(
  () => axios.get('/api/photos').then((r) => r.data), { initialData: [] });
```

### useUid(prefixe?)

Rend un identifiant unique (`champ-12`) pour relier un contrôle à son libellé
(`for`, `aria-labelledby`, `aria-describedby`). À appeler une fois, dans `setup`.

```js
const id = useUid('filtre');
```

---

## Gabarit d'un écran qui charge des données

```vue
<PageHeader eyebrow="Semaine 3" title="Photos de Léa" />
<div v-if="loading && !photos.length" aria-busy="true"><Skeleton shape="block" /></div>
<ErrorState v-else-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />
<EmptyState v-else-if="!photos.length" icon="photos" title="Aucune photo pour l'instant" />
<ul v-else>…</ul>
```
