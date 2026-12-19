// Tests de bout en bout sur une vraie base PostgreSQL (DATABASE_URL), API compilée dans dist/.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
const { createApp } = await import("../dist/main.js");

let app;
let base;
const suffix = Date.now();

async function call(method, path, body, auth) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: `Bearer ${auth.token}`, "x-company-id": auth.companyId } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

describe("API Korban", () => {
  let owner;
  let siteA;
  let siteB;
  let chips;
  let doliprane;

  before(async () => {
    app = await createApp();
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace("[::1]", "localhost");
  });
  after(() => app.close());

  it("inscrit un commerçant avec son entreprise et son paramétrage", async () => {
    const r = await call("POST", "/auth/register", {
      fullName: "Awa Koné", email: `awa${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Supérette Awa", sector: "FOOD_RETAIL", fiscalRegime: "SIMPLIFIED",
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    owner = { token: r.body.token, companyId: r.body.company.id };
    const sites = await call("GET", "/sites", null, owner);
    assert.equal(sites.body.length, 1);
    siteA = sites.body[0].id;
  });

  it("refuse un doublon d'e-mail et un mauvais mot de passe", async () => {
    const dup = await call("POST", "/auth/register", {
      fullName: "Awa bis", email: `awa${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Doublon", sector: "FOOD_RETAIL", fiscalRegime: "MICRO",
    });
    assert.equal(dup.status, 409);
    const bad = await call("POST", "/auth/login", { email: `awa${suffix}@exemple.ci`, password: "faux" });
    assert.equal(bad.status, 401);
    const ok = await call("POST", "/auth/login", { email: `awa${suffix}@exemple.ci`, password: "motdepasse" });
    assert.equal(ok.body.companies[0].role, "OWNER");
  });

  it("exige une connexion et l'appartenance à l'entreprise", async () => {
    assert.equal((await call("GET", "/sites")).status, 401);
    const other = await call("POST", "/auth/register", {
      fullName: "Intrus", email: `intrus${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Autre", sector: "GENERAL_RETAIL", fiscalRegime: "MICRO",
    });
    const r = await call("GET", "/sites", null, { token: other.body.token, companyId: owner.companyId });
    assert.equal(r.status, 403);
  });

  it("crée un deuxième site et des produits, retrouve un carton par son code-barres", async () => {
    siteB = (await call("POST", "/sites", { name: "Dépôt Yopougon", type: "WAREHOUSE" }, owner)).body.id;
    const r = await call("POST", "/products", {
      sku: "CHIPS-150", barcode: "6181234567890", name: "Chips piment 150 g", salePrice: 500,
      purchasePrice: 300, reorderThreshold: 10,
      units: [{ unit: "carton", factor: 24, barcode: "16181234567897" }],
    }, owner);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    chips = r.body.id;
    const byCarton = await call("GET", "/products/barcode/16181234567897", null, owner);
    assert.equal(byCarton.body.product.id, chips);
    assert.equal(byCarton.body.factor, 24);
    doliprane = (await call("POST", "/products", {
      sku: "PARA-500", name: "Paracétamol 500 mg", salePrice: 1500, vatRateBp: 0, trackLots: true,
    }, owner)).body.id;
  });

  it("valorise les entrées au CMUP et les sorties au coût moyen", async () => {
    const r1 = await call("POST", "/stock/movements", { type: "RECEIPT", siteId: siteA, productId: chips, quantity: 100, unitCost: 300 }, owner);
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    await call("POST", "/stock/movements", { type: "RECEIPT", siteId: siteA, productId: chips, quantity: 50, unitCost: 360 }, owner);
    const loss = await call("POST", "/stock/movements", { type: "LOSS", siteId: siteA, productId: chips, quantity: 30, reason: "Paquets déchirés" }, owner);
    assert.equal(loss.body.totalCost, -9600);
    assert.equal(loss.body.unitCost, 320);
    const levels = (await call("GET", `/stock/levels?siteId=${siteA}`, null, owner)).body;
    const l = levels.find((x) => x.productId === chips);
    assert.equal(Number(l.quantity), 120);
    assert.equal(l.value, 38400);
  });

  it("refuse une sortie supérieure au stock et un motif manquant", async () => {
    const r = await call("POST", "/stock/movements", { type: "LOSS", siteId: siteA, productId: chips, quantity: 1000, reason: "Test" }, owner);
    assert.equal(r.status, 400);
    assert.match(r.body.message, /insuffisant/);
    const noReason = await call("POST", "/stock/movements", { type: "LOSS", siteId: siteA, productId: chips, quantity: 1 }, owner);
    assert.equal(noReason.status, 400);
  });

  it("transfère au coût moyen du site d'origine", async () => {
    const r = await call("POST", "/stock/transfers", { fromSiteId: siteA, toSiteId: siteB, productId: chips, quantity: 20 }, owner);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.in.totalCost, 6400);
    assert.equal(r.body.out.transferId, r.body.in.transferId);
  });

  it("impose le lot et signale les péremptions et stocks bas", async () => {
    const noLot = await call("POST", "/stock/movements", { type: "RECEIPT", siteId: siteA, productId: doliprane, quantity: 36, unitCost: 900 }, owner);
    assert.equal(noLot.status, 400);
    const soon = new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10);
    await call("POST", "/stock/movements", { type: "RECEIPT", siteId: siteA, productId: doliprane, quantity: 36, unitCost: 900, lotNumber: "L2311", expiryDate: soon }, owner);
    await call("POST", "/stock/movements", { type: "LOSS", siteId: siteB, productId: chips, quantity: 15, reason: "Casse" }, owner);
    const alerts = (await call("GET", "/stock/alerts?days=30", null, owner)).body;
    assert.ok(alerts.some((a) => a.kind === "EXPIRING" && a.lotNumber === "L2311"), JSON.stringify(alerts));
    assert.ok(alerts.some((a) => a.kind === "LOW_STOCK" && a.siteName === "Dépôt Yopougon"), JSON.stringify(alerts));
  });

  it("encaisse correctement des sorties simultanées sur le même article", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        call("POST", "/stock/movements", { type: "LOSS", siteId: siteA, productId: chips, quantity: 1, reason: "Test concurrence" }, owner),
      ),
    );
    assert.ok(results.every((r) => r.status === 201), JSON.stringify(results.map((r) => r.body)));
    const l = (await call("GET", `/stock/levels?siteId=${siteA}`, null, owner)).body.find((x) => x.productId === chips);
    assert.equal(Number(l.quantity), 90);
  });
});
