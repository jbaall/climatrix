/* Automatic real-weather alerts (replaces the former Telegram/Netlify monitor).
   Called every 30 minutes by Supabase pg_cron (and daily by Vercel Cron as a fallback).
   When the commune's alert (level, hazard, priority zone) changes:
   - Web Push to every subscribed device (role-specific message; also "end of alert"),
   - e-mail to confirmed users who opted in to real alerts (weather_alerts_opt_in), only for non-Normal levels,
   - a row in the shared history table (historique_alertes) when an alert starts.
   Auth: "Authorization: Bearer <CRON_SECRET>" (Vercel Cron) or "x-cron-secret: <CRON_SECRET>".
   ?dry=1 computes the alert without sending or storing anything. */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const E = require("../engine.js");
const { internals: D } = require("./simulation-alert.js");

const ZONES = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/zones.geojson"), "utf8"));
const STATE_ID = "commune";
const HISTORY_TYPE = { Inondation: "Inondation", Chaleur: "Îlot de Chaleur" };

function respond(res, status, body) {
  return res.status(status).json(body);
}
function authorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.authorization || req.headers.Authorization || "";
  const bearer = /^Bearer\s+(.+)$/i.exec(header);
  const given = Buffer.from(String((bearer && bearer[1]) || req.headers["x-cron-secret"] || ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
async function loadWeather(lat, lon) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
    "&current=temperature_2m&hourly=temperature_2m,precipitation&forecast_days=2&timezone=Africa%2FTunis";
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Open-Meteo HTTP " + r.status);
  const j = await r.json();
  const windowed = E.forecastWindow(j.hourly, j.current && j.current.time);
  return { rain: windowed.rain, temp: windowed.tmax == null ? j.current.temperature_2m : windowed.tmax };
}
function rest(baseUrl, serviceKey) {
  const headers = { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" };
  return async (pathAndQuery, options) => {
    const r = await fetch(baseUrl + "/rest/v1/" + pathAndQuery, Object.assign({ headers }, options || {}, {
      headers: Object.assign({}, headers, (options && options.headers) || {})
    }));
    if (!r.ok) throw new Error("Supabase " + pathAndQuery.split("?")[0] + " HTTP " + r.status);
    return r.status === 204 ? null : r.json().catch(() => null);
  };
}
function roleOf(value) {
  return D.ROLES.has(value) ? value : "CITOYEN";
}
function rankedLines(alert, zones, wx) {
  const byId = new Map(zones.map((z) => [z.id, z]));
  return alert.rankedZones.map((zone, index) => {
    const detail = byId.get(zone.id);
    const hazard = detail ? E.score(detail, wx.rain, wx.temp).h : "Inondation";
    return { text: `${index + 1}. ${zone.name} — ${hazard}, ${zone.level} (score ${zone.score})`, hazard, zone };
  });
}
function actionFor(role, alert) {
  const actions = E.FR_ALERT.actions[role][alert.h === "Chaleur" ? "C" : "I"];
  return actions[alert.lv === "Alerte Rouge" ? 1 : 0];
}
function pushMessage(subscription, zones, wx, url, previousLevel) {
  const role = roleOf(subscription.dashboard_role);
  const alert = E.alertMessage({ role, zones, rain: wx.rain, temp: wx.temp, weatherOk: true });
  const ended = alert.lv === "Normal";
  return {
    title: ended ? "Fin d’alerte — Raoued" : `ALERTE MÉTÉO — ${alert.lv} — Raoued`,
    body: ended
      ? `Retour à des conditions normales (niveau précédent : ${previousLevel || "—"}). Prévisions 24 h : ${wx.rain} mm, ${Math.round(wx.temp)} °C.`
      : [
        alert.text,
        "Zones du risque le plus élevé au plus faible :",
        ...rankedLines(alert, zones, wx).slice(0, 4).map((line) => line.text),
        `Mesure recommandée : ${actionFor(role, alert)}`,
        "Modèle indicatif (prévisions Open-Meteo), non officiel. Urgence : 198."
      ].join("\n"),
    level: alert.lv,
    tag: "climatrix-weather-alert",
    url
  };
}
function weatherEmail(user, zones, wx, url) {
  const role = roleOf(user.user_metadata && user.user_metadata.dashboard_role);
  const alert = E.alertMessage({ role, zones, rain: wx.rain, temp: wx.temp, weatherOk: true });
  const ranked = rankedLines(alert, zones, wx);
  const plans = D.adaptationPlans(alert, zones, { rain: wx.rain, temp: wx.temp });
  const action = actionFor(role, alert);
  const disclaimer = "Alerte calculée automatiquement à partir des prévisions Open-Meteo sur 24 h — modèle indicatif, non officiel. Suivez les consignes des autorités. Urgence : 198.";
  const subject = `[ALERTE MÉTÉO] ${D.ROLE_NAMES[role]} — ${alert.lv} — ${alert.h}`;
  const text = [
    disclaimer,
    `Profil destinataire : ${D.ROLE_NAMES[role]}`,
    `Prévisions : ${wx.rain} mm de pluie / 24 h, ${Math.round(wx.temp)} °C max.`,
    "",
    alert.text,
    "",
    "Zones classées du risque le plus élevé au plus faible :",
    ...ranked.map((line) => line.text),
    "",
    "Mesures d’adaptation prioritaires selon le type et le niveau de risque :",
    ...plans.flatMap((plan) => [`${plan.hazard} — ${plan.level} (${plan.zone})`, ...plan.measures.map((m) => `- ${m}`)]),
    "",
    `Action de réponse recommandée pour votre profil : ${action}`,
    "",
    "Ouvrir Climatrix :",
    url
  ].join("\n");
  const esc = D.escapeHtml;
  const html = [
    "<main style=\"font-family:Arial,sans-serif;line-height:1.55;color:#172033;max-width:680px;margin:auto\">",
    `<p style="padding:12px;background:#fde2e2;border:1px solid #ef4444"><strong>${esc(disclaimer)}</strong></p>`,
    `<p>Profil destinataire : <strong>${esc(D.ROLE_NAMES[role])}</strong></p>`,
    `<p>Prévisions : ${esc(wx.rain)} mm de pluie / 24 h, ${esc(Math.round(wx.temp))} °C max.</p>`,
    `<p>${esc(alert.text)}</p>`,
    "<h2>Zones classées du risque le plus élevé au plus faible</h2>",
    `<ol>${ranked.map((line) => `<li>${esc(line.text.replace(/^\d+\.\s*/, ""))}</li>`).join("")}</ol>`,
    "<h2>Mesures d’adaptation prioritaires</h2>",
    plans.map((plan) => `<h3>${esc(plan.hazard)} — ${esc(plan.level)} (${esc(plan.zone)})</h3><ul>${plan.measures.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>`).join(""),
    `<h2>Action de réponse recommandée pour votre profil</h2><p>${esc(action)}</p>`,
    `<p><a href="${esc(url)}">Ouvrir Climatrix</a></p>`,
    "</main>"
  ].join("");
  return { to: user.email, subject, text, html };
}

module.exports = async function monitor(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return respond(res, 405, { ok: false, code: "method_not_allowed" });
  }
  if (!process.env.CRON_SECRET || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.SITE_URL) {
    return respond(res, 503, { ok: false, code: "not_configured" });
  }
  if (!authorized(req)) return respond(res, 401, { ok: false, code: "unauthorized" });
  const dry = String((req.query && req.query.dry) || "") === "1";
  const baseUrl = process.env.SUPABASE_URL.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const db = rest(baseUrl, serviceKey);
  try {
    const zones = E.zonesFromCollection(ZONES);
    const wx = await loadWeather(process.env.LAT || "36.9569", process.env.LON || "10.1915");
    const alert = E.alertMessage({ role: "MUNICIPALITE", zones, rain: wx.rain, temp: wx.temp, weatherOk: true });
    const signature = [alert.lv, alert.h, alert.zoneId].join("|");
    const summary = { level: alert.lv, hazard: alert.h, priority: alert.zoneId, rain: wx.rain, temp: wx.temp };
    if (dry) return respond(res, 200, Object.assign({ ok: true, action: "dry-run", text: alert.text }, summary));

    const rows = await db("alert_state?id=eq." + STATE_ID + "&select=signature,level");
    const previous = Array.isArray(rows) && rows[0] ? rows[0] : null;
    const saveState = () => db("alert_state?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ id: STATE_ID, signature, level: alert.lv, hazard: alert.h, zone: alert.zoneId, rain: wx.rain, temp: wx.temp, updated_at: new Date().toISOString() })
    });
    if (!previous) {
      await saveState();
      return respond(res, 200, Object.assign({ ok: true, action: "baseline" }, summary));
    }
    if (previous.signature === signature) return respond(res, 200, Object.assign({ ok: true, action: "unchanged" }, summary));
    // A change from Normal to Normal (priority zone only) is not worth a notification.
    if (alert.lv === "Normal" && previous.level === "Normal") {
      await saveState();
      return respond(res, 200, Object.assign({ ok: true, action: "unchanged" }, summary));
    }

    const url = new URL("/", D.siteUrl());
    url.searchParams.set("open", "dashboard");
    const link = url.toString();
    let push = { sent: 0, failed: 0, configured: false };
    try {
      push = await D.sendPushNotifications(baseUrl, serviceKey, null, (subscription) => pushMessage(subscription, zones, wx, link, previous.level));
    } catch (error) {
      console.error("Weather alert push failed", error);
    }
    const email = { sent: 0, failed: 0 };
    const mailer = D.smtpConfigured() || (process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
    if (alert.lv !== "Normal" && mailer) {
      const recipients = await D.listRecipients(baseUrl, serviceKey, null, "weather_alerts_opt_in");
      for (const user of recipients) {
        try {
          await D.sendEmail(weatherEmail(user, zones, wx, link), "weather:" + signature + ":" + new Date().toISOString().slice(0, 13), user.id);
          email.sent++;
        } catch (error) {
          email.failed++;
          console.error("Weather alert email failed for user", user.id, error);
        }
      }
    }
    if (alert.lv !== "Normal") {
      const top = alert.rankedZones[0];
      await db("historique_alertes", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          date_declenchement: new Date().toISOString().slice(0, 10),
          type_risque: HISTORY_TYPE[alert.h] || alert.h,
          zone: top ? top.name : String(alert.zoneId || ""),
          niveau_alerte: alert.lv,
          pluie_mm: wx.rain,
          temperature_c: wx.temp,
          pic: alert.h === "Chaleur" ? Math.round(wx.temp) + " °C" : wx.rain + " mm / 24 h",
          interventions_effectuees: "Alerte automatique Climatrix (prévisions Open-Meteo, modèle indicatif).",
          source_label: "Climatrix — alerte automatique (Open-Meteo)",
          source_url: "https://open-meteo.com/"
        })
      }).catch((error) => console.error("History insert failed", error));
    }
    await saveState();
    return respond(res, 200, Object.assign({ ok: true, action: "sent", previous: previous.level, push, email }, summary));
  } catch (error) {
    console.error("Weather monitor failed", error);
    return respond(res, 500, { ok: false, code: "monitor_failed" });
  }
};
module.exports.internals = { pushMessage, weatherEmail, authorized };
