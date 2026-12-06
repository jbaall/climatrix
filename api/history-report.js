/* Moderated shared history.
   POST { action: "submit", report }            any confirmed user → stored as "pending"
   POST { action: "list" }                      admin → pending reports
   POST { action: "review", id, decision }      admin → "approve" copies the report into historique_alertes; "reject" discards it
   Admins are the addresses in SIMULATION_ADMIN_EMAILS. Auth: "Authorization: Bearer <Supabase access token>". */
const E = require("../engine.js");

const TYPES = new Set(["Inondation", "Îlot de Chaleur"]);
const LEVELS = new Set(["Alerte Rouge", "Alerte Orange", "Vigilance Jaune"]);
const ZONE_NAMES = new Set(E.ZBASE.map((z) => z.n));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function respond(res, status, body) {
  return res.status(status).json(body);
}
function parseBody(body) {
  if (body && typeof body === "object") return body;
  if (typeof body !== "string") throw new Error("Invalid request body");
  return JSON.parse(body);
}
function text(value, max) {
  const s = String(value == null ? "" : value).trim();
  return s.length > max ? null : s;
}
function validReport(r) {
  if (!r || typeof r !== "object") return null;
  const date = String(r.d || "");
  const today = new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < "1950-01-01") return null;
  if (!TYPES.has(r.t) || !LEVELS.has(r.l) || !ZONE_NAMES.has(r.z)) return null;
  const peak = text(r.p, 60), actions = text(r.v, 200), label = text(r.sourceLabel, 100);
  if (peak == null || actions == null || !label) return null;
  let url;
  try {
    url = new URL(String(r.sourceUrl || ""));
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.href.length > 500) return null;
  } catch {
    return null;
  }
  return {
    date_declenchement: date,
    type_risque: r.t,
    zone: r.z,
    niveau_alerte: r.l,
    pic: peak || "—",
    interventions_effectuees: actions || "—",
    source_label: label,
    source_url: url.href
  };
}

module.exports = async function historyReport(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { ok: false, code: "method_not_allowed" });
  }
  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SIMULATION_ADMIN_EMAILS } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return respond(res, 503, { ok: false, code: "not_configured" });
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || req.headers.Authorization || "");
  if (!token) return respond(res, 401, { ok: false, code: "authentication_required" });
  let body;
  try { body = parseBody(req.body); }
  catch { return respond(res, 400, { ok: false, code: "invalid_request" }); }

  const base = SUPABASE_URL.replace(/\/+$/, "");
  const service = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + SUPABASE_SERVICE_ROLE_KEY, "Content-Type": "application/json" };
  try {
    const who = await fetch(base + "/auth/v1/user", { headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token[1] } });
    if (!who.ok) return respond(res, 401, { ok: false, code: "authentication_required" });
    const user = await who.json();
    if (!(user.email_confirmed_at || user.confirmed_at)) return respond(res, 403, { ok: false, code: "email_confirmation_required" });
    const admins = String(SIMULATION_ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    const isAdmin = admins.includes(String(user.email || "").toLowerCase());

    if (body.action === "submit") {
      const row = validReport(body.report);
      if (!row) return respond(res, 400, { ok: false, code: "invalid_report" });
      const r = await fetch(base + "/rest/v1/historique_propositions", {
        method: "POST",
        headers: Object.assign({ Prefer: "return=minimal" }, service),
        body: JSON.stringify(Object.assign({ user_id: user.id, user_email: user.email, status: "pending" }, row))
      });
      if (!r.ok) throw new Error("Report insert HTTP " + r.status);
      return respond(res, 200, { ok: true, status: "pending", isAdmin });
    }

    if (!isAdmin) return respond(res, 403, { ok: false, code: "admin_only" });

    if (body.action === "list") {
      const r = await fetch(base + "/rest/v1/historique_propositions?status=eq.pending&order=created_at.asc&limit=100", { headers: service });
      if (!r.ok) throw new Error("Report list HTTP " + r.status);
      return respond(res, 200, { ok: true, isAdmin: true, reports: await r.json() });
    }

    if (body.action === "review") {
      const id = String(body.id || "");
      if (!UUID.test(id) || (body.decision !== "approve" && body.decision !== "reject")) {
        return respond(res, 400, { ok: false, code: "invalid_review" });
      }
      const found = await fetch(base + "/rest/v1/historique_propositions?id=eq." + id + "&status=eq.pending&select=*", { headers: service });
      if (!found.ok) throw new Error("Report lookup HTTP " + found.status);
      const rows = await found.json();
      if (!rows.length) return respond(res, 404, { ok: false, code: "not_found" });
      const p = rows[0];
      if (body.decision === "approve") {
        const ins = await fetch(base + "/rest/v1/historique_alertes", {
          method: "POST",
          headers: Object.assign({ Prefer: "return=minimal" }, service),
          body: JSON.stringify({
            date_declenchement: p.date_declenchement, type_risque: p.type_risque, zone: p.zone, niveau_alerte: p.niveau_alerte,
            pic: p.pic, interventions_effectuees: p.interventions_effectuees, source_label: p.source_label, source_url: p.source_url
          })
        });
        if (!ins.ok) throw new Error("History insert HTTP " + ins.status);
      }
      const upd = await fetch(base + "/rest/v1/historique_propositions?id=eq." + id, {
        method: "PATCH",
        headers: Object.assign({ Prefer: "return=minimal" }, service),
        body: JSON.stringify({ status: body.decision === "approve" ? "approved" : "rejected", reviewed_by: user.email, reviewed_at: new Date().toISOString() })
      });
      if (!upd.ok) throw new Error("Report update HTTP " + upd.status);
      return respond(res, 200, { ok: true });
    }
    return respond(res, 400, { ok: false, code: "invalid_action" });
  } catch (error) {
    console.error("History report request failed", error);
    return respond(res, 500, { ok: false, code: "history_failed" });
  }
};
module.exports.internals = { validReport };
