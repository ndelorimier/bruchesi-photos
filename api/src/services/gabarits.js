const prisma = require('../db');
const compreface = require('./compreface');

// Suppression fiable des gabarits faciaux (sujets CompreFace) — Loi 25.
// Une suppression qui échoue (CompreFace éteint, réseau coupé) n'est jamais
// perdue : elle est inscrite dans SuppressionGabarit puis rejouée par le cycle
// de rétention jusqu'à réussir.

const LONGUEUR_MAX_ERREUR = 500;

const messageErreur = (err) => String((err && err.message) || err).slice(0, LONGUEUR_MAX_ERREUR);

// Un 404 de CompreFace signifie que le sujet n'existe pas (ou plus) : le but est atteint.
const sujetAbsent = (err) => Boolean(err && err.response && err.response.status === 404);

// Tente de supprimer le sujet tout de suite. En cas d'échec, l'inscrit dans la file.
// Ne lève PAS si CompreFace échoue ; lève seulement si la mise en file elle-même
// échoue (base injoignable) : l'appelant ne doit alors pas considérer le gabarit effacé.
// Retour : { supprime: true, enFile: false } ou { supprime: false, enFile: true }.
async function demanderSuppressionGabarit(subjectId) {
  if (!subjectId) return { supprime: false, enFile: false };
  try {
    await compreface.supprimerSujet(subjectId);
    return { supprime: true, enFile: false };
  } catch (err) {
    if (sujetAbsent(err)) return { supprime: true, enFile: false };
    await prisma.suppressionGabarit.create({
      data: { compreFaceSubjectId: subjectId, tentatives: 1, derniereErreur: messageErreur(err) },
    });
    console.warn(`[gabarits] suppression du sujet ${subjectId} en échec, mise en file pour rejeu (${messageErreur(err)})`);
    return { supprime: false, enFile: true };
  }
}

// Retente les suppressions en attente (traiteAt nul).
// Retour : { traitees, echecs, obsoletes }.
async function rejouerSuppressions() {
  const lignes = await prisma.suppressionGabarit.findMany({
    where: { traiteAt: null },
    orderBy: { createdAt: 'asc' },
  });
  let traitees = 0, echecs = 0, obsoletes = 0;

  for (const l of lignes) {
    // Garde-fou : si un campeur porte de nouveau ce sujet, c'est qu'il a été
    // ré-enrôlé depuis (nouveau consentement). Rejouer la suppression détruirait
    // un gabarit légitime : on clôt la ligne sans rien supprimer.
    const reEnrole = await prisma.campeur.findFirst({
      where: { compreFaceSubjectId: l.compreFaceSubjectId },
      select: { id: true },
    });
    if (reEnrole) {
      await prisma.suppressionGabarit.update({
        where: { id: l.id },
        data: { traiteAt: new Date(), derniereErreur: 'Obsolète : sujet ré-enrôlé depuis, rien supprimé.' },
      });
      obsoletes++;
      continue;
    }

    try {
      try {
        await compreface.supprimerSujet(l.compreFaceSubjectId);
      } catch (err) {
        if (!sujetAbsent(err)) throw err;
      }
      await prisma.suppressionGabarit.update({
        where: { id: l.id },
        data: { tentatives: { increment: 1 }, traiteAt: new Date(), derniereErreur: null },
      });
      traitees++;
    } catch (err) {
      await prisma.suppressionGabarit.update({
        where: { id: l.id },
        data: { tentatives: { increment: 1 }, derniereErreur: messageErreur(err) },
      });
      echecs++;
    }
  }

  if (lignes.length) {
    console.log(`[gabarits] rejeu : ${traitees} gabarit(s) supprimé(s), ${echecs} encore en échec, ${obsoletes} obsolète(s).`);
  }
  return { traitees, echecs, obsoletes };
}

module.exports = { demanderSuppressionGabarit, rejouerSuppressions };
