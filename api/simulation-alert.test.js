const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("./simulation-alert.js");
const webPush = require("web-push");

const originalEnv = {};
const envValues = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-test-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-test-key",
  RESEND_API_KEY: "resend-test-key",
  EMAIL_FROM: "Climatrix <alerts@example.com>",
  SITE_URL: "https://climatrix.example.com",
  SIMULATION_ADMIN_EMAILS: "dispatcher@example.com"
};
Object.keys(envValues).forEach((key) => { originalEnv[key] = process.env[key]; });

function installEnvironment() {
  Object.keys(envValues).forEach((key) => { process.env[key] = envValues[key]; });
}
function mockResponse(body, status) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
async function invoke(body) {
  const result = { statusCode: 0, body: null, headers: {} };
  const res = {
    setHeader(name, value) { result.headers[name] = value; },
    status(code) { result.statusCode = code; return this; },
    json(payload) { result.body = payload; return this; }
  };
  await handler({
    method: "POST",
    headers: { authorization: "Bearer user-access-token" },
    body
  }, res);
  return result;
}

test("simulation email reaches the sender plus verified, opted-in recipients with ranked zones and a dashboard link", async (t) => {
  installEnvironment();
  const previousFetch = global.fetch;
  const messages = [];
  global.fetch = async (url, options) => {
    if (String(url).endsWith("/auth/v1/user")) {
      return mockResponse({ id: "sender-id", email: "dispatcher@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" }, 200);
    }
    if (String(url).includes("/auth/v1/admin/users")) {
      return mockResponse({ users: [
        { id: "sender-id", email: "dispatcher@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { dashboard_role: "MUNICIPALITE", simulation_alerts_opt_in: true } },
        { id: "municipal-id", email: "muni@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { dashboard_role: "MUNICIPALITE", simulation_alerts_opt_in: true } },
        { id: "citizen-id", email: "citizen@example.com", confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { dashboard_role: "CITOYEN", simulation_alerts_opt_in: true } },
        { id: "unverified-id", email: "unverified@example.com", user_metadata: { simulation_alerts_opt_in: true } },
        { id: "opted-out-id", email: "opted-out@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { simulation_alerts_opt_in: false } }
      ] }, 200);
    }
    if (url === "https://api.resend.com/emails") {
      messages.push(JSON.parse(options.body));
      return mockResponse({ id: "email-id" }, 200);
    }
    throw new Error("Unexpected request URL: " + url);
  };
  t.after(() => { global.fetch = previousFetch; });

  const response = await invoke({
    rain: 60,
    temp: 27,
    simulationId: "123e4567-e89b-42d3-a456-426614174000"
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    ok: true, sent: 3, failed: 0, pushSent: 0, pushFailed: 0, pushConfigured: false, pushError: false
  });
  assert.equal(messages.length, 3);
  assert.deepEqual(messages.map((message) => message.to).sort(), ["citizen@example.com", "dispatcher@example.com", "muni@example.com"]);
  const senderMessage = messages.find((message) => message.to === "dispatcher@example.com");
  assert.match(senderMessage.text, /Vous avez lancé cette simulation/);
  assert.match(senderMessage.html, /Vous avez lancé cette simulation/);
  assert.doesNotMatch(messages.find((message) => message.to === "muni@example.com").text, /Vous avez lancé cette simulation/);
  for (const message of messages) {
    assert.match(message.subject, /^\[SIMULATION\]/);
    assert.match(message.text, /ceci n’est pas une alerte réelle/i);
    for (const name of ["Enkhilet", "Jaafar", "Raoued", "Sebkha", "Sidi Amor Bou Khtioua", "El Medina El Fadhla", "Borj El Touil"]) {
      assert.ok(message.text.includes(name), "email includes " + name);
    }
    assert.match(message.text, /1\. Raoued — Inondation, Alerte Rouge \(score 20\)/);
    assert.match(message.text, /Mesures d’adaptation prioritaires selon le type et le niveau de risque/);
    assert.match(message.text, /Bassins de rétention paysagers/);
    assert.doesNotMatch(message.text, /Corridors verts urbains|Arbres d’alignement à large canopée/);
    const rankLines = message.text.split("Zones classées du risque le plus élevé au plus faible :\n")[1].split("\n\n")[0].split("\n");
    const scores = rankLines.map((line) => Number(line.match(/score (\d+)/)[1]));
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
    assert.match(message.html, /open=dashboard/);
    assert.match(message.text, /https:\/\/climatrix\.example\.com\/\?open=dashboard/);
    assert.match(message.text, /Action de réponse recommandée pour votre profil/);
  }
  const municipal = messages.find((message) => message.to === "muni@example.com");
  const citizen = messages.find((message) => message.to === "citizen@example.com");
  assert.match(municipal.subject, /Municipalité/);
  assert.match(municipal.text, /Déployer équipes voirie/);
  assert.match(citizen.subject, /Citoyen/);
  assert.match(citizen.text, /Évitez sous-sols/);
  assert.notEqual(municipal.text, citizen.text);

  const orangeResponse = await invoke({
    rain: 12,
    temp: 27,
    simulationId: "123e4567-e89b-42d3-a456-426614174001"
  });
  assert.equal(orangeResponse.statusCode, 200);
  const orangeMessages = messages.slice(3);
  assert.equal(orangeMessages.length, 3);
  for (const message of orangeMessages) {
    assert.match(message.text, /Raoued — Inondation, Alerte Orange \(score 10\)/);
    assert.match(message.text, /Bassins de rétention paysagers/);
    assert.match(message.text, /Resize channels toward the Sebkha|Recalibrage des canaux vers la Sebkha/);
    assert.doesNotMatch(message.text, /Chaussées drainantes/);
  }

  const heatResponse = await invoke({
    rain: 0,
    temp: 44,
    simulationId: "123e4567-e89b-42d3-a456-426614174002"
  });
  assert.equal(heatResponse.statusCode, 200);
  const heatMessages = messages.slice(6);
  assert.equal(heatMessages.length, 3);
  for (const message of heatMessages) {
    assert.match(message.text, /1\. Enkhilet — Chaleur, Alerte Rouge \(score 20\)/);
    assert.match(message.text, /Corridors verts urbains/);
    assert.match(message.text, /Arbres d’alignement à large canopée/);
    assert.match(message.text, /Pergolas ombragées/);
    assert.doesNotMatch(message.text, /Bassins de rétention paysagers|Recalibrage des canaux/);
  }
});

test("simulation sends a background push to subscribed devices without email opt-in", async (t) => {
  installEnvironment();
  const previousFetch = global.fetch;
  const previousSendNotification = webPush.sendNotification;
  const previousVapid = {
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: process.env.VAPID_SUBJECT
  };
  const keys = webPush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.VAPID_SUBJECT = "mailto:alerts@example.com";
  const pushes = [];
  webPush.sendNotification = async (subscription, payload) => {
    pushes.push({ subscription, message: JSON.parse(payload) });
  };
  global.fetch = async (url) => {
    if (String(url).endsWith("/auth/v1/user")) {
      return mockResponse({ id: "sender-id", email: "dispatcher@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" }, 200);
    }
    if (String(url).includes("/auth/v1/admin/users")) {
      return mockResponse({ users: [
        { id: "sender-id", email: "dispatcher@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
        { id: "push-user", email: "push@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" }
      ] }, 200);
    }
    if (String(url).includes("/rest/v1/device_push_subscriptions")) {
      return mockResponse([{
        user_id: "push-user",
        dashboard_role: "PROTECTION_CIVILE",
        endpoint: "https://push.example.test/device",
        p256dh: "push-public-key",
        auth: "push-auth-key"
      }], 200);
    }
    if (url === "https://api.resend.com/emails") {
      return mockResponse({ id: "email-id" }, 200);
    }
    throw new Error("Unexpected request URL: " + url);
  };
  t.after(() => {
    global.fetch = previousFetch;
    webPush.sendNotification = previousSendNotification;
    Object.keys(previousVapid).forEach((key) => {
      if (previousVapid[key] === undefined) delete process.env[key];
      else process.env[key] = previousVapid[key];
    });
  });

  const response = await invoke({
    rain: 60,
    temp: 27,
    simulationId: "123e4567-e89b-42d3-a456-426614174000"
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.sent, 1);
  assert.equal(response.body.pushSent, 1);
  assert.equal(pushes.length, 1);
  assert.match(pushes[0].message.title, /^\[SIMULATION\]/);
  assert.match(pushes[0].message.body, /Sidi Amor Bou Khtioua/);
  assert.match(pushes[0].message.body, /Mesure recommandée/);
});

test("a non-admin sender receives the simulation email only for themselves, with no broadcast", async (t) => {
  installEnvironment();
  const previousFetch = global.fetch;
  const messages = [];
  let stamped = null;
  let listed = false;
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    if (u.endsWith("/auth/v1/user")) {
      return mockResponse({ id: "other-id", email: "other@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", app_metadata: {} }, 200);
    }
    if (u.endsWith("/auth/v1/admin/users/other-id") && options.method === "PUT") {
      stamped = JSON.parse(options.body);
      return mockResponse({}, 200);
    }
    if (u.includes("/auth/v1/admin/users")) { listed = true; return mockResponse({ users: [] }, 200); }
    if (u === "https://api.resend.com/emails") { messages.push(JSON.parse(options.body)); return mockResponse({ id: "email-id" }, 200); }
    throw new Error("Unexpected request URL: " + u);
  };
  t.after(() => { global.fetch = previousFetch; });

  const response = await invoke({ rain: 60, temp: 27, simulationId: "123e4567-e89b-42d3-a456-426614174000" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.sent, 1);
  assert.equal(response.body.pushSent, 0);
  assert.deepEqual(messages.map((m) => m.to), ["other@example.com"]);
  assert.match(messages[0].text, /Vous avez lancé cette simulation/);
  assert.equal(listed, false);
  assert.ok(stamped && stamped.app_metadata.last_simulation_email);
});

test("a non-admin sender is limited to one simulation email per minute", async (t) => {
  installEnvironment();
  const previousFetch = global.fetch;
  let emailSent = false;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/auth/v1/user")) {
      return mockResponse({ id: "other-id", email: "other@example.com", email_confirmed_at: "2026-01-01T00:00:00Z",
        app_metadata: { last_simulation_email: new Date(Date.now() - 10000).toISOString() } }, 200);
    }
    if (u === "https://api.resend.com/emails") emailSent = true;
    throw new Error("Unexpected request URL: " + u);
  };
  t.after(() => { global.fetch = previousFetch; });

  const response = await invoke({ rain: 60, temp: 27, simulationId: "123e4567-e89b-42d3-a456-426614174000" });
  assert.equal(response.statusCode, 429);
  assert.equal(response.body.code, "too_soon");
  assert.equal(emailSent, false);
});

test.after(() => {
  Object.keys(envValues).forEach((key) => {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  });
});

test("simulation email is sent through SMTP (Gmail) when SMTP settings are configured", async (t) => {
  installEnvironment();
  const nodemailer = require("nodemailer");
  const previousCreateTransport = nodemailer.createTransport;
  const previousFetch = global.fetch;
  const smtpEnv = { SMTP_HOST: "smtp.gmail.com", SMTP_PORT: "465", SMTP_USER: "sender@gmail.com", SMTP_PASS: "app-password" };
  const previousSmtp = {};
  Object.keys(smtpEnv).forEach((key) => { previousSmtp[key] = process.env[key]; process.env[key] = smtpEnv[key]; });
  delete process.env.RESEND_API_KEY;
  const sent = [];
  let transportOptions = null;
  nodemailer.createTransport = (options) => {
    transportOptions = options;
    return { sendMail: async (message) => { sent.push(message); return { messageId: "smtp-id" }; } };
  };
  global.fetch = async (url) => {
    if (String(url).endsWith("/auth/v1/user")) {
      return mockResponse({ id: "sender-id", email: "dispatcher@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" }, 200);
    }
    if (String(url).includes("/auth/v1/admin/users")) return mockResponse({ users: [] }, 200);
    throw new Error("Unexpected request URL: " + url);
  };
  t.after(() => {
    global.fetch = previousFetch;
    nodemailer.createTransport = previousCreateTransport;
    Object.keys(previousSmtp).forEach((key) => {
      if (previousSmtp[key] === undefined) delete process.env[key];
      else process.env[key] = previousSmtp[key];
    });
  });

  const response = await invoke({ rain: 60, temp: 27, simulationId: "123e4567-e89b-42d3-a456-426614174099" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.sent, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "dispatcher@example.com");
  assert.equal(sent[0].from, "Climatrix <alerts@example.com>");
  assert.match(sent[0].subject, /^\[SIMULATION\]/);
  assert.match(sent[0].text, /Vous avez lancé cette simulation/);
  assert.deepEqual(transportOptions, { host: "smtp.gmail.com", port: 465, secure: true, auth: { user: "sender@gmail.com", pass: "app-password" } });
});
