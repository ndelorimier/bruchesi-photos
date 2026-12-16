const crypto = require('crypto');
const prisma = require('../db');
const { genererJeton } = require('../middleware/auth');
const { sendInvitation } = require('./email');

// Envoi des invitations en tâche de fond.
//
// Les courriels partaient un par un DANS la requête HTTP : au-delà de quelques
// dizaines de parents, la requête dépassait le délai de 100 s de Cloudflare.
// Ici la tâche est lancée, la route répond, l'envoi continue avec une
// concurrence limitée, et la progression se lit par `lireTache(id)`.
//
// LIMITE CONNUE : l'état vit dans la mémoire du processus.
// - Un redémarrage de l'API interrompt la tâche en cours et efface sa progression
//   (la route de progression répond alors 404). Rien n'est perdu pour autant : un
//   parent sans courriel envoyé n'a pas de lien, il reste « à inviter » et sera
//   repris au prochain « Envoyer les invitations ».
// - Ne convient qu'à UNE seule instance de l'API (c'est le cas : un conteneur `app`).

const SEUIL_ARRIERE_PLAN = 20;                          // en dessous : la route attend la fin
const CONCURRENCE = 3;                                  // envois simultanés (SMTP en pool)
const LIEN_ACCUEIL_TTL_MS = 7 * 24 * 60 * 60 * 1000;    // lien d'accueil : 7 jours (voir email.js)
const CONSERVATION_MS = 60 * 60 * 1000;                 // une tâche terminée reste lisible 1 h

const taches = new Map(); // id -> tâche

function purgerAnciennes() {
  const limite = Date.now() - CONSERVATION_MS;
  for (const [id, t] of taches) {
    if (t.statut === 'TERMINEE' && t.termineAt.getTime() < limite) taches.delete(id);
  }
}

// Vue publique d'une tâche (aucun courriel, seulement des comptes).
function vue(t) {
  return {
    tacheId: t.id,
    statut: t.statut,          // EN_COURS | TERMINEE
    total: t.total,
    envoyees: t.envoyees,
    echecs: t.echecs,
    creeAt: t.creeAt,
    termineAt: t.termineAt,
  };
}

// Un envoi : le lien n'est gardé que si le courriel est parti. Sinon il est
// retiré, pour que le parent reste « à inviter » au lieu d'être marqué invité
// sans avoir rien reçu.
async function envoyerUne({ email, parentId }) {
  const { jeton, tokenHash } = genererJeton();
  const link = await prisma.magicLink.create({
    data: { parentId, expiresAt: new Date(Date.now() + LIEN_ACCUEIL_TTL_MS), tokenHash },
  });
  try {
    await sendInvitation(email, jeton);
  } catch (err) {
    await prisma.magicLink.delete({ where: { id: link.id } }).catch(() => {});
    throw err;
  }
}

async function executer(tache, destinataires) {
  let prochain = 0;
  const ouvrier = async () => {
    while (prochain < destinataires.length) {
      const d = destinataires[prochain++];
      try {
        await envoyerUne(d);
        tache.envoyees++;
      } catch (err) {
        tache.echecs++;
        // Pas de courriel dans les journaux : l'identifiant de la ligne Parent suffit.
        console.error(`[invitations] échec pour le parent ${d.parentId} : ${(err && err.message) || err}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCE, destinataires.length) }, ouvrier));
  tache.statut = 'TERMINEE';
  tache.termineAt = new Date();
  return vue(tache);
}

// Tâche en cours, s'il y en a une (une seule à la fois : deux lancements
// simultanés enverraient chaque invitation en double).
function tacheEnCours() {
  for (const t of taches.values()) if (t.statut === 'EN_COURS') return t;
  return null;
}

// lancerInvitations([{ email, parentId }]) → { tache, fin, dejaEnCours }
// `tache` : vue instantanée ; `fin` : promesse de la vue finale (ne rejette jamais).
function lancerInvitations(destinataires) {
  purgerAnciennes();
  const active = tacheEnCours();
  if (active) return { tache: vue(active), fin: active.fin, dejaEnCours: true };

  const tache = {
    id: crypto.randomUUID(),
    statut: 'EN_COURS',
    total: destinataires.length,
    envoyees: 0,
    echecs: 0,
    creeAt: new Date(),
    termineAt: null,
    fin: null,
  };
  taches.set(tache.id, tache);
  tache.fin = executer(tache, destinataires).catch((err) => {
    console.error('[invitations] tâche interrompue :', (err && err.message) || err);
    tache.statut = 'TERMINEE';
    tache.termineAt = new Date();
    return vue(tache);
  });
  return { tache: vue(tache), fin: tache.fin, dejaEnCours: false };
}

function lireTache(id) {
  const t = taches.get(String(id));
  return t ? vue(t) : null;
}

module.exports = { lancerInvitations, lireTache, SEUIL_ARRIERE_PLAN, CONCURRENCE };
