// Ventes, factures, avoirs, achats, charges et comptabilité : parcours complet d'une supérette.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
const { createApp } = await import("../dist/main.js");

let app;
let base;
const suffix = `${Date.now()}v`;
const year = new Date().toISOString().slice(0, 4);
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const today = inDays(0);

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

describe("Ventes, achats, charges et comptabilité", () => {
  let owner, site, caisse, orange, chips, para, supplier, customer, invoice;

  before(async () => {
    app = await createApp();
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace("[::1]", "localhost");
    const r = ok(await call("POST", "/auth/register", {
      fullName: "Yao Kouassi", email: `yao${suffix}@exemple.ci`, password: "motdepasse",
      companyName: "Supérette Yao", sector: "FOOD_RETAIL", fiscalRegime: "SIMPLIFIED",
    }));
    owner = { token: r.token, companyId: r.company.id };
    site = (await call("GET", "/sites", null, owner)).body[0].id;
  });
  after(() => app.close());

  it("ouvre un compte Orange Money en 551 à côté de la caisse 5711", async () => {
    caisse = (await call("GET", "/treasury-accounts", null, owner)).body.find((a) => a.kind === "CASH");
    assert.equal(caisse.accountCode, "5711");
    orange = ok(await call("POST", "/treasury-accounts", { kind: "MOBILE_MONEY", name: "Orange Money", operator: "ORANGE" }, owner));
    assert.equal(orange.accountCode, "551");
  });

  it("reçoit un achat fournisseur et intègre le transport au coût", async () => {
    chips = ok(await call("POST", "/products", { sku: "CH-1", name: "Chips 150 g", salePrice: 500, purchasePrice: 300 }, owner)).id;
    para = ok(await call("POST", "/products", { sku: "PA-1", name: "Paracétamol", salePrice: 1500, vatRateBp: 0, trackLots: true }, owner)).id;
    supplier = ok(await call("POST", "/suppliers", { name: "Grossiste Adjamé" }, owner)).id;
    const po = ok(await call("POST", "/purchases", {
      siteId: site, supplierId: supplier, freightHt: 2000,
      lines: [{ productId: chips, quantity: 100, unitCost: 300 }, { productId: para, quantity: 30, unitCost: 900, vatRateBp: 0 }],
    }, owner));
    assert.equal(po.number, `BC-${year}-000001`);
    const [lChips, lPara] = [po.lines.find((l) => l.productId === chips), po.lines.find((l) => l.productId === para)];
    ok(await call("POST", `/purchases/${po.id}/receive`, {
      lines: [
        { lineId: lChips.id, quantity: 100 },
        { lineId: lPara.id, quantity: 10, lotNumber: "TARD", expiryDate: inDays(300) },
      ],
    }, owner));
    ok(await call("POST", `/purchases/${po.id}/receive`, {
      lines: [{ lineId: lPara.id, quantity: 20, lotNumber: "TOT", expiryDate: inDays(40) }],
    }, owner));
    const levels = (await call("GET", `/stock/levels?siteId=${site}`, null, owner)).body;
    const c = levels.find((x) => x.productId === chips);
    // 30 000 + quote-part du transport : le coût moyen dépasse 300 F.
    assert.ok(c.value > 30000, JSON.stringify(c));
  });

  it("suit le reste à payer d'un achat et refuse un trop-payé", async () => {
    const list = ok(await call("GET", "/purchases", null, owner), 200);
    const po = list[0];
    assert.equal(po.status, "RECEIVED");
    assert.equal(po.payable, 64400); // 35 400 chips TTC + 27 000 paracétamol + 2 000 transport
    const caisseId = (await call("GET", "/treasury-accounts", null, owner)).body.find((a) => a.kind === "CASH").id;
    const tooMuch = await call("POST", `/purchases/${po.id}/pay`, { treasuryAccountId: caisseId, amount: 70000 }, owner);
    assert.equal(tooMuch.status, 400);
    ok(await call("POST", `/purchases/${po.id}/pay`, { treasuryAccountId: orange.id, amount: 4400 }, owner));
    const detail = ok(await call("GET", `/purchases/${po.id}`, null, owner), 200);
    assert.equal(detail.paidAmount, 4400);
    assert.equal(detail.lines.length, 2);
  });

  it("encaisse un ticket en espèces et Mobile Money, sort le lot qui périme en premier", async () => {
    const sale = ok(await call("POST", "/sales", {
      siteId: site, docType: "TICKET",
      lines: [{ productId: chips, quantity: 10 }, { productId: para, quantity: 2 }],
      payments: [
        { treasuryAccountId: caisse.id, method: "CASH", amount: 5000 },
        { treasuryAccountId: orange.id, method: "MOBILE_MONEY", amount: 3000, reference: "OM123" },
      ],
    }, owner));
    assert.equal(sale.number, `TK-${year}-000001`);
    assert.equal(sale.totalTtc, 8000);
    assert.equal(sale.totalVat, 763); // 5 000 TTC à 18 % → 4 237 HT + 763 TVA ; paracétamol exonéré
    const paraLine = sale.lines.find((l) => l.productId === para);
    const lots = (await call("GET", `/stock/levels?siteId=${site}`, null, owner)).body.filter((x) => x.productId === para);
    assert.equal(Number(lots.find((x) => x.lot?.lotNumber === "TOT").quantity), 18, JSON.stringify(lots));
    assert.ok(paraLine.lotId);
  });

  it("n'enregistre qu'une fois une vente renvoyée par une caisse hors-ligne", async () => {
    const body = {
      siteId: site, docType: "TICKET", clientRef: `caisse1-${suffix}`, date: today,
      lines: [{ productId: chips, quantity: 1 }],
      payments: [{ treasuryAccountId: caisse.id, method: "CASH", amount: 500 }],
    };
    const [a, b] = await Promise.all([call("POST", "/sales", body, owner), call("POST", "/sales", body, owner)]);
    assert.equal(a.body.id, b.body.id, JSON.stringify([a.body, b.body]));
    const again = ok(await call("POST", "/sales", body, owner));
    assert.equal(again.id, a.body.id);
  });

  it("refuse un ticket sans client qui n'est pas entièrement payé", async () => {
    const r = await call("POST", "/sales", { siteId: site, docType: "TICKET", lines: [{ productId: chips, quantity: 1 }] }, owner);
    assert.equal(r.status, 400);
  });

  it("émet une facture client numérotée et en attente de certification FNE", async () => {
    customer = ok(await call("POST", "/customers", { name: "Restaurant Chez Tanti", phone: "+2250700000000" }, owner)).id;
    invoice = ok(await call("POST", "/sales", {
      siteId: site, docType: "INVOICE", customerId: customer, lines: [{ productId: chips, quantity: 20 }],
    }, owner));
    assert.equal(invoice.number, `FA-${year}-000001`);
    assert.equal(invoice.fneStatus, "PENDING");
    assert.equal(invoice.totalTtc, 10000);
  });

  it("annule la facture par un avoir qui remet la marchandise en stock", async () => {
    const before = (await call("GET", `/stock/levels?siteId=${site}`, null, owner)).body.find((x) => x.productId === chips);
    const noReason = await call("POST", `/sales/${invoice.id}/credit-note`, {}, owner);
    assert.equal(noReason.status, 400);
    const av = ok(await call("POST", `/sales/${invoice.id}/credit-note`, { reason: "Erreur de quantité" }, owner));
    assert.equal(av.number, `AV-${year}-000001`);
    assert.equal(av.originId, invoice.id);
    const after = (await call("GET", `/stock/levels?siteId=${site}`, null, owner)).body.find((x) => x.productId === chips);
    assert.equal(Number(after.quantity), Number(before.quantity) + 20);
  });

  it("enregistre une charge payée en espèces et une charge à payer", async () => {
    const cats = (await call("GET", "/expense-categories", null, owner)).body;
    const loyer = cats.find((c) => c.name === "Loyer");
    const elec = cats.find((c) => c.name === "Électricité");
    // La caisse ne contient que 5 000 F : un loyer de 100 000 F en espèces est refusé.
    const tooMuch = await call("POST", "/expenses", { categoryId: loyer.id, label: "Loyer du mois", amountHt: 100000, treasuryAccountId: caisse.id }, owner);
    assert.equal(tooMuch.status, 400);
    assert.match(tooMuch.body.message, /Espèces insuffisantes/);
    const rent = ok(await call("POST", "/expenses", { categoryId: loyer.id, label: "Loyer du mois", amountHt: 100000, supplierId: supplier }, owner));
    assert.match(rent.label, new RegExp(`^CH-${year}-0000`));
    const unpaid = await call("POST", "/expenses", { categoryId: elec.id, label: "Facture CIE", amountHt: 20000 }, owner);
    assert.equal(unpaid.status, 400); // fournisseur obligatoire pour une charge à payer
    const cie = ok(await call("POST", "/expenses", { categoryId: elec.id, label: "Facture CIE", amountHt: 20000, supplierId: supplier }, owner));
    assert.equal(cie.vat, 3600);
  });

  it("produit une balance équilibrée et des écritures SYSCOHADA cohérentes", async () => {
    const tb = ok(await call("GET", `/accounting/trial-balance?from=${year}-01-01&to=${year}-12-31`, null, owner), 200);
    assert.equal(tb.totals.movements.debit, tb.totals.movements.credit);
    assert.equal(tb.totals.closing.debit, tb.totals.closing.credit);
    const acc = (code) => tb.accounts.find((a) => a.code === code);
    assert.equal(acc("5711").closing.debit, 5500); // la caisse ne passe jamais au crédit
    assert.equal(acc("551").closing.credit, 1400); // 3 000 encaissés − 4 400 réglés au fournisseur
    assert.equal(acc("622").closing.debit, 100000);
    assert.equal(acc("4454").closing.debit, 3600);
    assert.equal(acc("411").closing.debit, 0); // facture annulée par l'avoir
    const ledger = ok(await call("GET", `/accounting/ledger?account=401&from=${year}-01-01&to=${year}-12-31`, null, owner), 200);
    assert.ok(ledger.length >= 2, JSON.stringify(ledger));
    // Achat (35 400 chips TTC + 27 000 paracétamol + 2 000 transport) + CIE 23 600 TTC
    assert.equal(ledger.at(-1).balance, -183600); // après le règlement de 4 400, loyer de 100 000 à payer
  });

  it("produit l'état du stock et la fiche de stock, cohérents avec les niveaux", async () => {
    const r = ok(await call("GET", `/stock/report?from=${today}&to=${today}`, null, owner), 200);
    const levels = (await call("GET", "/stock/levels", null, owner)).body;
    const c = r.products.find((p) => p.productId === chips);
    const lvl = levels.filter((l) => l.productId === chips);
    assert.equal(c.initial.quantity, 0);
    assert.equal(c.entries.quantity, 120); // 100 achetés + 20 revenus par l'avoir
    assert.ok(c.exits.quantity >= 30); // ticket de 10, facture de 20 (et tickets éventuels)
    assert.equal(c.final.quantity, lvl.reduce((s, l) => s + Number(l.quantity), 0));
    assert.equal(c.final.value, lvl.reduce((s, l) => s + Number(l.value), 0));
    assert.equal(c.final.saleValue, c.final.quantity * 500);
    // Ticket de 10 chips (4 237 F HT) + ticket hors-ligne d'un chips (424 F HT) ; la facture est annulée par l'avoir.
    assert.equal(c.revenueHt, 4661);
    assert.equal(c.initial.value + c.entries.value - c.exits.value, c.final.value);
    assert.equal(r.totals.finalValue, r.products.reduce((s, p) => s + p.final.value, 0));
    // Période qui commence demain : tout devient stock initial.
    const later = ok(await call("GET", `/stock/report?from=${inDays(1)}&to=${inDays(2)}`, null, owner), 200);
    const c2 = later.products.find((p) => p.productId === chips);
    assert.equal(c2.initial.quantity, c.final.quantity);
    assert.equal(c2.entries.quantity, 0);
    const card = ok(await call("GET", `/stock/card/${chips}?from=${today}&to=${today}`, null, owner), 200);
    assert.equal(card.closing.quantity, c.final.quantity);
    assert.equal(card.closing.value, c.final.value);
    assert.ok(card.lines.some((l) => l.label === "Achat" && l.entryQty === 100), JSON.stringify(card.lines));
    assert.ok(card.lines.some((l) => l.label === "Vente" && l.exitQty === 10));
    assert.equal(card.lines.reduce((s, l) => s + l.exitQty, 0), c.exits.quantity);
    assert.equal(card.lines.reduce((s, l) => s + l.entryQty, 0), c.entries.quantity);
  });

  it("calcule le bénéfice net du tableau de bord", async () => {
    const s = ok(await call("GET", `/reports/summary?from=${today}&to=${today}`, null, owner), 200);
    assert.equal(s.revenueHt, 4237 + 3000 + 424); // + le ticket hors-ligne de 500 F TTC // ticket seul, la facture est annulée par l'avoir
    assert.equal(s.charges, 120000);
    assert.equal(s.netProfit, s.revenueHt - s.costOfSales - s.charges);
    assert.ok(s.costOfSales > 3000 + 1800);
  });
});
