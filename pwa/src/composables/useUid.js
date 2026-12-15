// Identifiant unique et stable pour relier un champ à son libellé, son aide et
// son erreur (`for`, `aria-describedby`, `aria-labelledby`).
let compteur = 0;

export function useUid(prefixe = 'id') {
  compteur += 1;
  return `${prefixe}-${compteur}`;
}
