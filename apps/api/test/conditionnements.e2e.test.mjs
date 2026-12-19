// Conditionnements : acheter au carton, vendre à la pièce ou au carton, vendre au kg.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
const { createApp } = await import("../dist/main.js");

let app;
let base;
const suffix = `${Date.now()}c`;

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

const ok = (r, status = 201) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
};

describe("Conditionnements", () => {
  let owner, site, caisse, gobelet, riz, cartonSale;
  const level = async (productId) =>
    (await call("GET", `/stock/levels?siteId=${site}`, null, owner)).body.find((x) => x.productId === productId);

  before(async () => {
    app = await createApp();
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace("[::1]", "localhost");
    const r = ok(await call("POST", "/auth/register", {
      fullName: "Mariam Traoré", email: `mariam${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Boutique Mariam", sector: "FOOD_RETAIL", fiscalRegime: "SIMPLIFIED",
    }));
    owner = { token: r.token, companyId: r.company.id };
    site = (await call("GET", "/sites", null, owner)).body[0].id;
    caisse = (await call("GET", "/treasury-accounts", null, owner)).body.find((a) => a.kind === "CASH").id;
  });
  after(() => app.close());

  it("crée un produit compté au gobelet avec un carton de 15", async () => {
    const p = ok(await call("POST", "/products", {
      sku: "GOB-CEL", name: "Gobelet Céleste", baseUnit: "gobelet", salePrice: 250, purchasePrice: 200,
      units: [{ unit: "carton", factor: 15, barcode: "6190000000151", purchasePrice: 2900, salePrice: 3500 }],
    }, owner));
    gobelet = p.id;
    assert.equal(p.units.length, 1);
    assert.equal(p.units[0].salePrice, 3500);
    const listed = (await call("GET", "/products", null, owner)).body.find((x) => x.id === gobelet);
    assert.equal(listed.units[0].unit, "carton");
    const dup = await call("POST", "/products", { sku: "X", name: "Doublon", baseUnit: "pièce", salePrice: 1, units: [{ unit: "Pièce", factor: 2 }] }, owner);
    assert.equal(dup.status, 400);
  });

  it("achète 2 cartons : 30 gobelets entrent en stock au coût exact des cartons", async () => {
    const po = ok(await call("POST", "/purchases", { siteId: site, lines: [{ productId: gobelet, quantity: 2, unit: "carton" }] }, owner));
    const line = po.lines[0];
    assert.equal(line.unit, "carton");
    assert.equal(Number(line.factor), 15);
    assert.equal(line.unitCost, 2900);
    assert.equal(po.totalHt, 5800);
    ok(await call("POST", `/purchases/${po.id}/receive`, { lines: [{ lineId: line.id, quantity: 2 }] }, owner));
    const l = await level(gobelet);
    assert.equal(Number(l.quantity), 30);
    assert.equal(Number(l.value), 5800); // et non 30 × 193 = 5 790
  });

  it("vend 10 gobelets à l'unité, puis un carton entier au prix du carton", async () => {
    const t1 = ok(await call("POST", "/sales", {
      siteId: site, docType: "TICKET", lines: [{ productId: gobelet, quantity: 10 }],
      payments: [{ treasuryAccountId: caisse, method: "CASH", amount: 2500 }],
    }, owner));
    assert.equal(t1.totalTtc, 2500);
    assert.equal(t1.lines[0].unit, "gobelet");
    assert.equal(Number((await level(gobelet)).quantity), 20);

    const customer = ok(await call("POST", "/customers", { name: "Maquis Le Palmier" }, owner)).id;
    cartonSale = ok(await call("POST", "/sales", {
      siteId: site, docType: "INVOICE", customerId: customer, lines: [{ productId: gobelet, quantity: 1, unit: "carton" }],
    }, owner));
    const ln = cartonSale.lines[0];
    assert.equal(cartonSale.totalTtc, 3500);
    assert.equal(ln.unit, "carton");
    assert.equal(Number(ln.factor), 15);
    assert.equal(ln.label, "Gobelet Céleste (carton de 15)");
    const l = await level(gobelet);
    assert.equal(Number(l.quantity), 5);
    // Coût de revient du carton : 15 gobelets au CMUP (5 800 / 30).
    assert.ok(Math.abs(Number(ln.costAmount) - 2900) <= 1, String(ln.costAmount));
  });

  it("refuse un conditionnement inconnu et ne vend pas plus que le stock", async () => {
    const r = await call("POST", "/sales", {
      siteId: site, docType: "TICKET", lines: [{ productId: gobelet, quantity: 1, unit: "palette" }],
      payments: [{ treasuryAccountId: caisse, method: "CASH", amount: 1 }],
    }, owner);
    assert.equal(r.status, 400);
    assert.match(r.body.message, /palette/);
    const tooMuch = await call("POST", "/sales", {
      siteId: site, docType: "TICKET", lines: [{ productId: gobelet, quantity: 1, unit: "carton" }],
      payments: [{ treasuryAccountId: caisse, method: "CASH", amount: 3500 }],
    }, owner);
    assert.equal(tooMuch.status, 400);
    assert.equal(Number((await level(gobelet)).quantity), 5);
  });

  it("l'avoir d'un carton remet 15 gobelets en stock", async () => {
    ok(await call("POST", `/sales/${cartonSale.id}/credit-note`, { reason: "Carton rendu" }, owner));
    assert.equal(Number((await level(gobelet)).quantity), 20);
  });

  it("vend du riz au kg, avec un sac de 25 kg", async () => {
    riz = ok(await call("POST", "/products", {
      sku: "RIZ", name: "Riz parfumé", baseUnit: "kg", salePrice: 600, purchasePrice: 450, vatRateBp: 0,
      units: [{ unit: "sac", factor: 25 }],
    }, owner)).id;
    const po = ok(await call("POST", "/purchases", { siteId: site, lines: [{ productId: riz, quantity: 1, unit: "sac", unitCost: 11000, vatRateBp: 0 }] }, owner));
    ok(await call("POST", `/purchases/${po.id}/receive`, { lines: [{ lineId: po.lines[0].id, quantity: 1 }] }, owner));
    ok(await call("POST", "/sales", {
      siteId: site, docType: "TICKET", lines: [{ productId: riz, quantity: 2.5 }],
      payments: [{ treasuryAccountId: caisse, method: "CASH", amount: 1500 }],
    }, owner));
    const l = await level(riz);
    assert.equal(Number(l.quantity), 22.5);
  });

  it("modifie les conditionnements, mais plus l'unité de stock une fois le produit mouvementé", async () => {
    const p = ok(await call("PUT", `/products/${gobelet}/units`, {
      units: [{ unit: "carton", factor: 15, salePrice: 3400 }, { unit: "paquet", factor: 5 }],
    }, owner), 200);
    assert.deepEqual(p.units.map((u) => u.unit), ["paquet", "carton"]);
    const refused = await call("PUT", `/products/${gobelet}/units`, { baseUnit: "pièce", units: [] }, owner);
    assert.equal(refused.status, 400);
  });
});
