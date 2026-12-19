# Korban Apps Sales

Application mobile et SaaS de gestion de stock, de caisse, de facturation (FNE) et de comptabilité SYSCOHADA révisé, pour commerces, entrepôts, restaurants, pharmacies et cliniques en Côte d'Ivoire.

## Structure

| Dossier | Contenu |
| --- | --- |
| `packages/domain` | Règles métier pures, testées : calcul TVA et totaux, valorisation CMUP, écritures SYSCOHADA |
| `apps/api` | API NestJS et base PostgreSQL : connexion, entreprises, sites, produits, stock (CMUP, lots, transferts, alertes) |
| `apps/web` | Back-office Next.js (à venir) |
| `apps/mobile` | Application React Native / Expo : caisse, scan, inventaire (à venir) |

## Démarrer

```bash
pnpm install
pnpm test                      # tests des règles métier
cp apps/api/.env.example apps/api/.env
cd apps/api && pnpm db:migrate # crée les tables dans PostgreSQL
```

## Principes

- Montants en francs CFA entiers ; TVA en points de base (1800 = 18 %).
- Chaque donnée appartient à une entreprise (`companyId`) : isolation multi-entreprises.
- Mouvements de stock et écritures comptables en ajout seul (déclencheurs PostgreSQL) ; une erreur se corrige par contrepassation.
- Chaque écriture est équilibrée, vérifié par la base à la validation de la transaction.

Cahier des charges : voir le document du projet.

## Tests

```bash
pnpm test                                   # règles métier
cd apps/api && pnpm test:e2e                # API sur une base PostgreSQL (DATABASE_URL, JWT_SECRET)
```
