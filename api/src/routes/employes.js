const router = require('express').Router();
const prisma = require('../db');
const bcrypt = require('bcrypt');
const { requireAuth, signerJetonEmploye, genererJeton, hacherJeton } = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const { sendPasswordReset } = require('../services/email');

const loginLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: 10, message: 'Trop de tentatives de connexion. Réessayez dans 5 minutes.' });
const resetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, message: 'Trop de demandes de réinitialisation. Réessayez dans 15 minutes.' });
// 24 heures (tolérant aux délais de courriel). Durée annoncée telle quelle dans
// services/email.js (sendPasswordReset) : garder les deux alignées.
const RESET_TTL_MS = 24 * 60 * 60 * 1000;

// Les courriels des employés sont toujours enregistrés en minuscules
// (admin.js et scripts/create-admin.js) : on normalise la saisie avant de chercher.
const normaliserCourriel = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

// Hachage factice : quand le compte n'existe pas, on fait quand même un bcrypt.compare
// pour que le délai de réponse ne révèle pas l'existence du compte.
let hachageFactice;
function obtenirHachageFactice() {
  if (!hachageFactice) hachageFactice = bcrypt.hash('compte-inexistant', 12);
  return hachageFactice;
}

// POST /api/employes/login  { email, password }
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const email = normaliserCourriel(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Courriel et mot de passe requis' });
    }

    const employe = await prisma.employe.findUnique({ where: { email } });
    const valid = await bcrypt.compare(password, employe ? employe.passwordHash : await obtenirHachageFactice());
    if (!employe || !valid) return res.status(401).json({ error: 'Identifiants invalides' });

    res.json({ token: signerJetonEmploye(employe), role: employe.role, prenom: employe.prenom });
  } catch (err) {
    console.error('employes/login error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// PUT /api/employes/password  { currentPassword, newPassword }
// Révoque toutes les sessions du compte (tokenVersion + 1) et renvoie un NOUVEAU jeton
// pour que l'appareil qui vient de faire le changement reste connecté.
router.put('/password', requireAuth, async (req, res) => {
  try {
    if (req.user.type !== 'employe') return res.status(403).json({ error: 'Accès refusé' });
    const { currentPassword, newPassword } = req.body;
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Mot de passe actuel et nouveau requis' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'Nouveau mot de passe : 8 caractères minimum' });
    }
    const employe = await prisma.employe.findUnique({ where: { id: req.user.id } });
    if (!employe) return res.status(404).json({ error: 'Employé introuvable' });

    const valid = await bcrypt.compare(currentPassword, employe.passwordHash);
    if (!valid) return res.status(401).json({ error: 'Mot de passe actuel incorrect' });

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const maj = await prisma.employe.update({
      where: { id: employe.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
      select: { id: true, role: true, tokenVersion: true },
    });
    return res.json({ message: 'Mot de passe mis à jour.', token: signerJetonEmploye(maj) });
  } catch (err) {
    console.error('employes/password error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Création du lien + envoi du courriel, APRÈS la réponse HTTP : même délai de réponse
// que le compte existe ou non ; un échec est journalisé, jamais renvoyé au client.
async function creerEtEnvoyerReinitialisation(employe) {
  try {
    const { jeton, tokenHash } = genererJeton();
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);
    await prisma.passwordReset.create({ data: { employeId: employe.id, expiresAt, tokenHash } });
    await sendPasswordReset(employe.email, jeton);
  } catch (err) {
    console.error('forgot-password error (après réponse):', err?.message || err);
  }
}

// POST /api/employes/forgot-password  { email }
// Réponse identique que le courriel existe ou non (anti-énumération).
router.post('/forgot-password', resetLimiter, async (req, res) => {
  const reponseGenerique = { message: 'Si ce courriel correspond à un compte, un lien de réinitialisation a été envoyé.' };
  try {
    const email = normaliserCourriel(req.body?.email);
    if (!email) return res.status(400).json({ error: 'Courriel requis' });

    const employe = await prisma.employe.findUnique({ where: { email }, select: { id: true, email: true } });
    res.json(reponseGenerique);
    if (employe) creerEtEnvoyerReinitialisation(employe);
  } catch (err) {
    console.error('forgot-password error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/employes/reset-password  { token, newPassword }
router.post('/reset-password', resetLimiter, async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (typeof token !== 'string' || typeof newPassword !== 'string' || !token || !newPassword) {
      return res.status(400).json({ error: 'Lien et nouveau mot de passe requis' });
    }
    if (newPassword.length < 8) return res.status(400).json({ error: 'Nouveau mot de passe : 8 caractères minimum' });

    // Recherche par HACHAGE uniquement : la colonne `token` (cuid en clair, héritée,
    // encore remplie par défaut par Prisma) n'est jamais consultée et ne valide rien.
    const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: hacherJeton(token) } });
    if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
      return res.status(400).json({ error: 'Lien invalide ou expiré. Demandez-en un nouveau.' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction([
      // tokenVersion + 1 : toutes les sessions ouvertes avec l'ancien mot de passe tombent.
      prisma.employe.update({ where: { id: reset.employeId }, data: { passwordHash, tokenVersion: { increment: 1 } } }),
      prisma.passwordReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } }),
      // Invalider les autres liens en attente pour ce compte
      prisma.passwordReset.updateMany({
        where: { employeId: reset.employeId, usedAt: null, id: { not: reset.id } },
        data: { usedAt: new Date() },
      }),
    ]);
    return res.json({ message: 'Mot de passe réinitialisé. Vous pouvez vous connecter.' });
  } catch (err) {
    console.error('reset-password error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

module.exports = router;
