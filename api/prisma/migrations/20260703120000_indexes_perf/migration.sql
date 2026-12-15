-- Index de performance (revue sécurité/stabilité, Lot 4).
-- IF NOT EXISTS : idempotent, sans danger si un index a déjà été créé à la main.

-- Photo : file d'approbation (statut), galeries par semaine, worker IA (iaTraitee)
CREATE INDEX IF NOT EXISTS "Photo_statut_idx" ON "Photo"("statut");
CREATE INDEX IF NOT EXISTS "Photo_semaineId_idx" ON "Photo"("semaineId");
CREATE INDEX IF NOT EXISTS "Photo_iaTraitee_idx" ON "Photo"("iaTraitee");

-- PhotoTag : galerie parent (photos taguées avec ses enfants)
CREATE INDEX IF NOT EXISTS "PhotoTag_campeurId_idx" ON "PhotoTag"("campeurId");

-- Visage : réassignation/suppression par campeur
CREATE INDEX IF NOT EXISTS "Visage_campeurId_idx" ON "Visage"("campeurId");

-- Campeur : listes par semaine (Selfie Station, reconnaissance restreinte à la semaine)
CREATE INDEX IF NOT EXISTS "Campeur_semaineId_idx" ON "Campeur"("semaineId");

-- Parent : jointures par enfant (visibilité, suppression campeur)
CREATE INDEX IF NOT EXISTS "Parent_campeurId_idx" ON "Parent"("campeurId");

-- MagicLink / PushSubscription / PasswordReset / FaceProfile : jointures FK
CREATE INDEX IF NOT EXISTS "MagicLink_parentId_idx" ON "MagicLink"("parentId");
CREATE INDEX IF NOT EXISTS "PushSubscription_parentId_idx" ON "PushSubscription"("parentId");
CREATE INDEX IF NOT EXISTS "PasswordReset_employeId_idx" ON "PasswordReset"("employeId");
CREATE INDEX IF NOT EXISTS "FaceProfile_campeurId_idx" ON "FaceProfile"("campeurId");

-- Notification : page Alertes (par parent, tri chronologique) + purge par photo
CREATE INDEX IF NOT EXISTS "Notification_parentId_sentAt_idx" ON "Notification"("parentId", "sentAt");
CREATE INDEX IF NOT EXISTS "Notification_photoId_idx" ON "Notification"("photoId");
