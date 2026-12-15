-- Refonte, vague 1 (lot 1.0) : migration PUREMENT ADDITIVE.
-- Nouvelles tables, nouvelles colonnes nullables ou avec valeur par défaut.
-- Aucune colonne ni table existante n'est supprimée ou renommée : le code actuel
-- de l'API continue de fonctionner tel quel. Les anciens champs "token" restent
-- en place ; les champs "tokenHash" sont ajoutés à côté.
-- Seule opération touchant des données : la suppression des doublons de
-- "Notification" (voir plus bas), préalable à l'index unique.

-- CreateEnum
CREATE TYPE "ActeurType" AS ENUM ('EMPLOYE', 'PARENT', 'SYSTEME');

-- CreateEnum
CREATE TYPE "TypeConsentement" AS ENUM ('PHOTO_REFERENCE', 'BIOMETRIE');

-- CreateEnum
CREATE TYPE "OrigineConsentement" AS ENUM ('PARENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "MotifSignalement" AS ENUM ('PAS_MON_ENFANT', 'DEMANDE_RETRAIT', 'AUTRE');

-- CreateEnum
CREATE TYPE "StatutSignalement" AS ENUM ('OUVERT', 'TRAITE', 'REJETE');

-- AlterTable : version de jeton, incrémentée pour invalider les sessions en cours
ALTER TABLE "Employe" ADD COLUMN     "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable : jeton de réinitialisation haché (l'ancien "token" reste en place)
ALTER TABLE "PasswordReset" ADD COLUMN     "tokenHash" TEXT;

-- AlterTable : compteur d'échecs et dernière erreur de l'analyse IA
ALTER TABLE "Photo" ADD COLUMN     "iaErreur" TEXT,
ADD COLUMN     "iaTentatives" INTEGER NOT NULL DEFAULT 0;

-- AlterTable : jeton de lien magique haché (l'ancien "token" reste en place ;
-- "usedAt" existe déjà et sert à l'usage unique)
ALTER TABLE "MagicLink" ADD COLUMN     "tokenHash" TEXT;

-- CreateTable : journal d'audit (acteurId / cibleId sans clé étrangère, volontairement)
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acteurType" "ActeurType" NOT NULL,
    "acteurId" INTEGER,
    "action" TEXT NOT NULL,
    "cibleType" TEXT NOT NULL,
    "cibleId" INTEGER,
    "detail" JSONB,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable : preuve de consentement (parentId / campeurId sans clé étrangère,
-- volontairement : la preuve survit à la suppression du parent et du campeur)
CREATE TABLE "ConsentementHistorique" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "parentId" INTEGER NOT NULL,
    "campeurId" INTEGER NOT NULL,
    "parentEmail" TEXT NOT NULL,
    "type" "TypeConsentement" NOT NULL,
    "valeur" BOOLEAN NOT NULL,
    "origine" "OrigineConsentement" NOT NULL,

    CONSTRAINT "ConsentementHistorique_pkey" PRIMARY KEY ("id")
);

-- CreateTable : file des suppressions de gabarits CompreFace à rejouer
CREATE TABLE "SuppressionGabarit" (
    "id" SERIAL NOT NULL,
    "compreFaceSubjectId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tentatives" INTEGER NOT NULL DEFAULT 0,
    "derniereErreur" TEXT,
    "traiteAt" TIMESTAMP(3),

    CONSTRAINT "SuppressionGabarit_pkey" PRIMARY KEY ("id")
);

-- CreateTable : signalement d'une photo par un parent
CREATE TABLE "Signalement" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "photoId" INTEGER NOT NULL,
    "parentId" INTEGER,
    "motif" "MotifSignalement" NOT NULL,
    "commentaire" TEXT,
    "statut" "StatutSignalement" NOT NULL DEFAULT 'OUVERT',
    "traiteParId" INTEGER,
    "traiteAt" TIMESTAMP(3),

    CONSTRAINT "Signalement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_cibleType_cibleId_idx" ON "AuditLog"("cibleType", "cibleId");

-- CreateIndex
CREATE INDEX "ConsentementHistorique_parentId_idx" ON "ConsentementHistorique"("parentId");

-- CreateIndex
CREATE INDEX "ConsentementHistorique_campeurId_idx" ON "ConsentementHistorique"("campeurId");

-- CreateIndex
CREATE INDEX "SuppressionGabarit_traiteAt_idx" ON "SuppressionGabarit"("traiteAt");

-- CreateIndex
CREATE INDEX "Signalement_statut_idx" ON "Signalement"("statut");

-- CreateIndex
CREATE INDEX "Signalement_photoId_idx" ON "Signalement"("photoId");

-- CreateIndex
CREATE INDEX "Signalement_parentId_idx" ON "Signalement"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordReset_tokenHash_key" ON "PasswordReset"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "MagicLink_tokenHash_key" ON "MagicLink"("tokenHash");

-- ÉCRIT À LA MAIN (absent du diff Prisma) : dédoublonnage de "Notification".
-- La production peut contenir plusieurs lignes pour un même couple
-- (parentId, photoId) ; l'index unique ci-dessous échouerait. On garde, pour
-- chaque couple, la ligne la plus ancienne ("sentAt" le plus petit, puis "id"
-- le plus petit en cas d'égalité) et on supprime les autres.
-- Aucune autre table ne référence "Notification" : rien d'autre n'est touché.
DELETE FROM "Notification" AS n
USING "Notification" AS plus_ancienne
WHERE n."parentId" = plus_ancienne."parentId"
  AND n."photoId" = plus_ancienne."photoId"
  AND (
    plus_ancienne."sentAt" < n."sentAt"
    OR (plus_ancienne."sentAt" = n."sentAt" AND plus_ancienne."id" < n."id")
  );

-- CreateIndex
CREATE UNIQUE INDEX "Notification_parentId_photoId_key" ON "Notification"("parentId", "photoId");

-- AddForeignKey
ALTER TABLE "Signalement" ADD CONSTRAINT "Signalement_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Signalement" ADD CONSTRAINT "Signalement_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Parent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
