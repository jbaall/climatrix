function respond(res, status, body) {
  return res.status(status).json(body);
}

function parseBody(body) {
  if (body && typeof body === "object") return body;
  if (typeof body !== "string") throw new Error("Invalid request body");
  return JSON.parse(body);
}
function verified(user) {
  return !!(user && (user.email_confirmed_at || user.confirmed_at));
}
const ROLES = new Set(["CITOYEN", "PROTECTION_CIVILE", "SOCIETE_CIVILE", "MUNICIPALITE"]);
// Browser push services only (Chrome/Edge/Opera, Firefox, Windows, Safari): the server later sends
// notifications to this URL, so arbitrary hosts are refused.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/
];

module.exports = async function pushSubscription(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { ok: false, code: "method_not_allowed" });
  }
  const { SUPABASE_URL: supabaseUrl, SUPABASE_ANON_KEY: anonKey, SUPABASE_SERVICE_ROLE_KEY: serviceKey } = process.env;
  if (!supabaseUrl || !anonKey || !serviceKey) return respond(res, 503, { ok: false, code: "not_configured" });

  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || req.headers.Authorization || "");
  if (!match) return respond(res, 401, { ok: false, code: "authentication_required" });

  let body;
  try { body = parseBody(req.body); }
  catch { return respond(res, 400, { ok: false, code: "invalid_request" }); }
  if (!body || (body.action !== "subscribe" && body.action !== "unsubscribe")) {
    return respond(res, 400, { ok: false, code: "invalid_action" });
  }

  let endpoint;
  try {
    endpoint = new URL(String(body.endpoint || ""));
    if (endpoint.protocol !== "https:" || endpoint.href.length > 2048) throw new Error("Invalid push endpoint");
    if (!PUSH_HOSTS.some((host) => host.test(endpoint.hostname))) throw new Error("Unknown push service");
  } catch {
    return respond(res, 400, { ok: false, code: "invalid_subscription" });
  }
  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  try {
    const userResponse = await fetch(baseUrl + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + match[1] }
    });
    if (!userResponse.ok) return respond(res, 401, { ok: false, code: "authentication_required" });
    const user = await userResponse.json();
    if (!verified(user)) return respond(res, 403, { ok: false, code: "email_confirmation_required" });
    const tableUrl = new URL(baseUrl + "/rest/v1/device_push_subscriptions");
    const headers = {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json"
    };

    if (body.action === "unsubscribe") {
      tableUrl.searchParams.set("endpoint", "eq." + endpoint.href);
      tableUrl.searchParams.set("user_id", "eq." + user.id);
      const response = await fetch(tableUrl, { method: "DELETE", headers });
      if (!response.ok) throw new Error("Push subscription removal failed with HTTP " + response.status);
      return respond(res, 200, { ok: true });
    }

    const keys = body.keys;
    if (!keys || typeof keys.p256dh !== "string" || typeof keys.auth !== "string" ||
        keys.p256dh.length > 200 || keys.auth.length > 200) {
      return respond(res, 400, { ok: false, code: "invalid_subscription" });
    }
    tableUrl.searchParams.set("on_conflict", "endpoint");
    headers.Prefer = "resolution=merge-duplicates,return=minimal";
    const response = await fetch(tableUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        user_id: user.id,
        dashboard_role: ROLES.has(user.user_metadata && user.user_metadata.dashboard_role)
          ? user.user_metadata.dashboard_role
          : "CITOYEN",
        endpoint: endpoint.href,
        p256dh: keys.p256dh,
        auth: keys.auth
      })
    });
    if (!response.ok) throw new Error("Push subscription save failed with HTTP " + response.status);
    return respond(res, 200, { ok: true });
  } catch (error) {
    console.error("Push subscription request failed", error);
    return respond(res, 500, { ok: false, code: "subscription_storage_failed" });
  }
};
