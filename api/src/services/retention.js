const fs = require('fs');
const path = require('path');
const prisma = require('../db');
const { demanderSuppressionGabarit, rejouerSuppressions } = require('./gabarits');

const DAY_MS = 24 * 60 * 60 * 1000;

// Housekeeping TOUJOURS sûr (aucune donnée utile détruite)
async function purgerLiensExpires() {
  const res = await prisma.magicLink.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  if (res.count) console.log(`[rétention] ${res.count} lien(s) magique(s) expiré(s) supprimé(s).`);
}

async function purgerVieillesNotifications() {
  const cutoff = new Date(Date.now() - 90 * DAY_MS);
  const res = await prisma.notification.deleteMany({ where: { sentAt: { lt: cutoff } } });
  if (res.count) console.log(`[rétention] ${res.count} notification(s) de plus de 90 j supprimée(s).`);
}

// Purge des PHOTOS — désactivée tant que RETENTION_DAYS n'est pas défini (Loi 25 : à activer
// avec un délai décidé, ex. RETENTION_DAYS=90). Supprime les photos plus vieilles que ce délai,
// QUEL QUE SOIT leur statut : PENDING, APPROVED et REJECTED (une photo refusée reste une
// photo d'enfant sur disque ; aucun filtre de statut ne doit être ajouté ici).
async function purgerPhotos() {
  const days = Number(process.env.RETENTION_DAYS);
  if (!days || days <= 0) {
    console.log('[rétention] Purge des photos désactivée (RETENTION_DAYS non défini).');
    return;
  }
  const cutoff = new Date(Date.now() - days * DAY_MS);
  const photos = await prisma.photo.findMany({
    where: { uploadedAt: { lt: cutoff } },
    select: { id: true, fichierPath: true, thumbnailPath: true },
  });
  if (!photos.length) return;

  const ids = photos.map((p) => p.id);
  await prisma.$transaction([
    prisma.notification.deleteMany({ where: { photoId: { in: ids } } }),
    prisma.photoTag.deleteMany({ where: { photoId: { in: ids } } }),
    prisma.visage.deleteMany({ where: { photoId: { in: ids } } }), // sinon FK RESTRICT → purge en échec
    prisma.photo.deleteMany({ where: { id: { in: ids } } }),
  ]);

  const mediumDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'medium');
  let fichiers = 0;
  for (const p of photos) {
    const cibles = [p.fichierPath, p.thumbnailPath];
    if (p.fichierPath) cibles.push(path.join(mediumDir, path.basename(p.fichierPath))); // dérivé « medium »
    for (const f of cibles) {
      if (f) { try { fs.unlinkSync(f); fichiers++; } catch { /* déjà absent */ } }
    }
  }
  console.log(`[rétention] ${photos.length} photo(s) de plus de ${days} j supprimée(s) (${fichiers} fichier(s) disque).`);
}

// ─── Purge de fin de saison ──────────────────────────────────────────────────────────
// DÉSACTIVÉE tant que PURGE_SAISON_JOURS n'est pas un entier > 0. DESTRUCTIVE ET
// IRRÉVERSIBLE. Pour chaque semaine terminée depuis plus de N jours :
//   1. données biométriques de TOUS ses campeurs : gabarit CompreFace (ou mise en file),
//      fichiers de référence dans profiles/, lignes FaceProfile ;
//   2. puis lignes Campeur et Parent, seulement pour les campeurs « supprimables ».
// Un campeur N'EST PAS supprimable (il est conservé et compté comme « reporté ») si :
//   - il est encore lié à des photos (PhotoTag ou Visage) : c'est RETENTION_DAYS qui
//     décide du sort des photos, la purge de saison ne détache rien ;
//   - un de ses parents (même courriel) a un enfant dans une semaine non expirée ;
//   - une de ses photos de référence n'a pas pu être effacée (chemin hors de profiles/
//     ou erreur disque) ou son gabarit n'a pu être ni supprimé ni mis en file.
// ConsentementHistorique et AuditLog ne sont JAMAIS touchés.
function joursPurgeSaison() {
  const n = Number(process.env.PURGE_SAISON_JOURS);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

const normaliserCourriel = (e) => String(e || '').trim().toLowerCase();

function estDansDossier(dossier, fichier) {
  const base = path.resolve(dossier) + path.sep;
  return path.resolve(fichier).startsWith(base);
}

// Efface un fichier de référence. 'efface' = supprimé à l'instant ; 'absent' = il n'était
// déjà plus là ; null = on n'a pas pu (ou pas voulu : chemin hors de profiles/) l'effacer.
function effacerFichierProfil(profileDir, fichier) {
  if (!fichier || !estDansDossier(profileDir, fichier)) return null;
  try {
    fs.unlinkSync(fichier);
    return 'efface';
  } catch (err) {
    return err.code === 'ENOENT' ? 'absent' : null;
  }
}

async function purgerSemaine(semaine, { courrielsActifs, profileDir, fichiersProfils }) {
  const bilan = {
    gabaritsSupprimes: 0, gabaritsEnFile: 0, fichiersReference: 0, faceProfiles: 0,
    campeurs: 0, parents: 0, campeursReportes: 0, casAmbigus: 0,
  };
  const campeurs = await prisma.campeur.findMany({
    where: { semaineId: semaine.id },
    include: {
      faceProfiles: true,
      parents: { select: { id: true, email: true } },
      _count: { select: { photoTags: true, visages: true } },
    },
  });

  const supprimables = [];
  for (const c of campeurs) {
    let biometrieEffacee = true;

    // 1a. Gabarit CompreFace
    if (c.compreFaceSubjectId) {
      try {
        const r = await demanderSuppressionGabarit(c.compreFaceSubjectId);
        if (r.enFile) bilan.gabaritsEnFile++; else bilan.gabaritsSupprimes++;
        await prisma.campeur.update({ where: { id: c.id }, data: { compreFaceSubjectId: null, statut: 'AUCUN' } });
      } catch (err) {
        biometrieEffacee = false;
        console.error(`[purge saison] campeur ${c.id} : gabarit ni supprimé ni mis en file (${err.message})`);
      }
    }

    // 1b. Photos de référence : fichier d'abord, ligne FaceProfile seulement si le fichier a disparu.
    const profilsEffaces = [];
    for (const fp of c.faceProfiles) {
      const r = effacerFichierProfil(profileDir, fp.fichierPath);
      if (r) {
        profilsEffaces.push(fp.id);
        if (r === 'efface') bilan.fichiersReference++;
      } else {
        biometrieEffacee = false;
        bilan.casAmbigus++;
        console.warn(`[purge saison] campeur ${c.id} : photo de référence ${fp.id} NON effacée (chemin hors de profiles/ ou erreur disque) — à traiter à la main.`);
      }
    }
    if (profilsEffaces.length) {
      const r = await prisma.faceProfile.deleteMany({ where: { id: { in: profilsEffaces } } });
      bilan.faceProfiles += r.count;
    }
    // Fichiers orphelins du même campeur (écrits sans ligne FaceProfile) : <id>-<type>-<horodatage>.jpg
    for (const nom of fichiersProfils) {
      if (nom.startsWith(`${c.id}-`) && effacerFichierProfil(profileDir, path.join(profileDir, nom)) === 'efface') {
        bilan.fichiersReference++;
      }
    }

    // 2. La ligne Campeur (et ses lignes Parent) peut-elle partir ?
    const lieAPhotos = c._count.photoTags > 0 || c._count.visages > 0;
    const parentActif = c.parents.some((p) => courrielsActifs.has(normaliserCourriel(p.email)));
    if (biometrieEffacee && !lieAPhotos && !parentActif) supprimables.push(c);
    else bilan.campeursReportes++;
  }

  if (supprimables.length) {
    const campeurIds = supprimables.map((c) => c.id);
    const parentIds = supprimables.flatMap((c) => c.parents.map((p) => p.id));
    // Signalement.parentId passe à NULL tout seul (ON DELETE SET NULL).
    const res = await prisma.$transaction([
      prisma.notification.deleteMany({ where: { parentId: { in: parentIds } } }),
      prisma.magicLink.deleteMany({ where: { parentId: { in: parentIds } } }),
      prisma.pushSubscription.deleteMany({ where: { parentId: { in: parentIds } } }),
      prisma.parent.deleteMany({ where: { id: { in: parentIds } } }),
      prisma.campeur.deleteMany({ where: { id: { in: campeurIds } } }),
    ]);
    bilan.parents = res[3].count;
    bilan.campeurs = res[4].count;
  }
  return bilan;
}

async function purgerFinDeSaison() {
  const jours = joursPurgeSaison();
  if (!jours) {
    console.log('[purge saison] Désactivée (PURGE_SAISON_JOURS non défini).');
    return;
  }
  const cutoff = new Date(Date.now() - jours * DAY_MS);
  const semaines = await prisma.semaine.findMany({
    where: { dateFin: { lt: cutoff } },
    select: { id: true, nom: true, dateFin: true },
    orderBy: { dateFin: 'asc' },
  });
  if (!semaines.length) return;

  // Courriels des parents ayant encore un enfant dans une semaine NON expirée : intouchables.
  const actifs = await prisma.parent.findMany({
    where: { campeur: { semaine: { dateFin: { gte: cutoff } } } },
    select: { email: true },
  });
  const courrielsActifs = new Set(actifs.map((p) => normaliserCourriel(p.email)));

  const profileDir = path.join(process.env.PHOTOS_PATH || '/data/photos', 'profiles');
  let fichiersProfils = [];
  try { fichiersProfils = fs.readdirSync(profileDir); } catch { /* dossier absent : rien à balayer */ }

  for (const semaine of semaines) {
    try {
      const b = await purgerSemaine(semaine, { courrielsActifs, profileDir, fichiersProfils });
      const aSupprime = b.gabaritsSupprimes + b.gabaritsEnFile + b.fichiersReference + b.faceProfiles + b.campeurs + b.parents > 0;
      if (!aSupprime && !b.campeursReportes) continue; // semaine déjà entièrement purgée
      console.log(
        `[purge saison] Semaine ${semaine.id} « ${semaine.nom} » (terminée depuis plus de ${jours} j) : ` +
        `${b.gabaritsSupprimes} gabarit(s) supprimé(s), ${b.gabaritsEnFile} en file de rejeu, ` +
        `${b.fichiersReference} fichier(s) de référence, ${b.faceProfiles} profil(s) facial(aux), ` +
        `${b.campeurs} campeur(s), ${b.parents} parent(s) supprimé(s) ; ` +
        `${b.campeursReportes} campeur(s) reporté(s) (photos restantes, parent encore actif ou cas ambigu), ` +
        `${b.casAmbigus} photo(s) de référence à traiter à la main.`
      );
      if (aSupprime) {
        await prisma.auditLog.create({
          data: { acteurType: 'SYSTEME', action: 'purge_saison', cibleType: 'Semaine', cibleId: semaine.id, detail: { jours, ...b } },
        }).catch((err) => console.error(`[purge saison] trace d'audit non écrite : ${err.message}`));
      }
    } catch (err) {
      console.error(`[purge saison] Semaine ${semaine.id} : erreur, purge interrompue pour cette semaine (${err.message})`);
    }
  }
}

// Chaque étape est isolée : une étape en échec n'empêche pas les suivantes.
async function executerRetention() {
  const etapes = [
    purgerLiensExpires,
    purgerVieillesNotifications,
    rejouerSuppressions, // gabarits CompreFace dont la suppression avait échoué
    purgerPhotos,
    purgerFinDeSaison,
  ];
  for (const etape of etapes) {
    try {
      await etape();
    } catch (err) {
      console.error(`[rétention] Erreur (${etape.name}):`, err.message);
    }
  }
}

function startRetention() {
  setTimeout(executerRetention, 30_000);   // une fois peu après le démarrage
  setInterval(executerRetention, DAY_MS);  // puis chaque 24 h
}

module.exports = { startRetention, executerRetention, purgerPhotos, purgerFinDeSaison };
