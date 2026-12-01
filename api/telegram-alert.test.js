const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("./telegram-alert.js");

const originalEnv = {};
const envValues = {
  TELEGRAM_BOT_TOKEN: "bot-test-token",
  TELEGRAM_CHAT_ID: "chat-test-id",
  ALERT_KEY: "alert-test-key"
};
Object.keys(envValues).forEach((key) => { originalEnv[key] = process.env[key]; });
Object.keys(envValues).forEach((key) => { process.env[key] = envValues[key]; });

async function invoke(options) {
  const result = { statusCode: 0, body: null, headers: {} };
  const res = {
    setHeader(name, value) { result.headers[name] = value; },
    status(code) { result.statusCode = code; return this; },
    json(payload) { result.body = payload; return this; }
  };
  await handler(Object.assign({
    method: "POST",
    headers: { "x-alert-key": envValues.ALERT_KEY },
    body: { text: "Simulation test alert" }
  }, options || {}), res);
  return result;
}

test("sends a validated alert using server-side Telegram credentials", async (t) => {
  const previousFetch = global.fetch;
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  t.after(() => { global.fetch = previousFetch; });

  const response = await invoke();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { ok: true });
  assert.equal(request.url, "https://api.telegram.org/botbot-test-token/sendMessage");
  assert.deepEqual(JSON.parse(request.options.body), { chat_id: "chat-test-id", text: "Simulation test alert" });
});

test("rejects missing/invalid keys and oversized messages without contacting Telegram", async (t) => {
  const previousFetch = global.fetch;
  global.fetch = async () => { throw new Error("Telegram must not be called"); };
  t.after(() => { global.fetch = previousFetch; });

  assert.equal((await invoke({ headers: { "x-alert-key": "wrong" } })).statusCode, 401);
  assert.equal((await invoke({ body: { text: "x".repeat(1001) } })).statusCode, 400);
});

test.after(() => {
  Object.keys(envValues).forEach((key) => {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  });
});
