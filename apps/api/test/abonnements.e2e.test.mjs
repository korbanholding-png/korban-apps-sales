// Abonnements : essai, offres, limites, lecture seule après échéance, paiement éditeur.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
process.env.PLATFORM_ADMIN_KEY = "cle-editeur-cle-editeur-cle-editeur-0001";
const { createApp } = await import("../dist/main.js");

let app;
let base;
const suffix = `${Date.now()}s`;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });

async function call(method, path, body, auth, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: `Bearer ${auth.token}`, "x-company-id": auth.companyId } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const ok = (r, status = 201) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const platform = { "x-platform-key": process.env.PLATFORM_ADMIN_KEY };

describe("Abonnements", () => {
  let owner;

  before(async () => {
    await db.connect();
    app = await createApp();
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace("[::1]", "localhost");
    const r = ok(await call("POST", "/auth/register", {
      fullName: "Awa Koné", email: `awa${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Jouets Awa", sector: "GENERAL_RETAIL", fiscalRegime: "MICRO",
    }));
    owner = { token: r.token, companyId: r.company.id };
  });
  after(async () => { await app?.close(); await db.end(); });

  it("démarre un essai Pro de 14 jours", async () => {
    const s = ok(await call("GET", "/subscription", null, owner), 200);
    assert.equal(s.plan, "PRO");
    assert.equal(s.status, "TRIALING");
    assert.equal(s.trialDaysLeft, 14);
    assert.equal(s.canWrite, true);
    assert.deepEqual(s.usage, { users: 1, sites: 1, products: 0 });
    assert.equal(s.plans.length, 3);
  });

  it("ajoute un membre d'équipe et refuse un doublon", async () => {
    const m = ok(await call("POST", "/team/members", {
      fullName: "Yao Caissier", email: `yao${suffix}@exemple.ci`, password: "provisoire1", role: "CASHIER",
    }, owner));
    assert.equal(m.role, "CASHIER");
    const dup = await call("POST", "/team/members", { fullName: "Yao", email: `yao${suffix}@exemple.ci`, role: "CASHIER" }, owner);
    assert.equal(dup.status, 409);
    const login = ok(await call("POST", "/auth/login", { email: `yao${suffix}@exemple.ci`, password: "provisoire1" }), 201);
    assert.equal(login.companies[0].role, "CASHIER");
    // Un caissier ne gère pas l'équipe.
    const cashier = { token: login.token, companyId: owner.companyId };
    assert.equal((await call("GET", "/team/members", null, cashier)).status, 403);
  });

  it("applique les limites et les fonctions de l'offre Essentiel", async () => {
    ok(await call("POST", "/subscription/plan", { plan: "ESSENTIEL" }, owner));
    const site = await call("POST", "/sites", { name: "Dépôt Yopougon", type: "WAREHOUSE" }, owner);
    assert.equal(site.status, 402);
    assert.equal(site.body.code, "PLAN_LIMIT");
    const third = await call("POST", "/team/members", {
      fullName: "Troisième", email: `t3${suffix}@exemple.ci`, password: "provisoire1", role: "STOREKEEPER",
    }, owner);
    assert.equal(third.status, 402);
    const reorder = await call("GET", "/stock/reorder", null, owner);
    assert.equal(reorder.status, 403);
    assert.equal(reorder.body.code, "PLAN_FEATURE");
    // La balance reste disponible ; les états financiers non.
    const now = new Date().toISOString().slice(0, 10);
    assert.equal((await call("GET", `/accounting/trial-balance?from=${now.slice(0, 4)}-01-01&to=${now}`, null, owner)).status, 200);
    assert.equal((await call("GET", `/accounting/balance-sheet?at=${now}`, null, owner)).status, 403);
  });

  it("refuse une offre trop petite pour l'usage actuel", async () => {
    ok(await call("POST", "/subscription/plan", { plan: "PRO" }, owner));
    ok(await call("POST", "/sites", { name: "Dépôt Yopougon", type: "WAREHOUSE" }, owner));
    const r = await call("POST", "/subscription/plan", { plan: "ESSENTIEL" }, owner);
    assert.equal(r.status, 400);
    assert.deepEqual(r.body.over, ["sites"]);
  });

  it("passe en lecture seule à la fin de l'essai, puis repart après paiement", async () => {
    await db.query(`UPDATE "Company" SET "trialEndsAt" = now() - interval '1 day' WHERE id = $1`, [owner.companyId]);
    const s = ok(await call("GET", "/subscription", null, owner), 200);
    assert.equal(s.canWrite, false);
    assert.equal(s.trialDaysLeft, 0);
    const write = await call("POST", "/products", { sku: "BAL-1", name: "Ballon", baseUnit: "pièce", purchasePrice: 1000, salePrice: 1500 }, owner);
    assert.equal(write.status, 402);
    assert.equal(write.body.code, "SUBSCRIPTION_EXPIRED");
    assert.equal((await call("GET", "/products", null, owner)).status, 200);

    // Espace éditeur : clé requise.
    assert.equal((await call("GET", "/platform/companies", null, null, { "x-platform-key": "mauvaise" })).status, 403);
    const list = ok(await call("GET", "/platform/companies", null, null, platform), 200);
    assert.ok(list.some((c) => c.id === owner.companyId));
    const pay = ok(await call("POST", `/platform/companies/${owner.companyId}/payments`, {
      plan: "PRO", months: 12, method: "WAVE", reference: "WV-123",
    }, null, platform));
    assert.equal(pay.amount, 249_000);

    const after = ok(await call("GET", "/subscription", null, owner), 200);
    assert.equal(after.status, "ACTIVE");
    assert.equal(after.canWrite, true);
    assert.ok(after.periodDaysLeft >= 364);
    assert.equal(after.payments.length, 1);
    ok(await call("POST", "/products", { sku: "BAL-1", name: "Ballon", baseUnit: "pièce", purchasePrice: 1000, salePrice: 1500 }, owner));
  });
});
