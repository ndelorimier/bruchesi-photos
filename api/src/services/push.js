const webpush = require('web-push');
const prisma = require('../db');

webpush.setVapidDetails(
  process.env.VAPID_EMAIL || 'mailto:admin@bruchesi.com',
  process.env.VAPID_PUBLIC_KEY || '',
  process.env.VAPID_PRIVATE_KEY || ''
);

// Envoie `payload` à tous les abonnements des parents donnés.
// Un abonnement pour lequel le service push répond 404 ou 410 n'existe plus (appli
// désinstallée, permission retirée) : il est supprimé en base.
// Renvoie { envoyees, echecs, supprimes }.
async function sendToParents(parentIds, payload) {
  const subs = await prisma.pushSubscription.findMany({
    where: { parentId: { in: parentIds } },
  });
  const unique = Object.values(
    Object.fromEntries(subs.map(s => [s.endpoint, s]))
  );
  const results = await Promise.allSettled(
    unique.map(sub =>
      webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload)
      )
    )
  );

  const perimes = [];
  let echecs = 0;
  results.forEach((r, i) => {
    if (r.status !== 'rejected') return;
    echecs += 1;
    const code = r.reason && r.reason.statusCode;
    if (code === 404 || code === 410) perimes.push(unique[i].endpoint);
  });
  if (echecs > 0) console.warn(`[push] ${echecs}/${results.length} notifications échouées`);

  let supprimes = 0;
  if (perimes.length) {
    try {
      const r = await prisma.pushSubscription.deleteMany({ where: { endpoint: { in: perimes } } });
      supprimes = (r && r.count) || 0;
      console.warn(`[push] ${perimes.length} abonnement(s) périmé(s) (404/410) supprimé(s)`);
    } catch (err) {
      console.error('[push] suppression des abonnements périmés échouée:', err.message);
    }
  }
  return { envoyees: results.length - echecs, echecs, supprimes };
}

module.exports = { sendToParents };
