// État d'édition des visages d'une photo, commun à l'approbation et à la correction :
//   boites : visages détectés, coordonnées en fractions 0..1 de l'image
//   extra  : enfants ajoutés à la main (visage non détecté)
// `garderVisage(v)` décide si l'enfant proposé pour un visage est repris.
export function creerEtat(photo, garderVisage = () => true) {
  const boites = (photo.visages || []).map((v) => {
    const garde = !!v.campeurId && garderVisage(v);
    return {
      id: v.id,
      xMin: v.xMin, yMin: v.yMin, xMax: v.xMax, yMax: v.yMax,
      campeurId: garde ? v.campeurId : null,
      prenom: garde ? v.campeur?.prenom || '' : '',
      nom: garde ? v.campeur?.nom || '' : '',
      similarity: garde ? v.similarity || null : null,
    };
  });
  return { boites, extra: [] };
}

/** Enfants identifiés, sans doublon : [{ id, prenom, nom }]. */
export function enfantsIdentifies(etat) {
  const m = new Map();
  for (const b of etat.boites) if (b.campeurId) m.set(b.campeurId, { id: b.campeurId, prenom: b.prenom, nom: b.nom });
  for (const e of etat.extra) m.set(e.id, e);
  return [...m.values()];
}

export const nbSansNom = (etat) => etat.boites.filter((b) => !b.campeurId).length;

export function retirerEnfant(etat, id) {
  for (const b of etat.boites) {
    if (b.campeurId === id) { b.campeurId = null; b.prenom = ''; b.nom = ''; b.similarity = null; }
  }
  etat.extra = etat.extra.filter((e) => e.id !== id);
}

const sansAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Campeurs de la même semaine que la photo, pas encore identifiés, dont le nom contient `texte`. */
export function chercherCampeurs(campeurs, texte, semaineId, etat) {
  const q = sansAccents(texte.trim());
  if (!q) return [];
  const deja = new Set(enfantsIdentifies(etat).map((c) => c.id));
  return campeurs
    .filter((c) => !deja.has(c.id) && (!semaineId || c.semaineId === semaineId) && sansAccents(`${c.prenom} ${c.nom}`).includes(q))
    .slice(0, 8);
}
