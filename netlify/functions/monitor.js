/* Scheduled watch: every 30 minutes, send a municipal Telegram alert
   only when the commune's maximum alert or intervention priority changes. */
const E = require("../../engine.js");

exports.config = { schedule: "*/30 * * * *" };

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

async function openStore() {
  const { getStore } = require("@netlify/blobs");
  try {
    return getStore("raoued-alerts");
  } catch (e) {
    return getStore({ name: "raoued-alerts", consistency: "strong" });
  }
}

async function loadZones() {
  const base = String(process.env.SITE_URL || "").replace(/\/$/, "");
  if (base) {
    const r = await fetch(base + "/data/zones.geojson", { cache: "no-store" });
    if (!r.ok) throw new Error("zones.geojson HTTP " + r.status);
    return r.json();
  }
  const fs = require("fs");
  const path = require("path");
  const candidates = [
    path.join(__dirname, "../../data/zones.geojson"),
    path.join(process.cwd(), "data/zones.geojson")
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  }
  throw new Error("SITE_URL is unset and data/zones.geojson was not found");
}

async function loadWeather(lat, lon) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
    "&current=temperature_2m&hourly=temperature_2m,precipitation&forecast_days=2&timezone=Africa%2FTunis";
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Open-Meteo HTTP " + r.status);
  const j = await r.json();
  const windowed = E.forecastWindow(j.hourly, j.current.time);
  return { rain: windowed.rain, tmax: windowed.tmax, current: j.current.temperature_2m };
}

async function sendTelegram(token, chat, text) {
  const r = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text: text })
  });
  const j = await r.json();
  return { ok: !!j.ok, description: j.description || "" };
}

exports.handler = async function () {
  const lat = process.env.LAT || "36.9569";
  const lon = process.env.LON || "10.1915";
  const dry = process.env.DRY_RUN === "1";
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  try {
    const [fc, wx] = await Promise.all([loadZones(), loadWeather(lat, lon)]);
    const checked = E.validateCollection(fc);
    if (checked.warnings.length) console.warn(checked.warnings.join(" | "));
    const zones = E.zonesFromCollection(fc);
    const temp = wx.tmax == null ? wx.current : wx.tmax;
    const built = E.alertMessage({ role: "MUNICIPALITE", zones: zones, rain: wx.rain, temp: temp, weatherOk: true });
    const store = await openStore();
    const signature = [built.lv, built.h, built.zoneId].join("|");
    const prev = await store.get("alert-signature", { type: "text" });
    if (prev == null || prev === "") {
      if (!dry) await store.set("alert-signature", signature);
      console.log(JSON.stringify({ action: "baseline", level: built.lv, priority: built.zoneId, dry: dry }));
      return json(200, { ok: true, action: "baseline", level: built.lv, priority: built.zoneId });
    }
    if (prev === signature) {
      console.log(JSON.stringify({ action: "unchanged", level: built.lv, priority: built.zoneId }));
      return json(200, { ok: true, action: "unchanged", level: built.lv, priority: built.zoneId });
    }
    if (dry) {
      console.log("[DRY_RUN] " + built.text);
      return json(200, { ok: true, action: "dry-run", level: built.lv, priority: built.zoneId, previous: prev, text: built.text });
    }
    if (!token || !chat) return json(500, { ok: false, description: "Fonction non configurée" });
    const sent = await sendTelegram(token, chat, built.text);
    if (!sent.ok) return json(502, { ok: false, description: sent.description || "Telegram a refusé l’envoi", level: built.lv });
    await store.set("alert-signature", signature);
    console.log(JSON.stringify({ action: "sent", level: built.lv, priority: built.zoneId, previous: prev }));
    return json(200, { ok: true, action: "sent", level: built.lv, priority: built.zoneId, previous: prev });
  } catch (err) {
    console.error(err);
    return json(500, { ok: false, description: String(err && err.message || err) });
  }
};
