// Envoi d'une alerte Telegram côté serveur (le token du bot ne quitte jamais le serveur).
// Variables d'environnement Netlify : TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ALERT_KEY
const crypto = require("crypto");
const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { ok: false, description: "Méthode non autorisée" });
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat, ALERT_KEY: key } = process.env;
  if (!token || !chat || !key) return json(500, { ok: false, description: "Fonction non configurée" });
  const given = Buffer.from(String(event.headers["x-alert-key"] || ""));
  const expected = Buffer.from(key);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return json(401, { ok: false, description: "Clé invalide" });
  let body; try { body = JSON.parse(event.body || "{}"); } catch { return json(400, { ok: false, description: "JSON invalide" }); }
  const text = String(body.text || "").slice(0, 1000);
  if (!text) return json(400, { ok: false, description: "Message vide" });
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text }) });
  const j = await r.json();
  return json(200, { ok: !!j.ok, description: j.description });
};
