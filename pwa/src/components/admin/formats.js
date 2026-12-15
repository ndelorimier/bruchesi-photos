// Petits formats partagés par les écrans d'administration.

const JOUR_MS = 24 * 60 * 60 * 1000;

const format = (options) => (d) => (d ? new Date(d).toLocaleDateString('fr-CA', options) : '');

/** « 12 juill. » */
export const jourCourt = format({ day: 'numeric', month: 'short' });
/** « 12 juill. 2026 » */
export const jourAnnee = format({ day: 'numeric', month: 'short', year: 'numeric' });
/** « mercredi 15 juillet » */
export const jourLong = format({ weekday: 'long', day: 'numeric', month: 'long' });
/** « 12 juill., 14 h 05 » */
export const jourHeure = format({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** pluriel(3, 'photo') → « 3 photos » ; pluriel(2, 'lien parent', 'liens parents'). */
export function pluriel(n, singulier, plusieurs = `${singulier}s`) {
  return `${n} ${n >= 2 ? plusieurs : singulier}`;
}

/**
 * 'en-cours' | 'a-venir' | 'terminee'. La date de fin est enregistrée à minuit :
 * la dernière journée compte en entier.
 */
export function etatSemaine(s, maintenant = new Date()) {
  const fin = new Date(s.dateFin);
  fin.setHours(23, 59, 59, 999);
  if (new Date(s.dateDebut) > maintenant) return 'a-venir';
  return fin < maintenant ? 'terminee' : 'en-cours';
}

export const ETATS_SEMAINE = {
  'en-cours': { tone: 'ok', label: 'En cours' },
  'a-venir': { tone: 'info', label: 'À venir' },
  terminee: { tone: 'neutre', label: 'Terminée' },
};

export const STATUTS_PHOTO = {
  PENDING: { tone: 'attention', label: 'En attente' },
  APPROVED: { tone: 'ok', label: 'Approuvée' },
  REJECTED: { tone: 'neutre', label: 'Rejetée' },
};

/** Ancienneté en jours entiers révolus. */
export const joursDepuis = (d) => Math.floor((Date.now() - new Date(d).getTime()) / JOUR_MS);
