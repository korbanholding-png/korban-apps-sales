-- Abonnements SaaS : offre, statut, essai et paiements.
CREATE TYPE "PlanCode" AS ENUM ('ESSENTIEL', 'PRO', 'ENTREPRISE');
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED');

ALTER TABLE "Company"
  ADD COLUMN "plan" "PlanCode" NOT NULL DEFAULT 'PRO',
  ADD COLUMN "subscriptionStatus" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
  ADD COLUMN "trialEndsAt" TIMESTAMP(3),
  ADD COLUMN "currentPeriodEnd" TIMESTAMP(3);

-- Les entreprises déjà inscrites reçoivent 14 jours d'essai à partir d'aujourd'hui.
UPDATE "Company" SET "trialEndsAt" = CURRENT_TIMESTAMP + INTERVAL '14 days';

CREATE TABLE "SubscriptionPayment" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "plan" "PlanCode" NOT NULL,
  "months" INTEGER NOT NULL,
  "amount" BIGINT NOT NULL,
  "method" TEXT NOT NULL,
  "reference" TEXT,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SubscriptionPayment_companyId_idx" ON "SubscriptionPayment"("companyId");
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
