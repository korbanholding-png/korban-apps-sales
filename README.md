# Korban Apps Sales

Application mobile et SaaS de gestion de stock, de caisse, de facturation (FNE) et de comptabilité SYSCOHADA révisé, pour commerces, entrepôts, restaurants, pharmacies et cliniques en Côte d'Ivoire.

## Structure

| Dossier | Contenu |
| --- | --- |
| `packages/domain` | Règles métier pures, testées : calcul TVA et totaux, valorisation CMUP, écritures SYSCOHADA |
| `apps/api` | API NestJS et base PostgreSQL : connexion, entreprises, sites, produits, stock (CMUP, lots, transferts, alertes), ventes, factures, avoirs, achats, charges, écritures SYSCOHADA, balance, grand livre, tableau de bord |
| `apps/web` | Back-office Next.js, style « Pagne », en français, anglais et arabe : tableau de bord, caisse avec scan, factures imprimables, avoirs, produits, stock, charges |
| `apps/mobile` | Application Expo (React Native) : caisse avec scan par l'appareil photo, ventes hors-ligne renvoyées sans doublon, stock, réception et inventaire |

## Démarrer

```bash
pnpm install
pnpm test                      # tests des règles métier
cp apps/api/.env.example apps/api/.env
cd apps/api && pnpm db:migrate # crée les tables dans PostgreSQL
pnpm build && pnpm start       # API sur http://localhost:3000
cd ../web && pnpm dev          # back-office sur http://localhost:3001 (API_URL pour une autre adresse d'API)
cd ../mobile && pnpm start     # application mobile (Expo Go ou build de développement)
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
