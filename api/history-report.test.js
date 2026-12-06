const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("./history-report.js");

Object.assign(process.env, {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-test-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-test-key",
  SIMULATION_ADMIN_EMAILS: "admin@example.com"
});
const REPORT = {
  d: "2025-11-20", t: "Inondation", z: "Enkhilet", l: "Alerte Orange", p: "48 mm / 24 h", v: "Pompage, déviation",
  sourceLabel: "Protection civile", sourceUrl: "https://example.org/rapport"
};
const PENDING_ID = "123e4567-e89b-42d3-a456-426614174000";
function json(body, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => body }; }
async function call(body) {
  const out = { statusCode: 0, body: null };
  await handler({ method: "POST", headers: { authorization: "Bearer user-token" }, body }, {
    setHeader() {}, status(c) { out.statusCode = c; return this; }, json(b) { out.body = b; return this; }
  });
  return out;
}
function backend(t, email) {
  const calls = [];
  const previous = global.fetch;
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    calls.push({ url: u, method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null });
    if (u.endsWith("/auth/v1/user")) return json({ id: "user-1", email, email_confirmed_at: "2026-01-01" });
    if (u.includes("/rest/v1/historique_propositions?status=eq.pending&order")) return json([{ id: PENDING_ID }]);
    if (u.includes("/rest/v1/historique_propositions?id=eq.") && (options.method || "GET") === "GET") {
      return json([{ id: PENDING_ID, date_declenchement: "2025-11-20", type_risque: "Inondation", zone: "Enkhilet", niveau_alerte: "Alerte Orange", pic: "48 mm", interventions_effectuees: "Pompage", source_label: "PC", source_url: "https://example.org/r" }]);
    }
    if (u.includes("/rest/v1/")) return json(null, 201);
    throw new Error("Unexpected URL " + u);
  };
  t.after(() => { global.fetch = previous; });
  return calls;
}

test("a confirmed user can submit a valid report; it is stored as pending", async (t) => {
  const calls = backend(t, "citizen@example.com");
  const r = await call({ action: "submit", report: REPORT });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.status, "pending");
  const insert = calls.find((c) => c.method === "POST");
  assert.match(insert.url, /historique_propositions$/);
  assert.equal(insert.body.status, "pending");
  assert.equal(insert.body.zone, "Enkhilet");
  assert.equal(insert.body.user_email, "citizen@example.com");
});

test("invalid reports are refused before storage", async (t) => {
  for (const bad of [
    Object.assign({}, REPORT, { z: "Unknown zone" }),
    Object.assign({}, REPORT, { sourceUrl: "javascript:alert(1)" }),
    Object.assign({}, REPORT, { d: "2999-01-01" }),
    Object.assign({}, REPORT, { l: "Normal" })
  ]) {
    const calls = backend(t, "citizen@example.com");
    const r = await call({ action: "submit", report: bad });
    assert.equal(r.statusCode, 400);
    assert.equal(calls.filter((c) => c.method === "POST").length, 0);
  }
});

test("only admins can list or review reports", async (t) => {
  backend(t, "citizen@example.com");
  assert.equal((await call({ action: "list" })).statusCode, 403);
  assert.equal((await call({ action: "review", id: PENDING_ID, decision: "approve" })).statusCode, 403);
});

test("an admin approval copies the report into the shared history and closes it", async (t) => {
  const calls = backend(t, "admin@example.com");
  const list = await call({ action: "list" });
  assert.equal(list.statusCode, 200);
  assert.equal(list.body.reports.length, 1);
  const r = await call({ action: "review", id: PENDING_ID, decision: "approve" });
  assert.equal(r.statusCode, 200);
  const published = calls.find((c) => c.method === "POST" && c.url.endsWith("/rest/v1/historique_alertes"));
  assert.equal(published.body.zone, "Enkhilet");
  const closed = calls.find((c) => c.method === "PATCH");
  assert.equal(closed.body.status, "approved");
  assert.equal(closed.body.reviewed_by, "admin@example.com");
});
