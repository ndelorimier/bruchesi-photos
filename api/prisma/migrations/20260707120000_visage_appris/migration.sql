-- Boucle d'apprentissage : marque un visage confirmé déjà envoyé à CompreFace comme
-- exemple d'entraînement, pour ne pas le ré-ajouter à chaque ré-approbation.
ALTER TABLE "Visage" ADD COLUMN IF NOT EXISTS "appris" BOOLEAN NOT NULL DEFAULT false;
