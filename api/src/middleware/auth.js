const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const prisma = require('../db');
const { whereForUser } = require('../services/parentIdentity');

// Durée de session de l'équipe. 7 jours par défaut (décision du propriétaire) ;
// réglable par JWT_EXPIRES_IN (syntaxe jsonwebtoken : « 7d », « 12h », ou des secondes).
function dureeSessionEmploye() {
  const v = (process.env.JWT_EXPIRES_IN || '').trim();
  if (!v) return '7d';
  return /^\d+$/.test(v) ? Number(v) : v;
}

// Jeton de session d'un employé. `tokenVersion` permet la révocation : le jeton
// n'est accepté que si la valeur en base est restée la même (voir requireAuth).
function signerJetonEmploye(employe) {
  return jwt.sign(
    { id: employe.id, type: 'employe', role: employe.role, tokenVersion: employe.tokenVersion ?? 0 },
    process.env.JWT_SECRET,
    { expiresIn: dureeSessionEmploye() }
  );
}

// Jetons à usage ponctuel (lien magique, réinitialisation) : 256 bits aléatoires
// remis à la personne ; seul leur SHA-256 est enregistré (colonne `tokenHash`).
function hacherJeton(jeton) {
  return crypto.createHash('sha256').update(String(jeton)).digest('hex');
}

function genererJeton() {
  const jeton = crypto.randomBytes(32).toString('base64url');
  return { jeton, tokenHash: hacherJeton(jeton) };
}

const refus = (res) => res.status(401).json({ error: 'Token invalide ou expiré' });

// Vérifie la signature PUIS l'état en base, à chaque requête (une seule lecture légère) :
// - employé : doit encore exister et porter le même `tokenVersion` ; le rôle retenu est
//   celui de la base, jamais celui du jeton ;
// - parent : au moins une ligne Parent doit encore correspondre au jeton.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token manquant' });
  }
  let payload;
  try {
    payload = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return refus(res);
  }

  try {
    if (payload.type === 'employe') {
      if (!Number.isInteger(payload.id)) return refus(res);
      const employe = await prisma.employe.findUnique({
        where: { id: payload.id },
        select: { id: true, role: true, tokenVersion: true },
      });
      // Les jetons émis avant l'ajout de la revendication valent la version 0.
      const versionJeton = payload.tokenVersion ?? 0;
      if (!employe || employe.tokenVersion !== versionJeton) return refus(res);
      req.user = { ...payload, role: employe.role };
      return next();
    }

    if (payload.type === 'parent') {
      if (!payload.email && payload.id == null) return refus(res);
      const parent = await prisma.parent.findFirst({
        where: whereForUser(payload),
        select: { id: true },
      });
      if (!parent) return refus(res);
      req.user = payload;
      return next();
    }

    return refus(res);
  } catch (err) {
    console.error('requireAuth error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    const userRole = req.user?.role || req.user?.type;
    if (!roles.includes(userRole)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole, signerJetonEmploye, genererJeton, hacherJeton };
