// Clôtures mensuelles et annuelle, états financiers SYSCOHADA, sur un exercice 2025 terminé.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
const { createApp } = await import("../dist/main.js");

let app;
let base;
const suffix = `${Date.now()}k`;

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

describe("Clôtures et états financiers", () => {
  let owner, site, caisse, chips, fy2025;
  const ref = (lines, r) => lines.find((l) => l.ref === r).amount;

  before(async () => {
    app = await createApp();
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace("[::1]", "localhost");
    const r = ok(await call("POST", "/auth/register", {
      fullName: "Koffi Brou", email: `koffi${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Boutique Koffi", sector: "FOOD_RETAIL", fiscalRegime: "SIMPLIFIED",
    }));
    owner = { token: r.token, companyId: r.company.id };
    site = (await call("GET", "/sites", null, owner)).body[0].id;
    caisse = (await call("GET", "/treasury-accounts", null, owner)).body.find((a) => a.kind === "CASH").id;
    // Exercice 2025 déjà terminé (une entreprise qui reprend sa comptabilité de l'an passé).
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const { rows } = await db.query(
      `INSERT INTO "FiscalYear" (id, "companyId", "startsOn", "endsOn", status, "lockedMonths")
       VALUES (gen_random_uuid(), $1, '2025-01-01', '2025-12-31', 'OPEN', '{}') RETURNING id`,
      [owner.companyId],
    );
    fy2025 = rows[0].id;
    await db.end();
  });
  after(() => app.close());

  it("enregistre l'activité 2025 : achat, ventes, loyer", async () => {
    chips = ok(await call("POST", "/products", { sku: "CH", name: "Chips 150 g", salePrice: 500, purchasePrice: 300 }, owner)).id;
    const po = ok(await call("POST", "/purchases", { siteId: site, lines: [{ productId: chips, quantity: 100, unitCost: 300 }] }, owner));
    ok(await call("POST", `/purchases/${po.id}/receive`, { date: "2025-03-10", lines: [{ lineId: po.lines[0].id, quantity: 100 }] }, owner));
    ok(await call("POST", "/sales", {
      siteId: site, docType: "TICKET", date: "2025-03-15", lines: [{ productId: chips, quantity: 20 }],
      payments: [{ treasuryAccountId: caisse, method: "CASH", amount: 10000 }],
    }, owner));
    const loyer = (await call("GET", "/expense-categories", null, owner)).body.find((c) => c.name === "Loyer");
    ok(await call("POST", "/expenses", { categoryId: loyer.id, label: "Loyer d'avril", amountHt: 5000, treasuryAccountId: caisse, date: "2025-04-02" }, owner));
  });

  it("clôture les mois dans l'ordre et centralise la TVA en crédit", async () => {
    const early = await call("POST", "/accounting/months/2025-03/close", null, owner);
    assert.equal(early.status, 400);
    assert.match(early.body.message, /2025-01/);
    for (const m of ["2025-01", "2025-02", "2025-03"]) ok(await call("POST", `/accounting/months/${m}/close`, null, owner));
    const late = await call("POST", "/expenses", {
      categoryId: (await call("GET", "/expense-categories", null, owner)).body.find((c) => c.name === "Loyer").id,
      label: "Oubli", amountHt: 100, treasuryAccountId: caisse, date: "2025-03-20",
    }, owner);
    assert.equal(late.status, 400);
    assert.match(late.body.message, /clôturé/);
    // Mars : TVA collectée 1 525, déductible 5 400 → crédit de TVA 3 875 au 4449.
    const tb = ok(await call("GET", "/accounting/trial-balance?from=2025-01-01&to=2025-03-31", null, owner), 200);
    const acc = (c) => tb.accounts.find((a) => a.code === c);
    assert.equal(acc("4449").closing.debit, 3875);
    assert.equal(acc("4431").closing.debit + acc("4431").closing.credit, 0);
    assert.equal(acc("4452").closing.debit + acc("4452").closing.credit, 0);
    const periods = ok(await call("GET", "/accounting/periods", null, owner), 200);
    const y = periods.find((p) => p.id === fy2025);
    assert.deepEqual(y.months.filter((m) => m.locked).map((m) => m.month), ["2025-01", "2025-02", "2025-03"]);
    const current = await call("POST", `/accounting/months/${new Date().toISOString().slice(0, 7)}/close`, null, owner);
    assert.equal(current.status, 400);
  });

  it("impute le crédit de TVA sur la TVA due de mai", async () => {
    ok(await call("POST", "/sales", {
      siteId: site, docType: "TICKET", date: "2025-05-20", lines: [{ productId: chips, quantity: 60 }],
      payments: [{ treasuryAccountId: caisse, method: "CASH", amount: 30000 }],
    }, owner));
    for (const m of ["2025-04", "2025-05"]) ok(await call("POST", `/accounting/months/${m}/close`, null, owner));
    const tb = ok(await call("GET", "/accounting/trial-balance?from=2025-01-01&to=2025-05-31", null, owner), 200);
    const acc = (c) => tb.accounts.find((a) => a.code === c);
    assert.equal(acc("4449").closing.debit + acc("4449").closing.credit, 0);
    assert.equal(acc("4441").closing.credit, 4576 - 3875);
  });

  it("clôture l'exercice : inventaire, résultat, à-nouveaux 2026", async () => {
    // Janvier de l'exercice suivant est déjà clôturé : les à-nouveaux doivent pouvoir y entrer.
    const nextYear = ok(await call("GET", "/accounting/periods", null, owner), 200).find((p) => p.id !== fy2025);
    ok(await call("POST", `/accounting/months/${nextYear.months[0].month}/close`, null, owner));
    const res = ok(await call("POST", `/accounting/fiscal-years/${fy2025}/close`, { closingStockValue: 6000 }, owner));
    assert.equal(res.result, 33899 - 30000 + 6000 - 5000);
    assert.deepEqual(res.stock, { opening: 0, closing: 6000 });
    const again = await call("POST", `/accounting/fiscal-years/${fy2025}/close`, {}, owner);
    assert.equal(again.status, 400);
    const y = ok(await call("GET", "/accounting/periods", null, owner), 200).find((p) => p.id === fy2025);
    assert.equal(y.status, "LOCKED");
    const current = ok(await call("GET", "/accounting/periods", null, owner), 200).find((p) => p.id === res.nextFiscalYearId);
    const notOver = await call("POST", `/accounting/fiscal-years/${current.id}/close`, {}, owner);
    assert.equal(notOver.status, 400);
  });

  it("produit le compte de résultat SYSCOHADA 2025", async () => {
    const is = ok(await call("GET", "/accounting/income-statement?from=2025-01-01&to=2025-12-31", null, owner), 200);
    assert.equal(ref(is.lines, "TA"), 33899);
    assert.equal(ref(is.lines, "RA"), 30000);
    assert.equal(ref(is.lines, "RB"), -6000);
    assert.equal(ref(is.lines, "XA"), 9899);
    assert.equal(ref(is.lines, "RH"), 5000);
    assert.equal(ref(is.lines, "XI"), 4899);
    assert.equal(is.unmapped, 0);
  });

  it("produit un bilan équilibré en fin d'exercice et après les à-nouveaux", async () => {
    const end = ok(await call("GET", "/accounting/balance-sheet?at=2025-12-31", null, owner), 200);
    assert.equal(end.gap, 0);
    assert.equal(ref(end.assets, "BB"), 6000);
    assert.equal(ref(end.liabilities, "CJ"), 4899);
    assert.equal(ref(end.liabilities, "DJ"), 35400);
    assert.equal(ref(end.assets, "BS"), 10000 - 5000 + 30000);
    const now = ok(await call("GET", `/accounting/balance-sheet?at=${new Date().toISOString().slice(0, 10)}`, null, owner), 200);
    assert.equal(now.gap, 0);
    assert.equal(ref(now.assets, "BB"), 6000); // pas de double compte avec 2025
    assert.equal(ref(now.liabilities, "CJ"), 4899); // résultat 2025 en 131, en attente d'affectation
    const tb = ok(await call("GET", `/accounting/trial-balance?from=${new Date().getFullYear()}-01-01&to=${new Date().toISOString().slice(0, 10)}`, null, owner), 200);
    const s311 = tb.accounts.find((a) => a.code === "311");
    assert.equal(s311.closing.debit, 6000);
    assert.equal(tb.totals.closing.debit, tb.totals.closing.credit);
  });
});
