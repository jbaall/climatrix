const test = require("node:test");
const assert = require("node:assert/strict");
const webPush = require("web-push");
const monitor = require("./monitor.js");

const ENV = {
  CRON_SECRET: "cron-secret-test",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-test-key",
  SITE_URL: "https://climatrix.example.com",
  RESEND_API_KEY: "resend-test-key",
  EMAIL_FROM: "Climatrix <alerts@example.com>"
};
function install() { Object.assign(process.env, ENV); ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"].forEach((k) => delete process.env[k]); }
function json(body, status = 200) { return { ok: status >= 200 && status < 300, status, json: async () => body }; }
async function call({ secret = ENV.CRON_SECRET, query = {} } = {}) {
  const out = { statusCode: 0, body: null };
  await monitor({ method: "GET", headers: { authorization: "Bearer " + secret }, query }, {
    setHeader() {}, status(c) { out.statusCode = c; return this; }, json(b) { out.body = b; return this; }
  });
  return out;
}
function forecast(rainPerHour, temp) {
  const time = Array.from({ length: 48 }, (_, i) => "2026-12-06T" + String(i % 24).padStart(2, "0") + ":00");
  return { current: { time: "2026-12-06T00:00", temperature_2m: temp }, hourly: { time, temperature_2m: time.map(() => temp), precipitation: time.map(() => rainPerHour) } };
}
function fakeBackend(t, { state, rainPerHour = 2.5, temp = 20 }) {
  const calls = { emails: [], history: [], states: [], pushes: [] };
  const previousFetch = global.fetch;
  const previousPush = webPush.sendNotification;
  const keys = webPush.generateVAPIDKeys();
  Object.assign(process.env, { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: "mailto:alerts@example.com" });
  webPush.sendNotification = async (sub, payload) => { calls.pushes.push(JSON.parse(payload)); };
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    if (u.startsWith("https://api.open-meteo.com/")) return json(forecast(rainPerHour, temp));
    if (u.includes("/rest/v1/alert_state") && (!options.method || options.method === "GET")) return json(state ? [state] : []);
    if (u.includes("/rest/v1/alert_state")) { calls.states.push(JSON.parse(options.body)); return json(null, 201); }
    if (u.includes("/rest/v1/historique_alertes")) { calls.history.push(JSON.parse(options.body)); return json(null, 201); }
    if (u.includes("/rest/v1/device_push_subscriptions")) return json([{ user_id: "u1", dashboard_role: "CITOYEN", endpoint: "https://push.example.test/1", p256dh: "k", auth: "a" }]);
    if (u.includes("/auth/v1/admin/users")) return json({ users: [
      { id: "u1", email: "opted@example.com", email_confirmed_at: "2026-01-01", user_metadata: { weather_alerts_opt_in: true, dashboard_role: "PROTECTION_CIVILE" } },
      { id: "u2", email: "sim-only@example.com", email_confirmed_at: "2026-01-01", user_metadata: { simulation_alerts_opt_in: true } }
    ] });
    if (u === "https://api.resend.com/emails") { calls.emails.push(JSON.parse(options.body)); return json({ id: "e" }); }
    throw new Error("Unexpected URL " + u);
  };
  t.after(() => { global.fetch = previousFetch; webPush.sendNotification = previousPush; });
  return calls;
}

test("monitor rejects calls without the cron secret", async () => {
  install();
  assert.equal((await call({ secret: "wrong" })).statusCode, 401);
});

test("monitor dry-run computes the alert without sending or storing", async (t) => {
  install();
  const calls = fakeBackend(t, { state: null });
  const r = await call({ query: { dry: "1" } });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.action, "dry-run");
  assert.equal(r.body.rain, 60);
  assert.equal(r.body.level, "Alerte Rouge");
  assert.equal(calls.pushes.length + calls.emails.length + calls.states.length, 0);
});

test("monitor stores a baseline on first run and stays quiet when unchanged", async (t) => {
  install();
  const calls = fakeBackend(t, { state: null });
  const first = await call();
  assert.equal(first.body.action, "baseline");
  assert.equal(calls.states.length, 1);
  const same = fakeBackend(t, { state: { signature: calls.states[0].signature, level: "Alerte Rouge" } });
  const second = await call();
  assert.equal(second.body.action, "unchanged");
  assert.equal(same.pushes.length + same.emails.length, 0);
});

test("a new real alert notifies devices, emails only weather opt-ins, and records history", async (t) => {
  install();
  const calls = fakeBackend(t, { state: { signature: "Normal|Inondation|enk", level: "Normal" } });
  const r = await call();
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.action, "sent");
  assert.equal(calls.pushes.length, 1);
  assert.match(calls.pushes[0].title, /^ALERTE MÉTÉO — Alerte Rouge/);
  assert.equal(calls.pushes[0].tag, "climatrix-weather-alert");
  assert.doesNotMatch(calls.pushes[0].title, /SIMULATION/);
  assert.deepEqual(calls.emails.map((e) => e.to), ["opted@example.com"]);
  assert.match(calls.emails[0].subject, /^\[ALERTE MÉTÉO\] Protection civile/);
  assert.match(calls.emails[0].text, /Zones classées du risque le plus élevé au plus faible/);
  assert.match(calls.emails[0].text, /Mesures d’adaptation prioritaires/);
  assert.equal(calls.history.length, 1);
  assert.equal(calls.history[0].type_risque, "Inondation");
  assert.equal(calls.history[0].niveau_alerte, "Alerte Rouge");
  assert.equal(calls.states.length, 1);
});

test("returning to normal sends an end-of-alert push but no email or history", async (t) => {
  install();
  const calls = fakeBackend(t, { state: { signature: "Alerte Rouge|Inondation|enk", level: "Alerte Rouge" }, rainPerHour: 0, temp: 20 });
  const r = await call();
  assert.equal(r.body.action, "sent");
  assert.equal(calls.pushes.length, 1);
  assert.match(calls.pushes[0].title, /Fin d’alerte/);
  assert.equal(calls.emails.length, 0);
  assert.equal(calls.history.length, 0);
});
