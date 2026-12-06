const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("./push-subscription.js");

const originalEnv = {};
const envValues = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-test-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-test-key"
};
Object.keys(envValues).forEach((key) => { originalEnv[key] = process.env[key]; });
Object.keys(envValues).forEach((key) => { process.env[key] = envValues[key]; });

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

test("stores a validated subscription against the authenticated user", async (t) => {
  const previousFetch = global.fetch;
  let stored;
  global.fetch = async (url, options) => {
    if (String(url).endsWith("/auth/v1/user")) return { ok: true, json: async () => ({
      id: "user-123",
      email_confirmed_at: "2026-01-01T00:00:00Z",
      user_metadata: { dashboard_role: "MUNICIPALITE" }
    }) };
    stored = { url: String(url), options };
    return { ok: true, status: 201 };
  };
  t.after(() => { global.fetch = previousFetch; });

  const response = await invoke({
    action: "subscribe",
    endpoint: "https://fcm.googleapis.com/fcm/send/device-token",
    keys: { p256dh: "public-key", auth: "auth-secret" }
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(stored.options.body), {
    user_id: "user-123",
    dashboard_role: "MUNICIPALITE",
    endpoint: "https://fcm.googleapis.com/fcm/send/device-token",
    p256dh: "public-key",
    auth: "auth-secret"
  });
  assert.match(stored.options.headers.Authorization, /service-test-key/);
});

test("rejects non-HTTPS and malformed subscriptions before storage", async (t) => {
  const previousFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).endsWith("/auth/v1/user")) return { ok: true, json: async () => ({
      id: "user-123",
      email_confirmed_at: "2026-01-01T00:00:00Z"
    }) };
    throw new Error("Subscription must not be stored");
  };
  t.after(() => { global.fetch = previousFetch; });
  const response = await invoke({ action: "subscribe", endpoint: "http://insecure.example/sub", keys: {} });
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.code, "invalid_subscription");
});

test("rejects subscription endpoints that are not browser push services", async (t) => {
  const previousFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).endsWith("/auth/v1/user")) return { ok: true, json: async () => ({ id: "user-123", email_confirmed_at: "2026-01-01T00:00:00Z" }) };
    throw new Error("Subscription must not be stored");
  };
  t.after(() => { global.fetch = previousFetch; });
  for (const endpoint of ["https://attacker.example/collect", "https://fcm.googleapis.com.evil.example/x"]) {
    const response = await invoke({ action: "subscribe", endpoint, keys: { p256dh: "k", auth: "a" } });
    assert.equal(response.statusCode, 400, endpoint);
    assert.equal(response.body.code, "invalid_subscription");
  }
});

test.after(() => {
  Object.keys(envValues).forEach((key) => {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  });
});
