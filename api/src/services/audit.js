const prisma = require('../db');

// Journal d'audit (table AuditLog) : qui a fait quoi, sur quelle cible.
//
// Deux garanties :
// 1. `journaliser` n'échoue JAMAIS vers l'appelant : une trace qui ne s'écrit pas
//    est consignée dans les journaux du serveur, l'action métier continue.
// 2. `detail` ne contient aucun renseignement personnel : des identifiants, des
//    comptes, des codes. Le filtre ci-dessous est un filet de sécurité (il retire
//    ce qui ressemble à un courriel ou à un nom) ; il ne dispense pas l'appelant
//    de ne passer que des identifiants et des nombres.

const ACTEURS = ['EMPLOYE', 'PARENT', 'SYSTEME'];
// « nom » seul ou en fin de clé (parentNom), jamais en simple sous-chaîne (« nombre » passe).
const CLES_INTERDITES = [
  /e-?mail|courriel|pr[ée]nom|adresse|t[ée]l[ée]phone|commentaire|password|motdepasse|token|jeton/i,
  /^(nom|name)$/i,
  /(Nom|Name)$/,
];
const cleInterdite = (cle) => CLES_INTERDITES.some((re) => re.test(cle));
const LONGUEUR_MAX_TEXTE = 80;
const TAILLE_MAX_LISTE = 500;

const estEntier = (v) => Number.isInteger(v);

// Valeur acceptée telle quelle : nombre, booléen, null, code court sans « @ » ni espace.
function valeurSimple(v) {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return v.length <= LONGUEUR_MAX_TEXTE && !/[@\s]/.test(v);
  return false;
}

// Ne garde que les clés sûres : valeurs simples, ou listes d'entiers (identifiants).
function nettoyerDetail(detail) {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return null;
  const propre = {};
  for (const [cle, v] of Object.entries(detail)) {
    if (v === undefined || cleInterdite(cle)) continue;
    if (valeurSimple(v)) propre[cle] = v;
    else if (Array.isArray(v) && v.every(estEntier)) propre[cle] = v.slice(0, TAILLE_MAX_LISTE);
  }
  return Object.keys(propre).length ? propre : null;
}

// journaliser({ acteurType, acteurId, action, cibleType, cibleId, detail })
// Retourne true si la trace est écrite, false sinon. Ne lève jamais.
async function journaliser({ acteurType = 'SYSTEME', acteurId = null, action, cibleType, cibleId = null, detail = null } = {}) {
  try {
    if (!ACTEURS.includes(acteurType) || !action || !cibleType) {
      throw new Error('acteurType, action et cibleType sont requis');
    }
    const data = {
      acteurType,
      acteurId: estEntier(acteurId) ? acteurId : null,
      action: String(action),
      cibleType: String(cibleType),
      cibleId: estEntier(cibleId) ? cibleId : null,
    };
    const propre = nettoyerDetail(detail);
    if (propre) data.detail = propre;
    await prisma.auditLog.create({ data });
    return true;
  } catch (err) {
    console.error(`[audit] trace non écrite (${action || 'action inconnue'}) : ${(err && err.message) || err}`);
    return false;
  }
}

module.exports = { journaliser, nettoyerDetail };
