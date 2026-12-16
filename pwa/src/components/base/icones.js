// Jeu d'icônes au trait de Bruchési Photos (grille 24 × 24, bouts et angles ronds).
// Chaque entrée est le contenu d'un <svg> : uniquement des formes, jamais de
// couleur (le trait suit `currentColor`). Les tracés repris de la maquette sont
// ceux de `docs/maquette/*.dc.html`.
//
// Pour ajouter une icône : une clé en minuscules sans accent, des formes tracées
// sur la grille 24 × 24, et une ligne dans `docs/maquette/composants.md`.
export const ICONES = {
  // --- Navigation ---
  photos: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  cloche: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  profil: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  valider: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  envoyer: '<path d="M12 16V5"/><path d="M7 9l5-5 5 5"/><path d="M5 20h14"/>',
  visages: '<path d="M4 8V5h3"/><path d="M20 8V5h-3"/><path d="M4 16v3h3"/><path d="M20 16v3h-3"/><circle cx="12" cy="10" r="3"/><path d="M7.5 17a4.5 4.5 0 0 1 9 0"/>',
  menu: '<path d="M5 7h14"/><path d="M5 12h14"/><path d="M5 17h14"/>',
  guide: '<path d="M12 6c-2-1.3-4.5-2-8-2v14c3.5 0 6 .7 8 2 2-1.3 4.5-2 8-2V4c-3.5 0-6 .7-8 2z"/><path d="M12 6v14"/>',
  reglages: '<path d="M4 7h9"/><path d="M17 7h3"/><circle cx="15" cy="7" r="2"/><path d="M4 17h3"/><path d="M11 17h9"/><circle cx="9" cy="17" r="2"/>',
  deconnexion: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15 8l4 4-4 4"/><path d="M19 12H9"/>',
  'tableau-de-bord': '<rect x="3" y="3" width="8" height="10" rx="2"/><rect x="13" y="3" width="8" height="6" rx="2"/><rect x="13" y="11" width="8" height="10" rx="2"/><rect x="3" y="15" width="8" height="6" rx="2"/>',

  // --- Actions ---
  fermer: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  telecharger: '<path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>',
  partager: '<path d="M12 15V4"/><path d="M8 8l4-4 4 4"/><path d="M5 13v6h14v-6"/>',
  corbeille: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  crayon: '<path d="M4 20l1-4L16 5l3 3L8 19l-4 1z"/><path d="M14 7l3 3"/>',
  recherche: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  moins: '<path d="M5 12h14"/>',
  coche: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  recharger: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/>',
  filtre: '<path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/>',
  'lien-externe': '<path d="M14 5h5v5"/><path d="M19 5l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  copier: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',

  // --- Flèches et chevrons ---
  'fleche-gauche': '<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>',
  'fleche-droite': '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  'fleche-haut': '<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
  'fleche-bas': '<path d="M12 5v14"/><path d="M6 13l6 6 6-6"/>',
  'chevron-gauche': '<path d="M15 5l-7 7 7 7"/>',
  'chevron-droite': '<path d="M9 5l7 7-7 7"/>',
  'chevron-haut': '<path d="M5 15l7-7 7 7"/>',
  'chevron-bas': '<path d="M5 9l7 7 7-7"/>',

  // --- Objets ---
  'appareil-photo': '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  'hors-ligne': '<path d="M3 9a14 14 0 0 1 18 0"/><path d="M6.5 13a9 9 0 0 1 11 0"/><circle cx="12" cy="18" r="1.4"/><path d="M4 3l16 18"/>',
  calendrier: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/>',
  equipe: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4"/><path d="M18.5 14.5a6.5 6.5 0 0 1 3 5.5"/>',
  courriel: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 8l8 6 8-6"/>',
  cadenas: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  oeil: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'oeil-barre': '<path d="M10 5.2A9.6 9.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9"/><path d="M6.3 6.8A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M4 3l16 18"/>',
  horloge: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  maison: '<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-6h4v6"/>',
  dossier: '<path d="M3 7a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',

  // --- États ---
  alerte: '<path d="M12 4L2.5 20h19L12 4z"/><path d="M12 10v4.5"/><path d="M12 17.4v.1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6v.1"/>',
  interdit: '<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>',
};

export const NOMS_ICONES = Object.keys(ICONES);
