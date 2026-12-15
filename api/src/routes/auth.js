const router = require('express').Router();
const prisma = require('../db');
const jwt = require('jsonwebtoken');
const { sendMagicLink } = require('../services/email');
const rateLimit = require('../middleware/rateLimit');
const { genererJeton, hacherJeton } = require('../middleware/auth');

const magicLinkLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, message: 'Trop de demandes de lien. Réessayez dans 15 minutes.' });
// /verify : les jetons (256 bits aléatoires) sont infalsifiables, mais on freine quand
// même l'énumération. Généreux pour l'usage légitime (reclics, 2e appareil).
const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: 'Trop de tentatives. Réessayez dans quelques minutes.' });

// Lien de connexion self-service : 24 h (tolérant aux délais de réception du courriel).
// Les liens d'accueil (import CSV / renvoi admin) gardent une durée longue, voir admin.js.
// Ces deux durées sont annoncées telles quelles dans services/email.js : les garder alignées.
const LOGIN_LINK_TTL_MS = 24 * 60 * 60 * 1000; // 24 heures
// Fenêtre de réutilisation après la 1re utilisation : permet de configurer un 2e appareil
// dans la foulée, sans laisser un lien transféré réutilisable pendant des jours.
const REUSE_WINDOW_MS = 60 * 60 * 1000; // 1 heure
// Durée de session parent : 7 jours (un seul clic couvre la semaine).
const PARENT_SESSION = '7d';

const REPONSE_LIEN = { message: 'Si ce courriel est enregistré, un lien vous a été envoyé.' };

// Création du lien + envoi du courriel, APRÈS la réponse HTTP : le délai de réponse
// est ainsi le même que le compte existe ou non, et un échec (base ou SMTP) est
// journalisé sans jamais remonter au client.
async function creerEtEnvoyerLien(parent) {
  try {
    const { jeton, tokenHash } = genererJeton();
    const expiresAt = new Date(Date.now() + LOGIN_LINK_TTL_MS);
    const link = await prisma.magicLink.create({ data: { parentId: parent.id, expiresAt, tokenHash } });
    try {
      await sendMagicLink(parent.email, jeton);
    } catch (err) {
      console.error('magic-link SMTP error:', err?.message || err);
      // Sans courriel, le lien est inutilisable : on ne le laisse pas en base.
      await prisma.magicLink.delete({ where: { id: link.id } }).catch(() => {});
    }
  } catch (err) {
    console.error('magic-link error (après réponse):', err);
  }
}

// POST /api/auth/magic-link  { email }
router.post('/magic-link', magicLinkLimiter, async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) return res.status(400).json({ error: 'Courriel requis' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Courriel invalide' });
    }

    // Les courriels des parents peuvent avoir été importés avec des majuscules
    // (import CSV) : comparaison insensible à la casse.
    // Un seul lien par courriel — lié à la première ligne Parent (le JWT émis à la
    // vérification porte le courriel et couvre donc tous les enfants).
    const parent = await prisma.parent.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      orderBy: { id: 'asc' },
      select: { id: true, email: true },
    });

    // Même réponse, au même moment, que le courriel soit connu ou non.
    res.json(REPONSE_LIEN);
    if (parent) creerEtEnvoyerLien(parent);
  } catch (err) {
    console.error('magic-link error:', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/auth/verify?token=xxx
router.get('/verify', verifyLimiter, async (req, res) => {
  try {
    const { token } = req.query;
    if (!token || typeof token !== 'string') return res.status(400).json({ error: 'Token manquant' });

    // Recherche par HACHAGE uniquement : la colonne `token` (cuid en clair, héritée,
    // encore remplie par défaut par Prisma) n'est jamais consultée et ne valide rien.
    const link = await prisma.magicLink.findUnique({
      where: { tokenHash: hacherJeton(token) },
      include: { parent: true },
    });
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
