// Prévisions de réapprovisionnement : quoi commander, combien, chez qui.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
const { createApp } = await import("../dist/main.js");

let app;
let base;
const suffix = `${Date.now()}r`;

async function call(method, path, body, auth) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth.token}`, "x-company-id": auth.companyId } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const ok = (r, status = 201) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

describe("Réapprovisionnement", () => {
  let owner, site, caisse, supplier, chips, jouet, eau;
  const sell = (productId, quantity, amount) => call("POST", "/sales", {
    siteId: site, docType: "TICKET", lines: [{ productId, quantity }], payments: [{ treasuryAccountId: caisse, method: "CASH", amount }],
  }, owner);

  before(async () => {
    app = await createApp();
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace("[::1]", "localhost");
    const r = ok(await call("POST", "/auth/register", {
      fullName: "Fatou Diallo", email: `fatou${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Boutique Fatou", sector: "FOOD_RETAIL", fiscalRegime: "SIMPLIFIED",
    }));
    owner = { token: r.token, companyId: r.company.id };
    site = (await call("GET", "/sites", null, owner)).body[0].id;
    caisse = (await call("GET", "/treasury-accounts", null, owner)).body.find((a) => a.kind === "CASH").id;
  });
  after(() => app.close());

  it("enregistre le délai de livraison du fournisseur", async () => {
    supplier = ok(await call("POST", "/suppliers", { name: "Grossiste Treichville", leadTimeDays: 5 }, owner));
    assert.equal(supplier.leadTimeDays, 5);
    const upd = ok(await call("PATCH", `/suppliers/${supplier.id}`, { leadTimeDays: 4 }, owner), 200);
    assert.equal(upd.leadTimeDays, 4);
  });

  it("propose de commander au carton les articles qui vont manquer", async () => {
    chips = ok(await call("POST", "/products", { sku: "CH", name: "Chips", baseUnit: "paquet", salePrice: 500, purchasePrice: 300, units: [{ unit: "carton", factor: 24, purchasePrice: 7000 }] }, owner)).id;
    jouet = ok(await call("POST", "/products", { sku: "JX", name: "Voiture téléguidée", salePrice: 15000, purchasePrice: 9000 }, owner)).id;
    eau = ok(await call("POST", "/products", { sku: "EAU", name: "Eau 1,5 L", salePrice: 400, purchasePrice: 250 }, owner)).id;
    const po = ok(await call("POST", "/purchases", {
      siteId: site, supplierId: supplier.id,
      lines: [{ productId: chips, quantity: 5, unit: "carton" }, { productId: jouet, quantity: 3, unitCost: 9000 }, { productId: eau, quantity: 50, unitCost: 250 }],
    }, owner));
    ok(await call("POST", `/purchases/${po.id}/receive`, { lines: po.lines.map((l) => ({ lineId: l.id, quantity: Number(l.quantityOrdered) })) }, owner));
    ok(await sell(chips, 110, 55000));
    ok(await sell(eau, 50, 20000));

    const r = ok(await call("GET", `/stock/reorder?siteId=${site}`, null, owner), 200);
    const c = r.rows.find((x) => x.productId === chips);
    const e = r.rows.find((x) => x.productId === eau);
    const j = r.rows.find((x) => x.productId === jouet);
    assert.equal(e.status, "STOCKOUT");
    assert.equal(r.rows[0].productId, eau); // les ruptures d'abord
    assert.equal(c.status, "ORDER");
    assert.equal(c.supplierName, "Grossiste Treichville");
    assert.equal(c.leadTimeDays, 4);
    assert.equal(c.pack.unit, "carton");
    assert.equal(c.pack.cost, 7000);
    assert.ok(c.suggestedPacks > 0);
    assert.equal(c.suggested, c.suggestedPacks * 24);
    assert.equal(c.estimatedCost, c.suggestedPacks * 7000);
    assert.equal(c.onHand, 10);
    assert.equal(j.status, "DORMANT");
    assert.equal(j.suggestedPacks, 0);
    assert.equal(r.totals.stockouts, 1);
  });

  it("ne propose plus rien une fois la commande passée", async () => {
    const before = ok(await call("GET", `/stock/reorder?siteId=${site}`, null, owner), 200).rows.find((x) => x.productId === chips);
    ok(await call("POST", "/purchases", { siteId: site, supplierId: supplier.id, lines: [{ productId: chips, quantity: before.suggestedPacks, unit: "carton" }] }, owner));
    const after = ok(await call("GET", `/stock/reorder?siteId=${site}`, null, owner), 200).rows.find((x) => x.productId === chips);
    assert.equal(after.onOrder, before.suggestedPacks * 24);
    assert.equal(after.suggestedPacks, 0);
  });

  it("déclenche une commande sous le seuil d'alerte même sans historique", async () => {
    const savon = ok(await call("POST", "/products", { sku: "SAV", name: "Savon", salePrice: 300, purchasePrice: 200, reorderThreshold: 10 }, owner)).id;
    ok(await call("POST", "/stock/movements", { type: "RECEIPT", siteId: site, productId: savon, quantity: 5, unitCost: 200 }, owner));
    const s = ok(await call("GET", `/stock/reorder?siteId=${site}`, null, owner), 200).rows.find((x) => x.productId === savon);
    assert.equal(s.status, "ORDER");
    assert.ok(s.suggestedPacks >= 1);
  });

  it("valide les paramètres", async () => {
    const bad = await call("GET", "/stock/reorder?window=2", null, owner);
    assert.equal(bad.status, 400);
  });
});
