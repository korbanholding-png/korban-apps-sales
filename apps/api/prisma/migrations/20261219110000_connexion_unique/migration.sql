-- Connexion unique depuis une plateforme partenaire (planificationfinanciereci.com).
ALTER TABLE "Company" ADD COLUMN "externalRef" TEXT;
CREATE UNIQUE INDEX "Company_externalRef_key" ON "Company"("externalRef");
ALTER TABLE "User" ADD COLUMN "externalRef" TEXT;
CREATE UNIQUE INDEX "User_externalRef_key" ON "User"("externalRef");

CREATE TABLE "SsoNonce" (
  "jti" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SsoNonce_pkey" PRIMARY KEY ("jti")
);
CREATE INDEX "SsoNonce_expiresAt_idx" ON "SsoNonce"("expiresAt");
