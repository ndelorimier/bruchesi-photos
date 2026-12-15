-- CreateTable
CREATE TABLE "Visage" (
    "id" SERIAL NOT NULL,
    "photoId" INTEGER NOT NULL,
    "xMin" DOUBLE PRECISION NOT NULL,
    "yMin" DOUBLE PRECISION NOT NULL,
    "xMax" DOUBLE PRECISION NOT NULL,
    "yMax" DOUBLE PRECISION NOT NULL,
    "campeurId" INTEGER,
    "similarity" DOUBLE PRECISION,
    "confirme" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Visage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Visage_photoId_idx" ON "Visage"("photoId");

-- AddForeignKey
ALTER TABLE "Visage" ADD CONSTRAINT "Visage_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Photo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visage" ADD CONSTRAINT "Visage_campeurId_fkey" FOREIGN KEY ("campeurId") REFERENCES "Campeur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

