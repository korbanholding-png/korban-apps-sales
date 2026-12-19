-- Délai de livraison fournisseur pour les prévisions de réapprovisionnement.
ALTER TABLE "Supplier" ADD COLUMN "leadTimeDays" INTEGER NOT NULL DEFAULT 7;
