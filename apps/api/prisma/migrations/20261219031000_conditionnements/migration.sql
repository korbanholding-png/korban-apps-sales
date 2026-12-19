-- Conditionnements : prix propres au conditionnement, unité et contenance sur les lignes d'achat et de vente.
ALTER TABLE "PurchaseLine" ADD COLUMN "factor" DECIMAL(18,3) NOT NULL DEFAULT 1,
ADD COLUMN "unit" TEXT NOT NULL DEFAULT 'pièce';

ALTER TABLE "SaleLine" ADD COLUMN "factor" DECIMAL(18,3) NOT NULL DEFAULT 1;

ALTER TABLE "UnitConversion" ADD COLUMN "purchasePrice" BIGINT,
ADD COLUMN "salePrice" BIGINT;
