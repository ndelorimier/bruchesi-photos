// Identité « L'affiche du lac » (refonte 2026). Les valeurs ci-dessous doublent
// les variables CSS de `src/style.css` (mêmes noms que `docs/maquette/tokens-site.css`) :
// elles sont écrites en dur ici pour que les modificateurs d'opacité de Tailwind
// (`bg-encre/80`) fonctionnent. Toute modification se fait AUX DEUX ENDROITS.
//
// Règles de contraste (voir `docs/maquette/composants.md`) :
//   - jamais `text-creme`, `text-papier` ou `text-white` sur `bg-feu` (2,93:1) ;
//   - sur `bg-feu`, le texte est `text-encre` ;
//   - le texte orange sur fond clair est `text-feu-texte`, jamais `text-feu`.
export default {
  content: ['./index.html', './src/**/*.{vue,js}'],
  theme: {
    extend: {
      colors: {
        creme: '#F4EDE0',
        sable: '#EAE0CE',
        papier: '#FFFCF6',
        encre: {
          DEFAULT: '#14233A',
          60: '#3D4859', // texte secondaire, opaque (7,95:1 sur crème)
          brume: '#C9D3DF', // texte secondaire sur fond encre
          lumiere: '#DCE3EC',
          survol: '#1D3250', // survol d'un aplat encre
        },
        ciel: '#A8D0E8',
        feu: {
          DEFAULT: '#E4642B',
          doux: '#EFA57C',
          texte: '#B4461A',
          survol: '#EC7A47',
          fonce: '#9A3B15', // survol du bouton « danger » (papier dessus : 6,9:1)
        },
        dispo: {
          'ok-fond': '#E4F2E4',
          'ok-texte': '#2C6B33',
          'presque-fond': '#FDEEDF',
          'presque-texte': '#A9541D',
          'complet-fond': '#EDEDED',
          'complet-texte': '#6B6B6B',
          'bientot-fond': '#A8D0E8',
          'bientot-texte': '#14233A',
        },
        gabarit: { fond: '#E9F2FA', rayure: '#DCE9F5' },

        // TRANSITOIRE — échelle `brand-*` des vues qui ne sont pas encore refaites
        // (vague 4). Elles posent du texte blanc sur `bg-brand-500` et `bg-brand-600` :
        // ces deux paliers sont donc alignés sur `feu-texte` (blanc dessus : 5,48:1)
        // et non sur `feu` (2,93:1). Ne pas utiliser `brand-*` dans du nouveau code.
        brand: {
          DEFAULT: '#B4461A',
          50: '#FDF3EC',
          100: '#FBE3D3',
          200: '#F6CBB1',
          300: '#EFA57C', // feu-doux
          400: '#E4642B', // feu
          500: '#B4461A', // feu-texte
          600: '#9A3B15',
          700: '#7F3111',
          800: '#65270E',
          900: '#4D1E0B',
        },
      },
      fontFamily: {
        sans: ['"Red Hat Display Variable"', 'system-ui', 'sans-serif'],
        display: ['Anton', 'Impact', '"Arial Narrow"', 'sans-serif'],
      },
      fontSize: {
        etiquette: ['13px', { lineHeight: '1.3' }],
        surtitre: ['14px', { lineHeight: '1.3' }],
      },
      letterSpacing: {
        surtitre: '0.14em',
        etiquette: '0.1em',
        display: '-0.005em',
        titre: '-0.02em',
      },
      spacing: {
        cible: '44px', // cible tactile minimale : `min-h-cible`, `w-cible`, `h-cible`
        champ: '52px', // hauteur d'un champ et d'un bouton principal
        nav: '76px', // hauteur minimale de la barre du bas ; la hauteur réelle (zone sûre comprise) est dans `--nav-haut`
      },
      borderRadius: {
        bloc: '16px', // cartes, panneaux, images
        champ: '12px', // champs de formulaire
        vignette: '10px', // vignettes de photo
        pastille: '999px', // boutons, pastilles d'état
      },
      borderWidth: {
        filet: '2px',
      },
      zIndex: {
        nav: '40',
        modale: '60',
        toast: '70',
      },
      transitionTimingFunction: {
        sortie: 'cubic-bezier(.2, .7, .2, 1)',
        doux: 'cubic-bezier(.22, .61, .36, 1)',
      },
    },
  },
  plugins: [],
};
