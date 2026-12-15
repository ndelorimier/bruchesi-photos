// Mise en forme des dates et des prénoms pour l'espace parents.

const majuscule = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

/** Date d'affichage d'une photo. L'API ne connaît pas l'heure de prise de vue : c'est la date de publication. */
export const datePhoto = (photo) => photo?.approuveAt || photo?.uploadedAt || null;

/** « Mercredi 15 juillet » ; l'année n'est ajoutée que si ce n'est pas l'année en cours. */
export function jourEnLettres(valeur) {
  if (!valeur) return '';
  const d = new Date(valeur);
  const options = { weekday: 'long', day: 'numeric', month: 'long' };
  if (d.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return majuscule(d.toLocaleDateString('fr-CA', options));
}

/** « 14 h 32 » */
export function heureEnLettres(valeur) {
  if (!valeur) return '';
  return new Date(valeur).toLocaleTimeString('fr-CA', { hour: 'numeric', minute: '2-digit' });
}

/** « 12 au 18 juillet ». Les dates de semaine sont enregistrées à minuit UTC : on les lit en UTC. */
export function periodeSemaine(semaine) {
  if (!semaine?.dateDebut || !semaine?.dateFin) return '';
  const debut = new Date(semaine.dateDebut);
  const fin = new Date(semaine.dateFin);
  const jourMois = { day: 'numeric', month: 'long', timeZone: 'UTC' };
  const memeMois = debut.getUTCMonth() === fin.getUTCMonth();
  const de = memeMois ? String(debut.getUTCDate()) : debut.toLocaleDateString('fr-CA', jourMois);
  return `${de} au ${fin.toLocaleDateString('fr-CA', jourMois)}`;
}

/** ['Léa', 'Tom', 'Zoé'] → « Léa, Tom et Zoé » */
export function enumerer(noms) {
  if (noms.length < 2) return noms[0] || '';
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

/** « de Léa », « d'Arthur » */
export function deQui(nom) {
  return /^[aeiouàâäéèêëîïôöùûü]/i.test(nom) ? `d'${nom}` : `de ${nom}`;
}

/** Prénoms distincts des enfants du parent présents sur une photo. */
export function prenomsPhoto(photo) {
  return [...new Set((photo?.tags || []).map((t) => t.campeur?.prenom).filter(Boolean))];
}

/** Regroupe une liste DÉJÀ TRIÉE par jour : [{ cle, titre, elements }]. L'ordre est conservé. */
export function grouperParJour(liste, dateDe) {
  const groupes = [];
  for (const element of liste) {
    const valeur = dateDe(element);
    const cle = valeur ? new Date(valeur).toDateString() : 'sans-date';
    let groupe = groupes[groupes.length - 1];
    if (!groupe || groupe.cle !== cle) {
      groupe = { cle, titre: valeur ? jourEnLettres(valeur) : 'Sans date', elements: [] };
      groupes.push(groupe);
    }
    groupe.elements.push(element);
  }
  return groupes;
}
