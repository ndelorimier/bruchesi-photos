const router = require('express').Router();
const prisma = require('../db');
const jwt = require('jsonwebtoken');
const { sendMagicLink } = require('../services/email');
const rateLimit = require('../middleware/rateLimit');

const magicLinkLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, message: 'Trop de demandes de lien. Réessayez dans 15 minutes.' });
// /verify : les jetons (cuid) sont infalsifiables en pratique, mais on freine quand
// même l'énumération. Généreux pour l'usage légitime (reclics, 2e appareil).
const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: 'Trop de tentatives. Réessayez dans quelques minutes.' });

// Lien de connexion self-service : 24 h (tolérant aux délais de réception du courriel).
// Les liens d'accueil (import CSV / renvoi admin) gardent une durée longue, voir admin.js.
const LOGIN_LINK_TTL_MS = 24 * 60 * 60 * 1000; // 24 heures
// Fenêtre de réutilisation après la 1re utilisation : permet de configurer un 2e appareil
// dans la foulée, sans laisser un lien transféré réutilisable pendant des jours.
const REUSE_WINDOW_MS = 60 * 60 * 1000; // 1 heure
// Durée de session parent : 7 jours (un seul clic couvre la semaine ; reste court face à
// l'absence de révocation côté serveur — voir revue sécurité).
const PARENT_SESSION = '7d';

// POST /api/auth/magic-link  { email }
router.post('/magic-link', magicLinkLimiter, async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email requis' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Email invalide' });
    }

    const parents = await prisma.parent.findMany({ where: { email } });
    if (!parents.length) {
      // Réponse identique pour ne pas révéler si l'email existe
      return res.json({ message: 'Si cet email est enregistré, un lien vous a été envoyé.' });
    }

    // Un seul magic link par email — lie au premier parent trouvé (le JWT émis à la
    // vérification porte le courriel et couvre donc tous les enfants).
    const expiresAt = new Date(Date.now() + LOGIN_LINK_TTL_MS);
    const link = await prisma.magicLink.create({
      data: { parentId: parents[0].id, expiresAt },
    });

    await sendMagicLink(email, link.token);
    res.json({ message: 'Si cet email est enregistré, un lien vous a été envoyé.' });
  } catch (err) {
    console.error('magic-link error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/auth/verify?token=xxx
router.get('/verify', verifyLimiter, async (req, res) => {
  try {
    const { token } = req.query;
    if (!token) return res.status(400).json({ error: 'Token manquant' });

    const link = await prisma.magicLink.findUnique({ where: { token }, include: { parent: true } });
    if (!link || link.expiresAt < new Date()) {
      return res.status(401).json({ error: 'Lien invalide ou expiré' });
    }
    // Réutilisable sur plusieurs appareils, mais seulement dans une courte fenêtre après
    // la 1re utilisation (limite l'abus d'un lien transféré). Au-delà : redemander un lien.
    if (link.usedAt && Date.now() - link.usedAt.getTime() > REUSE_WINDOW_MS) {
      return res.status(401).json({ error: 'Lien déjà utilisé. Demandez un nouveau lien.' });
    }

    const email = link.parent.email;
    // On enregistre la 1re utilisation (démarre la fenêtre de réutilisation).
    if (!link.usedAt) await prisma.magicLink.update({ where: { id: link.id }, data: { usedAt: new Date() } });
    // Activer TOUTES les lignes Parent de ce courriel (un parent peut avoir plusieurs enfants)
    await prisma.parent.updateMany({ where: { email }, data: { compteActif: true } });

    // Le jeton porte le COURRIEL : le parent voit tous ses enfants, pas seulement le premier
    const jwt_token = jwt.sign(
      { email, type: 'parent' },
      process.env.JWT_SECRET,
      { expiresIn: PARENT_SESSION }
    );
    res.json({ token: jwt_token });
  } catch (err) {
    console.error('verify error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

module.exports = router;
