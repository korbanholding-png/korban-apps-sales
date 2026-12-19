// Connexion unique depuis planificationfinanciereci.com : jeton HS256 signé par la plateforme.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";

process.env.JWT_SECRET ??= "test-secret-test-secret-test-secret-123";
process.env.SSO_SHARED_SECRET = "secret-partage-pfci-secret-partage-pfci-01";
const { createApp } = await import("../dist/main.js");

let app;
let base;
const suffix = `${Date.now()}o`;
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
function sign(claims, { secret = process.env.SSO_SHARED_SECRET, lifetime = 120 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: "planificationfinanciereci", aud: "korban", iat: now, exp: now + lifetime, jti: randomUUID(), ...claims };
  const data = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}`;
  return `${data}.${createHmac("sha256", secret).update(data).digest("base64url")}`;
}
async function call(method, path, body, auth) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth.token}`, "x-company-id": auth.companyId } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const owner = {
  sub: `u1-${suffix}`, email: `kone${suffix}@exemple.ci`, name: "Adama Koné",
  company: { id: `c1-${suffix}`, name: "Pharmacie du Plateau", sector: "PHARMACY" },
};

describe("Connexion unique (SSO)", () => {
  before(async () => {
    app = await createApp();
    await app.listen(0);
    base = `${await app.getUrl()}/api/v1`.replace("[::1]", "localhost");
  });
  after(async () => { await app?.close(); });

  it("crée l'utilisateur et son entreprise à la première connexion", async () => {
    const r = await call("POST", "/auth/sso", { token: sign(owner) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.company.name, "Pharmacie du Plateau");
    const auth = { token: r.body.token, companyId: r.body.company.id };
    const sites = (await call("GET", "/sites", null, auth)).body;
    assert.equal(sites[0].type, "PHARMACY");
    const sub = (await call("GET", "/subscription", null, auth)).body;
    assert.equal(sub.status, "TRIALING");
    const team = (await call("GET", "/team/members", null, auth)).body;
    assert.equal(team[0].role, "OWNER");
  });

  it("retrouve la même entreprise ensuite et applique l'accès donné par la plateforme", async () => {
    const until = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const r = await call("POST", "/auth/sso", { token: sign({ ...owner, access: { plan: "ENTREPRISE", until } }) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const auth = { token: r.body.token, companyId: r.body.company.id };
    const sub = (await call("GET", "/subscription", null, auth)).body;
    assert.equal(sub.plan, "ENTREPRISE");
    assert.equal(sub.status, "ACTIVE");
    const again = await call("POST", "/auth/sso", { token: sign(owner) });
    assert.equal(again.body.company.id, r.body.company.id);
  });

  it("ajoute un collègue avec le rôle indiqué, et refuse un inconnu sans rôle", async () => {
    const colleague = { sub: `u2-${suffix}`, email: `caisse${suffix}@exemple.ci`, name: "Ruth Caissière", company: owner.company };
    const refused = await call("POST", "/auth/sso", { token: sign(colleague) });
    assert.equal(refused.status, 403);
    const ok = await call("POST", "/auth/sso", { token: sign({ ...colleague, role: "CASHIER" }) });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const auth = { token: ok.body.token, companyId: ok.body.company.id };
    assert.equal((await call("GET", "/team/members", null, auth)).status, 403);
  });

  it("refuse un jeton rejoué, mal signé, trop long ou d'un autre émetteur", async () => {
    const t = sign(owner);
    assert.equal((await call("POST", "/auth/sso", { token: t })).status, 200);
    assert.equal((await call("POST", "/auth/sso", { token: t })).status, 401);
    assert.equal((await call("POST", "/auth/sso", { token: sign(owner, { secret: "un-autre-secret-un-autre-secret-un-autre" }) })).status, 401);
    assert.equal((await call("POST", "/auth/sso", { token: sign(owner, { lifetime: 3600 }) })).status, 401);
    assert.equal((await call("POST", "/auth/sso", { token: sign({ ...owner, iss: "autre-site" }) })).status, 401);
    assert.equal((await call("POST", "/auth/sso", { token: sign(owner, { lifetime: -10 }) })).status, 401);
  });

  it("ne rattache pas un compte Korban existant avec le même e-mail", async () => {
    const email = `direct${suffix}@exemple.ci`;
    const reg = await call("POST", "/auth/register", {
      fullName: "Compte Direct", email, password: "motdepasse", companyName: "Boutique directe", sector: "FOOD_RETAIL", fiscalRegime: "MICRO",
    });
    assert.equal(reg.status, 201);
    const r = await call("POST", "/auth/sso", { token: sign({ ...owner, sub: `u3-${suffix}`, email, company: { id: `c3-${suffix}`, name: "Autre" } }) });
    assert.equal(r.status, 403);
  });
});
