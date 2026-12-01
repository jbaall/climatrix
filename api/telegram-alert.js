const crypto = require("node:crypto");

function respond(res, status, body) {
  return res.status(status).json(body);
}

function parseBody(body) {
  if (body && typeof body === "object") return body;
  if (typeof body !== "string") throw new Error("Invalid request body");
  return JSON.parse(body);
}

module.exports = async function telegramAlert(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { ok: false, code: "method_not_allowed" });
  }
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat, ALERT_KEY: key } = process.env;
  if (!token || !chat || !key) return respond(res, 503, { ok: false, code: "not_configured" });

  const given = Buffer.from(String(req.headers["x-alert-key"] || ""));
  const expected = Buffer.from(key);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return respond(res, 401, { ok: false, code: "invalid_key" });
  }

  let text;
  try {
    text = String(parseBody(req.body).text || "").trim();
  } catch {
    return respond(res, 400, { ok: false, code: "invalid_request" });
  }
  if (!text || text.length > 1000) return respond(res, 400, { ok: false, code: "invalid_message" });

  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text })
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      console.error("Telegram rejected an alert", response.status, result.description || "");
      return respond(res, 502, { ok: false, code: "telegram_rejected" });
    }
    return respond(res, 200, { ok: true });
  } catch (error) {
    console.error("Telegram alert request failed", error);
    return respond(res, 502, { ok: false, code: "telegram_unavailable" });
  }
};
