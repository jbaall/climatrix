const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const webPush = require("web-push");
const E = require("../engine.js");
const SELF_EMAIL_COOLDOWN_MS = 60 * 1000;
const FR_MEASURES = require("../i18n/fr.json").measures;
const ZONES = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/zones.geojson"), "utf8"));

const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const MAX_RECIPIENTS = 100;
const ROLES = new Set(["CITOYEN", "PROTECTION_CIVILE", "SOCIETE_CIVILE", "MUNICIPALITE"]);
const ROLE_NAMES = {
  CITOYEN: "Citoyen",
  PROTECTION_CIVILE: "Protection civile / police",
  SOCIETE_CIVILE: "Société civile",
  MUNICIPALITE: "Municipalité"
};
const ADAPTATION_MEASURES = {
  flood: {
    high: ["a1", "a2", "a3"],
    other: ["b1", "b2", "b3"]
  },
  heat: ["c1", "c2", "c4"]
};
const MEASURES_BY_LEVEL = {
  "Vigilance Jaune": 1,
  "Alerte Orange": 2,
  "Alerte Rouge": 3
};

function respond(res, status, body) {
  return res.status(status).json(body);
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[char]);
}
function parseBody(body) {
  if (body && typeof body === "object") return body;
  if (typeof body !== "string") throw new Error("Invalid request body");
  return JSON.parse(body);
}
function verified(user) {
  return !!(user && (user.email_confirmed_at || user.confirmed_at));
}
function siteUrl() {
  const url = new URL(process.env.SITE_URL);
  if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("SITE_URL must use HTTPS");
  return url;
}
function adaptationPlans(alert, zones, scenario) {
  const zonesById = new Map(zones.map((zone) => [zone.id, zone]));
  const plans = new Map();
  for (const ranked of alert.rankedZones) {
    const zone = zonesById.get(ranked.id);
    if (!zone) continue;
    const risk = E.score(zone, scenario.rain, scenario.temp);
    const count = MEASURES_BY_LEVEL[risk.lv];
    if (!count || plans.has(risk.h)) continue;
    const measureIds = risk.h === "Chaleur"
      ? ADAPTATION_MEASURES.heat
      : Number(zone.f) >= 4 ? ADAPTATION_MEASURES.flood.high : ADAPTATION_MEASURES.flood.other;
    plans.set(risk.h, {
      hazard: risk.h,
      level: risk.lv,
      zone: ranked.name,
      measures: measureIds.slice(0, count).map((id) => FR_MEASURES[id])
    });
  }
  return [...plans.values()];
}
function alertEmail(user, scenario, zones, dashboardUrl, isSender) {
  const metadata = user.user_metadata || {};
  const role = ROLES.has(metadata.dashboard_role) ? metadata.dashboard_role : "CITOYEN";
  const alert = E.alertMessage({ role, zones, rain: scenario.rain, temp: scenario.temp, weatherOk: true });
  const actions = E.FR_ALERT.actions[role][alert.h === "Chaleur" ? "C" : "I"];
  const action = actions[alert.lv === "Alerte Rouge" ? 1 : 0];
  const zonesById = new Map(zones.map((zone) => [zone.id, zone]));
  const ranked = alert.rankedZones.map((zone, index) => {
    const detail = zonesById.get(zone.id);
    const risk = detail && E.score(detail, scenario.rain, scenario.temp);
    const hazard = risk ? risk.h : "Inondation";
    return {
      text: `${index + 1}. ${zone.name} — ${hazard}, ${zone.level} (score ${zone.score})`,
      html: `<li><strong>${index + 1}. ${escapeHtml(zone.name)}</strong> — ${escapeHtml(hazard)}, ${escapeHtml(zone.level)} (score ${zone.score})</li>`
    };
  });
  const plans = adaptationPlans(alert, zones, scenario);
  const adaptationText = plans.length
    ? plans.flatMap((plan) => [
      `${plan.hazard} — ${plan.level} (${plan.zone})`,
      ...plan.measures.map((measure) => `- ${measure}`)
    ])
    : ["Aucune mesure d’adaptation ciblée : le risque simulé est normal."];
  const subject = `[SIMULATION] ${ROLE_NAMES[role]} — ${alert.lv} — ${alert.h}`;
  const senderNote = "Vous avez lancé cette simulation : voici le message reçu par les destinataires.";
  const text = [
    "SIMULATION D’ALERTE — ceci n’est pas une alerte réelle.",
    ...(isSender ? [senderNote] : []),
    `Profil destinataire : ${ROLE_NAMES[role]}`,
    `Scénario : ${scenario.rain} mm de pluie / 24 h, ${scenario.temp} °C.`,
    "",
    alert.text,
    "",
    "Zones classées du risque le plus élevé au plus faible :",
    ...ranked.map((zone) => zone.text),
    "",
    "Mesures d’adaptation prioritaires selon le type et le niveau de risque :",
    ...adaptationText,
    "",
    `Action de réponse recommandée pour votre profil : ${action}`,
    "",
    "Ouvrir votre compte Climatrix pour revoir ce scénario :",
    dashboardUrl
  ].join("\n");
  const zoneItems = ranked.map((zone) => zone.html).join("");
  const adaptationHtml = plans.length
    ? plans.map((plan) =>
      `<h3>${escapeHtml(plan.hazard)} — ${escapeHtml(plan.level)} (${escapeHtml(plan.zone)})</h3><ul>${plan.measures.map((measure) => `<li>${escapeHtml(measure)}</li>`).join("")}</ul>`
    ).join("")
    : "<p>Aucune mesure d’adaptation ciblée : le risque simulé est normal.</p>";
  const html = [
    "<main style=\"font-family:Arial,sans-serif;line-height:1.55;color:#172033;max-width:680px;margin:auto\">",
    "<p style=\"padding:12px;background:#fff2cc;border:1px solid #e8ba44\"><strong>SIMULATION D’ALERTE — ceci n’est pas une alerte réelle.</strong></p>",
    isSender ? `<p><em>${escapeHtml(senderNote)}</em></p>` : "",
    `<p>Profil destinataire : <strong>${escapeHtml(ROLE_NAMES[role])}</strong></p>`,
    `<p>Scénario : ${scenario.rain} mm de pluie / 24 h, ${scenario.temp} °C.</p>`,
    `<p>${escapeHtml(alert.text)}</p>`,
    "<h2>Zones classées du risque le plus élevé au plus faible</h2>",
    `<ol>${zoneItems}</ol>`,
    `<h2>Mesures d’adaptation prioritaires selon le type et le niveau de risque</h2>${adaptationHtml}`,
    `<h2>Action de réponse recommandée pour votre profil</h2><p>${escapeHtml(action)}</p>`,
    `<p><a href="${escapeHtml(dashboardUrl)}">Ouvrir votre compte Climatrix et revoir ce scénario</a></p>`,
    "</main>"
  ].join("");
  return { to: user.email, subject, text, html };
}
async function listRecipients(baseUrl, serviceKey, senderId, optInKey = "simulation_alerts_opt_in") {
  const recipients = [];
  const seen = new Set();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${baseUrl}/auth/v1/admin/users?page=${page}&per_page=${PAGE_SIZE}`;
    const response = await fetch(url, {
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey }
    });
    if (!response.ok) throw new Error("Supabase user directory returned HTTP " + response.status);
    const result = await response.json();
    const users = Array.isArray(result.users) ? result.users : [];
    for (const user of users) {
      const email = String(user.email || "").trim();
      const key = email.toLowerCase();
      if (user.id === senderId || !email || !verified(user) || !user.user_metadata ||
          user.user_metadata[optInKey] !== true || seen.has(key)) continue;
      seen.add(key);
      recipients.push(user);
      if (recipients.length > MAX_RECIPIENTS) {
        const error = new Error("Too many opted-in recipients for one simulation");
        error.code = "too_many_recipients";
        throw error;
      }
    }
    if (users.length < PAGE_SIZE) return recipients;
  }
  throw new Error("Supabase user directory exceeded the safe pagination limit");
}
let smtpTransport = null;
function smtpConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}
// Gmail (or any SMTP server) when SMTP_* is set; otherwise the Resend API.
async function sendEmail(email, scenarioId, userId) {
  if (smtpConfigured()) {
    if (!smtpTransport) {
      const port = Number(process.env.SMTP_PORT || 465);
      smtpTransport = require("nodemailer").createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      });
    }
    await smtpTransport.sendMail(Object.assign({ from: process.env.EMAIL_FROM || process.env.SMTP_USER }, email));
    return;
  }
  const idempotencyKey = crypto.createHash("sha256").update(`${scenarioId}:${userId}`).digest("hex");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey
    },
    body: JSON.stringify(Object.assign({ from: process.env.EMAIL_FROM }, email))
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Email provider returned an invalid response");
  }
  if (!response.ok) throw new Error("Email provider returned HTTP " + response.status + (result.message ? ": " + result.message : ""));
}
async function sendAll(recipients, scenario, zones, dashboardUrl, senderId) {
  const results = new Array(recipients.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(5, recipients.length) }, async () => {
    while (next < recipients.length) {
      const index = next++;
      const user = recipients[index];
      try {
        const message = alertEmail(user, scenario, zones, dashboardUrl, user.id === senderId);
        await sendEmail(message, scenario.id, user.id);
        results[index] = { ok: true };
      } catch (error) {
        console.error("Simulation email failed for recipient", user.id, error);
        results[index] = { ok: false };
      }
    }
  });
  await Promise.all(workers);
  return {
    sent: results.filter((result) => result && result.ok).length,
    failed: results.filter((result) => !result || !result.ok).length
  };
}
function pushMessage(user, scenario, zones, dashboardUrl) {
  const role = ROLES.has(user.dashboard_role) ? user.dashboard_role : "CITOYEN";
  const alert = E.alertMessage({ role, zones, rain: scenario.rain, temp: scenario.temp, weatherOk: true });
  const actions = E.FR_ALERT.actions[role][alert.h === "Chaleur" ? "C" : "I"];
  const measure = actions[alert.lv === "Alerte Rouge" ? 1 : 0];
  const ranked = alert.rankedZones.map((zone, index) =>
    `${index + 1}. ${zone.name} — ${zone.level}`
  );
  return {
    title: `[SIMULATION] ${alert.lv} — Raoued`,
    body: [
      "Ceci est une simulation, pas une alerte réelle.",
      alert.text,
      "Zones du risque le plus élevé au plus faible :",
      ...ranked,
      `Mesure recommandée : ${measure}`
    ].join("\n"),
    level: alert.lv,
    simulationId: scenario.id,
    url: dashboardUrl
  };
}
async function removeExpiredSubscription(baseUrl, serviceKey, endpoint) {
  const url = new URL(baseUrl + "/rest/v1/device_push_subscriptions");
  url.searchParams.set("endpoint", "eq." + endpoint);
  const response = await fetch(url, {
    method: "DELETE",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey
    }
  });
  if (!response.ok) throw new Error("Expired push subscription cleanup failed with HTTP " + response.status);
}
async function sendPushNotifications(baseUrl, serviceKey, senderId, buildMessage) {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey && !privateKey && !subject) return { sent: 0, failed: 0, configured: false };
  if (!publicKey || !privateKey || !subject) {
    throw new Error("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT must be configured together");
  }
  webPush.setVapidDetails(subject, publicKey, privateKey);
  const url = new URL(baseUrl + "/rest/v1/device_push_subscriptions");
  url.searchParams.set("select", "user_id,endpoint,p256dh,auth,dashboard_role");
  url.searchParams.set("limit", "501");
  const response = await fetch(url, {
    headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey }
  });
  if (!response.ok) throw new Error("Push subscription directory returned HTTP " + response.status);
  const subscriptions = await response.json();
  if (!Array.isArray(subscriptions)) throw new Error("Push subscription directory returned invalid data");
  if (subscriptions.length > 500) throw new Error("Push subscription directory exceeded the safe delivery limit");
  const targets = subscriptions.filter((subscription) =>
    subscription && subscription.user_id !== senderId &&
    typeof subscription.endpoint === "string" &&
    typeof subscription.p256dh === "string" &&
    typeof subscription.auth === "string"
  );
  const results = new Array(targets.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(5, targets.length) }, async () => {
    while (next < targets.length) {
      const index = next++;
      const subscription = targets[index];
      try {
        await webPush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth }
        }, JSON.stringify(buildMessage(subscription)), {
          TTL: 3600,
          urgency: "high"
        });
        results[index] = { ok: true };
      } catch (error) {
        console.error("Simulation push failed for user", subscription.user_id, error);
        results[index] = { ok: false };
        if (error.statusCode === 404 || error.statusCode === 410) {
          try { await removeExpiredSubscription(baseUrl, serviceKey, subscription.endpoint); }
          catch (cleanupError) { console.error("Expired push subscription cleanup failed", cleanupError); }
        }
      }
    }
  });
  await Promise.all(workers);
  return {
    sent: results.filter((result) => result && result.ok).length,
    failed: results.filter((result) => !result || !result.ok).length,
    configured: true
  };
}

module.exports = async function simulationAlert(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { ok: false, code: "method_not_allowed" });
  }
  const required = [
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SITE_URL",
    "SIMULATION_ADMIN_EMAILS"
  ];
  const mailer = smtpConfigured() || (process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
  if (!mailer || required.some((name) => !process.env[name])) {
    return respond(res, 503, { ok: false, code: "not_configured" });
  }
  const authorization = req.headers.authorization || req.headers.Authorization || "";
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!tokenMatch) return respond(res, 401, { ok: false, code: "authentication_required" });
  let scenario;
  try {
    const body = parseBody(req.body);
    scenario = {
      rain: Number(body.rain),
      temp: Number(body.temp),
      id: String(body.simulationId || "")
    };
    if (!Number.isFinite(scenario.rain) || scenario.rain < 0 || scenario.rain > 90 ||
        !Number.isFinite(scenario.temp) || scenario.temp < 22 || scenario.temp > 47 ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scenario.id)) {
      return respond(res, 400, { ok: false, code: "invalid_simulation" });
    }
  } catch {
    return respond(res, 400, { ok: false, code: "invalid_request" });
  }
  try {
    const baseUrl = process.env.SUPABASE_URL.replace(/\/+$/, "");
    const authResponse = await fetch(baseUrl + "/auth/v1/user", {
      headers: {
        apikey: process.env.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + tokenMatch[1]
      }
    });
    if (!authResponse.ok) return respond(res, 401, { ok: false, code: "authentication_required" });
    const sender = await authResponse.json();
    if (!verified(sender)) return respond(res, 403, { ok: false, code: "email_confirmation_required" });
    const allowlist = process.env.SIMULATION_ADMIN_EMAILS.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
    const isAdmin = allowlist.includes(String(sender.email || "").toLowerCase());
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!isAdmin) {
      // Any confirmed user receives the simulation e-mail for themselves only, at most once a minute.
      // The timestamp lives in app_metadata, which users cannot edit.
      const last = Date.parse((sender.app_metadata || {}).last_simulation_email || "") || 0;
      if (Date.now() - last < SELF_EMAIL_COOLDOWN_MS) return respond(res, 429, { ok: false, code: "too_soon" });
      const stamp = await fetch(baseUrl + "/auth/v1/admin/users/" + encodeURIComponent(sender.id), {
        method: "PUT",
        headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
        body: JSON.stringify({ app_metadata: { last_simulation_email: new Date().toISOString() } })
      });
      if (!stamp.ok) throw new Error("Could not record the simulation e-mail time (" + stamp.status + ")");
    }
    // The person who starts the simulation always receives the email, without needing the opt-in.
    // Admins also reach the other users who confirmed their address and opted in, and all registered devices.
    const optedIn = isAdmin ? await listRecipients(baseUrl, serviceKey, sender.id) : [];
    const senderEmail = String(sender.email || "").trim().toLowerCase();
    const recipients = [sender].concat(optedIn.filter((user) => String(user.email || "").trim().toLowerCase() !== senderEmail));
    const site = siteUrl();
    const accountUrl = new URL("/", site);
    accountUrl.searchParams.set("open", "dashboard");
    accountUrl.searchParams.set("simulation", "1");
    accountUrl.searchParams.set("rain", String(scenario.rain));
    accountUrl.searchParams.set("temp", String(scenario.temp));
    const zones = E.zonesFromCollection(ZONES);
    const delivery = await sendAll(recipients, scenario, zones, accountUrl.toString(), sender.id);
    let push = { sent: 0, failed: 0, configured: false, error: false };
    if (isAdmin) try {
      push = Object.assign(push, await sendPushNotifications(
        baseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY, sender.id,
        (subscription) => pushMessage(subscription, scenario, zones, accountUrl.toString())
      ));
    } catch (error) {
      push.error = true;
      console.error("Simulation push dispatch failed", error);
    }
    const result = {
      sent: delivery.sent,
      failed: delivery.failed,
      pushSent: push.sent,
      pushFailed: push.failed,
      pushConfigured: push.configured,
      pushError: push.error
    };
    if (delivery.failed) {
      return respond(res, 502, Object.assign({ ok: false, code: "partial_delivery" }, result));
    }
    if (!delivery.sent && !push.sent && !push.failed && !push.error) {
      return respond(res, 200, Object.assign({ ok: true, code: "no_recipients" }, result));
    }
    return respond(res, 200, Object.assign({ ok: true }, result));
  } catch (error) {
    if (error && error.code === "too_many_recipients") {
      return respond(res, 413, { ok: false, code: "too_many_recipients" });
    }
    console.error("Simulation alert endpoint failed", error);
    return respond(res, 500, { ok: false, code: "delivery_failed" });
  }
};

// Shared with api/monitor.js (automatic real-weather alerts).
module.exports.internals = {
  ROLES, ROLE_NAMES, escapeHtml, verified, siteUrl, smtpConfigured, sendEmail,
  listRecipients, sendPushNotifications, adaptationPlans
};
