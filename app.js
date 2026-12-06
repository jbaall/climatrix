/* Raoued-ClimRisk — application logic (classic script, no build step). */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const sl = (ms) => new Promise((r) => setTimeout(r, ms));
const E = window.RCR_ENGINE;
const RC = ["", "#10B981", "#84CC16", "#FACC15", "#F97316", "#EF4444"];
const LC = { "Alerte Rouge": "#EF4444", "Alerte Orange": "#F97316", "Vigilance Jaune": "#FACC15", Normal: "#10B981" };
const IMR_COLORS = ["", "#dbeafe", "#bfdbfe", "#93c5fd", "#60a5fa", "#2563eb"];
const LVKEY = { "Alerte Rouge": "level.red", "Alerte Orange": "level.orange", "Vigilance Jaune": "level.yellow", Normal: "level.normal" };
const MA = { A: ["a1", "a2", "a3", "a4"], B: ["b1", "b2", "b3"], C: ["c1", "c2", "c3", "c4"], P: ["p1", "p2"] };
const I18N = {};
const CFG = window.RCR_CONFIG || {};
const RAOUED = [36.9569, 10.1915];
const TB = { s: 30.1, w: 7.4, n: 37.45, e: 11.7 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fd = (d) => String(d).slice(0, 10).split("-").reverse().join("/");
const fr = (v) => (S.lang === "fr" ? String(v).replace(".", ",") : String(v));
function toast(m) {
  const el = $("#toast");
  el.textContent = m;
  el.classList.add("on");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove("on"), 3000);
}
function t(key, vars) {
  const read = (pack) => {
    if (!pack) return undefined;
    const v = key.split(".").reduce((o, k) => (o == null ? undefined : o[k]), pack);
    return typeof v === "string" ? v : undefined;
  };
  let s = read(I18N[S.lang]);
  if (s == null && S.lang === "ar") s = read(I18N.en);
  if (s == null) s = key;
  if (vars) Object.keys(vars).forEach((k) => { s = s.split("{" + k + "}").join(String(vars[k])); });
  return s;
}
function validRole(role) { return APP_ROLES.includes(role) ? role : "CITOYEN"; }
function tf(key, vars, fallback) {
  const v = t(key, vars);
  return v === key ? (fallback == null ? key : fallback) : v;
}
const lvLabel = (lv) => (LVKEY[lv] ? t(LVKEY[lv]) : String(lv));
const rlLabel = (v) => {
  const pack = (I18N[S.lang] && I18N[S.lang].alert && I18N[S.lang].alert.rl) || E.FR_ALERT.rl;
  return pack[v] || E.FR_ALERT.rl[v] || "";
};
const bd = (text, color) => `<span class="badge" style="background:${color}">${text}</span>`;
const lvBadge = (lv) => bd(esc(lvLabel(lv)), LC[lv] || "#94a3b8");
const prioOf = (z) => (z.imr >= 4 ? "P1" : z.imr >= 3 ? "P2" : t("prio.watch"));

const Z = E.ZBASE.map((z) => Object.assign({}, z, { ll: z.ll.slice() }));
function refreshZone(z) {
  z.imr = +(0.55 * z.f + 0.45 * z.u).toFixed(2);
  z.mf = z.f >= 4 ? MA.A : z.f == 3 ? MA.B : MA.P;
  z.mu = z.u >= 4 ? MA.C : MA.P;
}
Z.forEach((z, i) => { z.i = i; z.rings = []; z.cc = [z.ll[1], z.ll[0]]; refreshZone(z); });
let H = [];
try { const j = JSON.parse(localStorage.getItem("rcr_h")); if (Array.isArray(j)) H = j; } catch (e) {}

const S = {
  lvl: "tn", l: "f", op: 0.25, sel: null, role: "CITOYEN", cz: "enk", lang: "fr", bm: "roadmap",
  rain: 0, temp: 20, tmax: null, tmaxLive: null, wind: null, dir: 290, hr: [], mapMode: "alerts",
  run: 0, live: true, ok: false, src: "", prevSig: "", alertSig: "", dstat: "", msg: "",
  simulationEmailSent: false, simulationEmailSending: false, simulationEmailAttempted: false,
  simulationEmailErrorKey: null, simulationEmailCount: 0, simulationEmailDeferred: false, simulationId: null
};
const N = { enabled: false, sound: true, lastSig: null, lastSimulationAlertId: null, audio: null, pushSubscribed: false, pushAssociated: false };
const APP_ROLES = ["CITOYEN", "PROTECTION_CIVILE", "SOCIETE_CIVILE", "MUNICIPALITE"];
let MX = null;              // active map adapter (Google or Leaflet)
let CB = null, tnM = null;  // commune bounds, national Raoued marker
let RASTER_ACTIVE = false;
const zOv = [], ovAg = [], zoneBoundaryOv = [];
const sbkOv = [];
let SEBKHA_RINGS = [];
let barChart = null, polChart = null, chartSig = "", sb = null;
let authMode = "login";
let authReady = false;

function alertTemp() { return S.live ? (S.tmax == null ? S.temp : S.tmax) : S.temp; }
function dang(z) { return E.score(z, S.rain, alertTemp()); }
function ranked() { return Z.map((z) => ({ z, g: dang(z) })).sort((a, b) => b.g.s - a.g.s || b.z.imr - a.z.imr); }
function zoneCopy(z, field) {
  const base = E.ZBASE.find((x) => x.id === z.id);
  const custom = field === "typ" ? z.typ : z.d;
  const original = base ? (field === "typ" ? base.typ : base.d) : "";
  if (custom !== original) return custom;
  return tf("zones." + z.id + "." + (field === "typ" ? "typ" : "diag"), null, custom);
}
function hazardName(h) { return h === "Chaleur" ? t("hazard.heat") : t("hazard.flood"); }
const hhmm = (d) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

/* ---------- theme ---------- */
const mqDark = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
function themeMode() { try { return localStorage.getItem("rcr_theme") || "auto"; } catch (e) { return "auto"; } }
function applyTheme() {
  const m = themeMode();
  const d = m === "dark" || (m === "auto" && mqDark && mqDark.matches);
  document.documentElement.setAttribute("data-theme", d ? "dark" : "light");
  document.documentElement.setAttribute("data-tm", m);
  chartSig = "";
  if (MX) MX.theme(isDark());
}
function isDark() { return document.documentElement.dataset.theme === "dark" || document.body.classList.contains("crisis"); }

function applyI18nStatic() {
  document.documentElement.lang = S.lang;
  document.documentElement.dir = S.lang === "ar" ? "rtl" : "ltr";
  $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $$("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
  const title = t("meta.title");
  if (title !== "meta.title") document.title = title;
}
function setPanel(el, on) {
  el.classList.toggle("on", on);
  el.inert = !on;
  el.setAttribute("aria-hidden", on ? "false" : "true");
}
function openNav() {
  setPanel($("#nav-drawer"), true);
  $("#nav-scrim").hidden = false;
  $("#nav-toggle").setAttribute("aria-expanded", "true");
  const first = $("#nav-drawer .tab");
  if (first) first.focus();
}
function closeNav() {
  if (!$("#nav-drawer").classList.contains("on")) return;
  setPanel($("#nav-drawer"), false);
  $("#nav-scrim").hidden = true;
  $("#nav-toggle").setAttribute("aria-expanded", "false");
  $("#nav-toggle").focus();
}
// Wide screens show the section tabs in the top bar; narrow screens keep them in the drawer.
const NAV_INLINE = matchMedia("(min-width: 1280px)");
function placeNav() {
  const nav = $("nav.tabs"), slot = $("#topnav");
  if (!nav || !slot) return;
  if (NAV_INLINE.matches) {
    if (nav.parentNode !== slot) { closeNav(); slot.append(nav); }
  } else if (nav.parentNode === slot) {
    $("#nav-drawer .nav-drawer-head").after(nav);
  }
}
function trapFocus(root) {
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || !root.classList.contains("on")) return;
    const nodes = [...root.querySelectorAll("button, [href], input, select, textarea, summary")].filter((el) => !el.disabled && el.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
function showAuth() {
  renderAuthMode();
  $("#auth-status").textContent = "";
  setAuthShell(false);
  if (authReady) $(authMode === "recovery" ? "#auth-password" : "#auth-email").focus();
}
function setAuthShell(allowed) {
  const app = $("#app");
  const modal = $("#auth-modal");
  document.body.classList.toggle("auth-required", !allowed);
  app.hidden = !allowed;
  app.inert = !allowed;
  app.setAttribute("aria-hidden", allowed ? "false" : "true");
  modal.classList.toggle("on", !allowed);
  modal.inert = allowed;
  modal.setAttribute("aria-hidden", allowed ? "true" : "false");
  $("#auth-form").hidden = !authReady;
}
function closeAuth(restoreFocus) {
  if (!S.session || authMode === "recovery") return;
  setAuthShell(true);
  if (restoreFocus !== false && !$("#auth-open").hidden) $("#auth-open").focus();
}
function renderAuthMode() {
  const recovering = authMode === "recovery";
  $("#auth-title").textContent = t(recovering ? "auth.recovery" : authMode === "login" ? "auth.login" : "auth.signUp");
  $("#auth-submit").textContent = t(recovering ? "auth.setPassword" : authMode === "login" ? "auth.login" : "auth.signUp");
  $("#auth-mode-toggle").textContent = t(authMode === "signup" ? "auth.haveAccount" : "auth.needAccount");
  $("#auth-mode-toggle").hidden = recovering;
  $("#auth-resend").hidden = authMode !== "login";
  $("#auth-forgot").hidden = authMode !== "login";
  $("#auth-role-wrap").hidden = authMode !== "signup";
  $("#auth-password").autocomplete = authMode === "login" ? "current-password" : "new-password";
}
function updateAuthUi() {
  const user = S.session && S.session.user;
  const allowed = !!user && authMode !== "recovery";
  setAuthShell(allowed);
  $("#auth-open").hidden = !!user;
  $("#auth-signout").hidden = !user;
  $("#auth-user").hidden = !user;
  $("#auth-user").textContent = user ? user.email || "" : "";
  $("#nav-dashboard").hidden = !user;
  if (!user && $("#v-dash").classList.contains("on")) goTab("home");
  if (user) S.role = validRole(user.user_metadata && user.user_metadata.dashboard_role);
  $("#dashboard-role").value = validRole(S.role);
  $("#dashboard-email").textContent = user ? user.email || "" : "";
  [["#dashboard-email-alerts", "simulation_alerts_opt_in"], ["#dashboard-weather-alerts", "weather_alerts_opt_in"]].forEach(([id, field]) => {
    const box = $(id);
    if (!box) return;
    box.checked = !!(user && user.user_metadata && user.user_metadata[field] === true);
    box.disabled = !user;
    $(id + "-wrap").hidden = !user;
  });
  renderAuthMode();
  const userId = user ? user.id : null;
  if (userId !== S.reviewUser) {
    S.reviewUser = userId;
    refreshReviewButton();
  }
}
function restoreSimulationFromAccountLink() {
  const params = new URLSearchParams(location.search);
  if (params.get("open") !== "dashboard" || params.get("simulation") !== "1") return false;
  const rain = Number(params.get("rain")), temp = Number(params.get("temp"));
  if (!Number.isFinite(rain) || rain < 0 || rain > 90 || !Number.isFinite(temp) || temp < 22 || temp > 47) return false;
  S.live = false;
  S.ok = true;
  S.rain = rain;
  S.temp = temp;
  S.tmax = temp;
  S.src = t("wx.sim");
  S.simulationEmailSent = true;
  S.simulationEmailAttempted = true;
  S.simulationId = null;
  sync();
  return true;
}
function renderDashboard() {
  if (!$("#v-dash")) return;
  updateAuthUi();
  const role = validRole(S.role);
  const labels = {
    CITOYEN: ["dashboard.roles.CITOYEN.title", "dashboard.roles.CITOYEN.summary"],
    PROTECTION_CIVILE: ["dashboard.roles.PROTECTION_CIVILE.title", "dashboard.roles.PROTECTION_CIVILE.summary"],
    SOCIETE_CIVILE: ["dashboard.roles.SOCIETE_CIVILE.title", "dashboard.roles.SOCIETE_CIVILE.summary"],
    MUNICIPALITE: ["dashboard.roles.MUNICIPALITE.title", "dashboard.roles.MUNICIPALITE.summary"]
  };
  const zone = Z.find((item) => item.id === S.cz) || Z[0];
  const ordered = ranked();
  const visible = role === "CITOYEN" ? ordered.filter(({ z }) => z.id === zone.id) : ordered.slice(0, 5);
  const top = visible[0] || ordered[0];
  const alertCount = (role === "CITOYEN" ? visible : ordered).filter(({ g }) => g.lv === "Alerte Rouge" || g.lv === "Alerte Orange").length;
  const built = deviceAlert();
  $("#dashboard-role").value = role;
  $("#dashboard-zone").value = zone.id;
  $("#dashboard-zone-wrap").hidden = role !== "CITOYEN";
  $("#dashboard-role-label").textContent = t("nav." + ({
    CITOYEN: "citizen", PROTECTION_CIVILE: "pc", SOCIETE_CIVILE: "civil", MUNICIPALITE: "muni"
  })[role]);
  $("#dashboard-heading").textContent = t(labels[role][0]);
  $("#dashboard-summary").textContent = t(labels[role][1]);
  $("#dashboard-current").innerHTML = S.ok
    ? `<b>${esc(lvLabel(top.g.lv))}</b><span>${esc(top.z.n)} · ${esc(hazardName(top.g.h))} · ${esc(t("drawer.score"))} ${top.g.s}</span>`
    : `<b>${esc(t("map.wxNA"))}</b><span>${esc(S.src)}</span>`;
  const areas = Z.filter((z) => z.f >= 4 || z.u >= 4);
  const metrics = {
    CITOYEN: [
      [t("dashboard.metricDanger"), S.ok ? esc(lvLabel(top.g.lv)) : esc(t("map.wxNA")), S.ok ? LC[top.g.lv] : "#94a3b8"],
      [t(S.ok ? "dashboard.metricFloodStatus" : "dashboard.metricFlood"), S.ok ? esc(lvLabel(E.layerLevel(zone, "f", S.rain, alertTemp()))) : zone.f + "/5", S.ok ? LC[E.layerLevel(zone, "f", S.rain, alertTemp())] : "#0ea5e9"],
      [t(S.ok ? "dashboard.metricHeatStatus" : "dashboard.metricHeat"), S.ok ? esc(lvLabel(E.layerLevel(zone, "u", S.rain, alertTemp()))) : zone.u + "/5", S.ok ? LC[E.layerLevel(zone, "u", S.rain, alertTemp())] : "#f97316"],
      [t("dashboard.metricRain"), S.ok ? esc(fr(S.rain)) + " mm" : "—", "#38bdf8"]
    ],
    PROTECTION_CIVILE: [
      [t("dashboard.metricAlerts"), S.ok ? String(alertCount) : "—", "#ef4444"],
      [t("dashboard.metricRoads"), fr(Z.reduce((sum, item) => sum + (item.f >= 3 ? item.km : 0), 0).toFixed(1)), "#f97316"],
      [t("dashboard.metricFacilities"), String(Z.reduce((sum, item) => sum + item.sc, 0)), "#0ea5e9"],
      [t("dashboard.metricTemperature"), S.ok ? esc(fr(Number(alertTemp()).toFixed(1))) + " °C" : "—", "#ef4444"]
    ],
    SOCIETE_CIVILE: [
      [t("dashboard.metricOutreach"), String(areas.length), "#10b981"],
      [t("dashboard.metricHousing"), Math.max(...Z.map((item) => item.res)) + "%", "#f97316"],
      [t("dashboard.metricAlerts"), S.ok ? String(alertCount) : "—", "#ef4444"],
      [t("dashboard.metricRain"), S.ok ? esc(fr(S.rain)) + " mm" : "—", "#38bdf8"]
    ],
    MUNICIPALITE: [
      [t("dashboard.metricP1"), String(Z.filter((item) => item.imr >= 4).length), "#ef4444"],
      [t("dashboard.metricFloodZones"), String(Z.filter((item) => item.f >= 4).length), "#0ea5e9"],
      [t("dashboard.metricAlerts"), S.ok ? String(alertCount) : "—", "#f97316"],
      [t("dashboard.metricRain"), S.ok ? esc(fr(S.rain)) + " mm" : "—", "#38bdf8"]
    ]
  }[role];
  $("#dashboard-data-note").textContent = t(S.dstat === "open-data" ? "dashboard.openDataNotice" : "dashboard.seedNotice");
  $("#dashboard-data-note").hidden = S.dstat === "final";
  $("#dashboard-metrics").innerHTML = metrics.map(([label, value, color]) =>
    `<div class="clay metric dmetric" style="--c:${color}"><span class="mlab">${esc(label)}</span><b class="big" style="color:${color}">${value}</b></div>`
  ).join("");
  $("#dashboard-table").innerHTML = `<thead><tr><th>${esc(t("wx.zone"))}</th><th>${esc(t(S.ok ? "dashboard.floodStatus" : "dashboard.metricFlood"))}</th><th>${esc(t(S.ok ? "dashboard.heatStatus" : "dashboard.metricHeat"))}</th><th>${esc(t("wx.level"))}</th><th>${esc(t("drawer.score"))}</th></tr></thead><tbody>${visible.map(({ z, g }) =>
    `<tr><td><button type="button" class="zl-link" data-z="${esc(z.id)}">${esc(z.n)}</button></td><td>${S.ok ? lvBadge(E.layerLevel(z, "f", S.rain, alertTemp())) : z.f + "/5"}</td><td>${S.ok ? lvBadge(E.layerLevel(z, "u", S.rain, alertTemp())) : z.u + "/5"}</td><td>${S.ok ? lvBadge(g.lv) : "—"}</td><td>${S.ok ? `<div class="sbar"><b>${g.s}</b><div class="pill"><i style="width:${Math.min(100, g.s / 20 * 100)}%;background:${LC[g.lv]}"></i></div></div>` : "—"}</td></tr>`
  ).join("") || `<tr><td class="empty" colspan="5">${esc(t("ada.none"))}</td></tr>`}</tbody>`;
  $("#dashboard-table").querySelectorAll("[data-z]").forEach((button) => { button.onclick = () => goZone(button.dataset.z); });
  $("#dashboard-actions").innerHTML = `<li>${esc(built.text)}</li>`;
}

/* =====================================================================
   MAP — one adapter interface, two engines (Google Maps / Leaflet-OSM)
   adapter: fit(bbox,pad,instant) zoom(d) base(t) theme(dark) resize()
            onMove(cb) poly(rings,handlers) html(pos,html,opts) dash(path,color)
   ===================================================================== */
const col = (z, l) => l == "f" ? RC[z.f] : l == "u" ? RC[z.u] : l == "m" ? RC[Math.max(1, Math.min(5, Math.round(z.imr)))] : ["", "#bae6fd", "#7dd3fc", "#38bdf8", "#0ea5e9", "#0369a1"][Math.min(5, Math.max(1, z.sc))];
const val = (z, l) => l == "f" ? z.f : l == "u" ? z.u : l == "m" ? z.imr : z.sc;
const layerLevel = (z, l) => E.layerLevel(z, l, S.rain, alertTemp());
const useAlertMap = () => S.ok && S.mapMode === "alerts";
// During a simulation the map colours zones by simulated risk score (dark red = highest, light green = lowest)
// and labels them with their rank. Bands follow the alert thresholds (12 red, 8 orange, 6 yellow).
const SIM_RAMP = ["#7f1d1d", "#b91c1c", "#ef4444", "#f97316", "#facc15", "#a3e635", "#bbf7d0"];
const SIM_BANDS = [20, 16, 12, 8, 6, 3, 0];
const SIM_BAND_LABELS = ["20", "16–19", "12–15", "8–11", "6–7", "3–5", "0–2"];
const simColor = (score) => SIM_RAMP[SIM_BANDS.findIndex((min) => score >= min)];
const simMapActive = () => !S.live && S.ok && S.l !== "e";
function simLayerScore(z) {
  const g = dang(z);
  return S.l === "f" ? g.fs : S.l === "u" ? g.hs : g.s;
}
function simRanks() {
  const rows = Z.map((z) => ({ z, s: simLayerScore(z), tie: S.l === "f" ? z.f : S.l === "u" ? z.u : (+z.imr || 0) }))
    .sort((a, b) => b.s - a.s || b.tie - a.tie);
  const out = {};
  rows.forEach((row, i) => {
    const prev = rows[i - 1];
    const rank = prev && prev.s === row.s && prev.tie === row.tie ? out[prev.z.id].rank : i;
    out[row.z.id] = { rank, color: simColor(row.s), level: E.level(row.s) };
  });
  return out;
}
const mapCol = (z, l) => simMapActive() ? simRanks()[z.id].color
  : useAlertMap() && l !== "e" ? LC[layerLevel(z, l)] : col(z, l);
const ll = (c) => ({ lat: c[0], lng: c[1] });
function bboxOf(pts) {
  const b = { s: 90, w: 180, n: -90, e: -180 };
  pts.forEach(([la, lo]) => { b.s = Math.min(b.s, la); b.n = Math.max(b.n, la); b.w = Math.min(b.w, lo); b.e = Math.max(b.e, lo); });
  return b;
}
function bboxCenter(pts) {
  if (!pts.length) return null;
  const b = bboxOf(pts);
  return [(b.s + b.n) / 2, (b.w + b.e) / 2];
}
const zb = (z) => bboxOf(z.rings.flat(2));
function zoneBoundaryPaths() {
  const pointKey = (p) => p[0].toFixed(7) + "," + p[1].toFixed(7);
  const edgeMap = new Map();
  Z.forEach((z) => z.rings.forEach((poly) => poly.forEach((ring) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i], b = ring[i + 1], ka = pointKey(a), kb = pointKey(b);
      const key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
      const edge = edgeMap.get(key);
      if (edge) edge.count++;
      else edgeMap.set(key, { a, b, count: 1 });
    }
  })));
  const edges = [...edgeMap.values()].filter((edge) => edge.count === 1).map((edge) => Object.assign(edge, { used: false }));
  const adjacency = new Map();
  edges.forEach((edge, i) => [edge.a, edge.b].forEach((point) => {
    const key = pointKey(point);
    if (!adjacency.has(key)) adjacency.set(key, []);
    adjacency.get(key).push(i);
  }));
  function trace(start, first) {
    const path = [];
    let current = start, index = first;
    while (index !== undefined && !edges[index].used) {
      const edge = edges[index];
      edge.used = true;
      const fromA = pointKey(edge.a) === current;
      if (!path.length) path.push(fromA ? edge.a : edge.b);
      const next = fromA ? edge.b : edge.a;
      path.push(next);
      current = pointKey(next);
      const available = (adjacency.get(current) || []).filter((i) => !edges[i].used);
      if (available.length !== 1) break;
      index = available[0];
    }
    return path;
  }
  const paths = [];
  adjacency.forEach((connected, start) => {
    if (connected.length === 2) return;
    connected.forEach((index) => { if (!edges[index].used) paths.push(trace(start, index)); });
  });
  edges.forEach((edge, i) => { if (!edge.used) paths.push(trace(pointKey(edge.a), i)); });
  return paths.filter((path) => path.length > 1);
}
const SONAR = (cls) => `<span class="sonw${cls ? " " + cls : ""}"><i></i><i class="b"></i><span></span></span>`;
function setRasterNote(state) {
  const el = $("#raster-note");
  if (!el) return;
  const copy = {
    fr: {
      loading: "Chargement de la couche raster…",
      ready: "Couche raster chargée depuis le SIG.",
      current: "Couleurs = niveau d’alerte calculé avec la météo prévue.",
      mock: "Limites terrestres OSM · emprise Sebkha issue de la carte de référence · couleurs et indicateurs provisoires.",
      missing: "Raster absent. Exportez des tuiles PNG transparentes depuis QGIS vers data/tiles/flood, heat ou multi.",
      unsupported: "Les couches raster QGIS sont disponibles avec le fond OpenStreetMap."
    },
    en: {
      loading: "Loading raster layer…",
      ready: "Raster layer loaded from GIS tiles.",
      current: "Colors show alert levels calculated from the forecast.",
      mock: "OSM land-sector boundaries · Sebkha outline from the reference map · mock colors and indicators.",
      missing: "Raster missing. Export transparent PNG tiles from QGIS to data/tiles/flood, heat, or multi.",
      unsupported: "QGIS raster overlays are available with the OpenStreetMap basemap."
    },
    ar: {
      loading: "جارٍ تحميل طبقة الراستر…",
      ready: "تم تحميل طبقة الراستر من بيانات GIS.",
      current: "الألوان تبيّن مستوى التنبيه المحسوب من توقعات الطقس.",
      mock: "حدود القطاعات البرية من OSM · محيط السبخة من الخريطة المرجعية · ألوان ومؤشرات تجريبية.",
      missing: "طبقة الراستر غير موجودة. صدّر بلاطات PNG شفافة من QGIS إلى data/tiles/flood أو heat أو multi.",
      unsupported: "طبقات الراستر متاحة مع خريطة OpenStreetMap."
    }
  };
  el.textContent = state ? copy[S.lang][state] : "";
}
function labelValue(z) {
  if (S.l === "e") return z.sc + " " + t("map.equip");
  if (simMapActive()) {
    const r = simRanks()[z.id];
    return "#" + (r.rank + 1) + " · " + lvLabel(r.level);
  }
  if (useAlertMap()) return lvLabel(layerLevel(z, S.l));
  if (S.l === "m") return "IMR " + fr(z.imr);
  return (S.l === "f" ? t("map.floodShort") : t("map.uhiShort")) + " " + val(z, S.l) + "/5";
}
function labelText(z) { return z.n + " · " + labelValue(z); }
function labelHtml(z) {
  const g = dang(z);
  const pulse = useAlertMap() && g.s >= 8 ? SONAR(g.s >= 12 ? "" : "o") : "";
  const quiet = useAlertMap() && !simMapActive() && S.l !== "e" && layerLevel(z, S.l) === "Normal";
  return `<span class="glab">${pulse}<b>${esc(z.n)}</b><small${quiet ? " class=\"q\"" : ""}>${esc(labelValue(z))}</small></span>`;
}

const DARK_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#1d2c4d" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8ec3b9" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#1a3646" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#304a7d" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0e1626" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] }
];
function googleAdapter(el, mapsLib) {
  class HM extends google.maps.OverlayView {
    constructor(p, h, o) { super(); this.p = p; this.h = h; this.o = o || {}; }
    onAdd() {
      const d = document.createElement("div");
      d.className = "mxw" + (this.o.click ? " mxc" : "");
      d.innerHTML = this.h;
      if (this.o.click) {
        d.tabIndex = 0;
        d.setAttribute("role", "button");
        if (this.o.label) d.setAttribute("aria-label", this.o.label);
        d.addEventListener("click", (e) => { e.stopPropagation(); this.o.click(); });
        d.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.o.click(); } });
      }
      this.d = d;
      this.getPanes()[this.o.click ? "overlayMouseTarget" : "overlayLayer"].appendChild(d);
    }
    draw() {
      const proj = this.getProjection();
      if (!proj || !this.d) return;
      const q = proj.fromLatLngToDivPixel(new google.maps.LatLng(this.p[0], this.p[1]));
      if (!q) return;
      this.d.style.left = q.x + "px";
      this.d.style.top = q.y + "px";
    }
    set(h) { this.h = h; if (this.d) this.d.innerHTML = h; }
    onRemove() { if (this.d) this.d.remove(); this.d = null; }
  }
  const opts = {
    center: { lat: 34.2, lng: 9.5 }, zoom: 6, minZoom: 5, mapTypeId: S.bm,
    disableDefaultUI: true, scaleControl: true, gestureHandling: "greedy", clickableIcons: false,
    restriction: { latLngBounds: { north: 38.6, south: 29, west: 6, east: 13 }, strictBounds: false }
  };
  if (CFG.GOOGLE_MAP_ID) opts.mapId = CFG.GOOGLE_MAP_ID;
  const map = new mapsLib.Map(el, opts);
  const gb = (b) => new google.maps.LatLngBounds({ lat: b.s, lng: b.w }, { lat: b.n, lng: b.e });
  let dark = null;
  return {
    kind: "google",
    fit(b, pad) { map.fitBounds(gb(b), pad || 0); },
    zoom(d) { map.setZoom(map.getZoom() + d); },
    base(type) { map.setMapTypeId(type); },
    theme(d) { if (d === dark || CFG.GOOGLE_MAP_ID) return; dark = d; map.setOptions({ styles: d ? DARK_STYLE : null }); },
    resize() { google.maps.event.trigger(map, "resize"); },
    onMove(cb) { map.addListener("mousemove", (e) => cb(e.latLng.lat(), e.latLng.lng())); },
    poly(paths, h) {
      const interactive = h.interactive !== false;
      const g = new google.maps.Polygon({ paths: paths.map((r) => r.map(ll)), strokeColor: "#000000", strokeWeight: 1.5, strokeOpacity: 1, zIndex: 1, clickable: interactive, map: null });
      if (interactive) {
        g.addListener("click", () => h.click());
        g.addListener("mouseover", (e) => h.over(e.domEvent));
        g.addListener("mousemove", (e) => h.move(e.domEvent));
        g.addListener("mouseout", () => h.out());
      }
      return {
        style(o) { g.setOptions({ fillColor: o.fill, fillOpacity: o.fo, strokeWeight: o.sw, strokeOpacity: o.so, strokeColor: o.sc, zIndex: o.z }); },
        show(on) { g.setMap(on ? map : null); }
      };
    },
    line(path, options) {
      const line = new google.maps.Polyline(Object.assign({ path: path.map(ll), clickable: false, map: null }, {
        strokeColor: options.color, strokeWeight: options.weight, strokeOpacity: options.opacity
      }));
      return { show(on) { line.setMap(on ? map : null); } };
    },
    html(pos, html, o) {
      const h = new HM(pos, html, o);
      return { show(on) { h.setMap(on ? map : null); }, set(x) { if (x !== h.h) h.set(x); } };
    },
    dash(path, color) {
      const p = new google.maps.Polyline({ path: path.map(ll), strokeOpacity: 0, icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, strokeColor: color, scale: 3 }, offset: "0", repeat: "14px" }], clickable: false, map: null });
      return { show(on) { p.setMap(on ? map : null); } };
    }
  };
}

function leafletAdapter(el) {
  const map = L.map(el, { zoomControl: false, minZoom: 5, maxZoom: 19, zoomSnap: 0.25, wheelPxPerZoomLevel: 90, maxBounds: [[27, 3], [40.5, 16]], maxBoundsViscosity: 0.6 });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  L.control.scale({ imperial: false, position: "bottomright" }).addTo(map);
  map.createPane("labels");
  map.getPane("labels").style.zIndex = 450;
  map.getPane("labels").style.pointerEvents = "none";
  const osm = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  const esri = "Tiles &copy; Esri";
  const riskUrls = Object.assign({
    f: "data/tiles/flood/{z}/{x}/{y}.png",
    u: "data/tiles/heat/{z}/{x}/{y}.png",
    m: "data/tiles/multi/{z}/{x}/{y}.png"
  }, CFG.RISK_TILE_URLS || {});
  const osmTiles = () => L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: osm });
  const TILES = {
    light: osmTiles,
    dark: osmTiles, // same tiles, darkened with a CSS filter (.dark-tiles)
    sat: () => L.layerGroup([
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: esri + " — Source: Esri, Maxar, Earthstar Geographics" }),
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19 })
    ]),
    topo: () => L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { subdomains: "abc", maxZoom: 17, attribution: osm + ', SRTM &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)' })
  };
  let cur = null, kind = "roadmap", dark = false, riskMode = "", riskOpacity = -1, riskCurrent = false, riskLayers = [], riskLoads = 0, riskEpoch = 0;
  function risk(mode, opacity, current) {
    if (riskMode === mode && riskOpacity === opacity && riskCurrent === current) return;
    riskMode = mode;
    riskOpacity = opacity;
    riskCurrent = current;
    riskEpoch++;
    const epoch = riskEpoch;
    riskLayers.forEach((layer) => map.removeLayer(layer));
    riskLayers = [];
    riskLoads = 0;
    RASTER_ACTIVE = false;
    Z.forEach(styleZ);
    const keys = mode === "m" ? ["m"] : mode === "f" || mode === "u" ? [mode] : [];
    if (current) { setRasterNote("current"); return; }
    if (!keys.length || !CFG.RISK_TILES_ENABLED) { setRasterNote("mock"); return; }
    setRasterNote("loading");
    keys.forEach((key) => {
      // Tiles exist for zoom 10–16 inside this box (tools/build_risk_raster.js); deeper zooms reuse z16.
      const layer = L.tileLayer(riskUrls[key], {
        maxZoom: 19,
        minZoom: 10,
        maxNativeZoom: 16,
        bounds: L.latLngBounds([36.874, 10.113], [36.984, 10.24]),
        opacity,
        transparent: true,
        zIndex: 350,
        attribution: "Raster de risque indicatif — données ouvertes (OSM, Copernicus DEM)"
      });
      layer.on("tileload", () => {
        if (epoch !== riskEpoch) return;
        riskLoads++;
        if (!RASTER_ACTIVE) {
          RASTER_ACTIVE = true;
          Z.forEach(styleZ);
        }
        setRasterNote("ready");
      });
      layer.addTo(map);
      riskLayers.push(layer);
    });
    setTimeout(() => {
      if (epoch === riskEpoch && riskLoads === 0) setRasterNote("missing");
    }, 1800);
  }
  function apply() {
    const key = kind === "hybrid" ? "sat" : kind === "terrain" ? "topo" : (dark ? "dark" : "light");
    el.classList.toggle("dark-tiles", key === "dark");
    if (cur && cur._k === key) return;
    if (cur && ((cur._k === "light" && key === "dark") || (cur._k === "dark" && key === "light"))) { cur._k = key; return; }
    if (cur) map.removeLayer(cur);
    cur = TILES[key]();
    cur._k = key;
    cur.addTo(map);
  }
  map.setView([34.2, 9.5], 6);
  const padOpt = (p) => (typeof p === "object" && p ? { paddingTopLeft: [p.left, p.top], paddingBottomRight: [p.right, p.bottom] } : { padding: [p || 0, p || 0] });
  const toggler = (layer) => {
    let on = false;
    return (v) => { if (v && !on) layer.addTo(map); if (!v && on) layer.remove(); on = !!v; };
  };
  return {
    kind: "osm",
    fit(b, pad, instant) {
      const bb = [[b.s, b.w], [b.n, b.e]];
      const o = Object.assign(padOpt(pad), { maxZoom: 16 });
      if (instant || !map._loaded) map.fitBounds(bb, o);
      else map.flyToBounds(bb, Object.assign(o, { duration: 0.85 }));
    },
    zoom(d) { map.setZoom(map.getZoom() + d); },
    base(type) { kind = type; apply(); },
    theme(d) { dark = !!d; apply(); },
    risk,
    resize() { map.invalidateSize(); },
    onMove(cb) { map.on("mousemove", (e) => cb(e.latlng.lat, e.latlng.lng)); },
    poly(paths, h) {
      const interactive = h.interactive !== false;
      const g = L.polygon(paths, { color: "#000", weight: 1.5, opacity: 1, fillOpacity: 0.35, fillColor: "#94a3b8", interactive });
      if (interactive) {
        g.on("click", (e) => { L.DomEvent.stop(e); h.click(); });
        g.on("mouseover", (e) => h.over(e.originalEvent));
        g.on("mousemove", (e) => h.move(e.originalEvent));
        g.on("mouseout", () => h.out());
      }
      const tog = toggler(g);
      let on = false;
      return {
        style(o) { g.setStyle({ fillColor: o.fill, fillOpacity: o.fo, weight: o.sw, opacity: o.so, color: o.sc }); if (on && o.z > 1) g.bringToFront(); },
        show(v) { tog(v); on = !!v; }
      };
    },
    line(path, options) {
      const line = L.polyline(path, { color: options.color, weight: options.weight, opacity: options.opacity, interactive: false });
      return { show: toggler(line), style(o) { line.setStyle(o); } };
    },
    html(pos, html, o) {
      o = o || {};
      const icon = () => L.divIcon({ className: "mxw" + (o.click ? " mxc" : ""), html, iconSize: null });
      const m = L.marker(pos, { icon: icon(), interactive: !!o.click, keyboard: !!o.click, title: o.label || "", alt: o.label || "", pane: o.click ? "markerPane" : "labels", zIndexOffset: o.click ? 1000 : 0 });
      if (o.click) m.on("click", () => o.click());
      const tog = toggler(m);
      return { show: tog, set(x) { if (x === html) return; html = x; m.setIcon(icon()); } };
    },
    dash(path, color) {
      const p = L.polyline(path, { color, weight: 3.5, dashArray: "8 7", interactive: false, opacity: 0.95 });
      return { show: toggler(p) };
    }
  };
}

function showTip(ev, z) {
  if (matchMedia("(hover: none)").matches) return; // touch: a tap opens the zone sheet; a hover tooltip would stay stuck
  const tip = $("#tip");
  const d = ev || {};
  const g = dang(z);
  const lv = useAlertMap() ? (S.l === "e" ? g.lv : layerLevel(z, S.l)) : null;
  const x = Math.min((d.clientX || 0) + 16, innerWidth - 230);
  const y = Math.min((d.clientY || 0) + 16, innerHeight - 90);
  tip.style.cssText = "display:block;left:" + x + "px;top:" + y + "px";
  tip.innerHTML = "<b>" + esc(z.n) + "</b><br>" + esc(t("tip.meta", { f: z.f, u: z.u })) + "<br>" +
    bd(esc(useAlertMap() ? lvLabel(lv) : S.ok ? t("map.seedValues") : t("map.wxNA")), useAlertMap() ? LC[lv] : "#94a3b8");
}
const hideTip = () => { $("#tip").style.display = "none"; };
function styleZ(z) {
  if (!z.pgs) return;
  const sel = S.sel === z.id;
  const dim = S.sel && !sel;
  const sim = simMapActive();
  const rasterMode = !sim && RASTER_ACTIVE && MX && MX.kind === "osm" && S.l !== "e";
  const o = {
    fill: mapCol(z, S.l),
    fo: sim ? (sel || z.hov ? 0.8 : dim ? 0.4 : 0.65)
      : rasterMode ? 0.02 : (sel ? Math.min(0.35, S.op * 1.2) : z.hov ? Math.min(0.3, S.op * 1.1) : S.op * (dim ? 0.55 : 1)),
    sw: sel ? 1.2 : 0.8,
    so: sel || z.hov ? 0.75 : 0.5,
    sc: sim ? "#f8fafc" : "#000000",
    z: sel || z.hov ? 3 : 1
  };
  z.pgs.forEach((g) => g.style(o));
  if (z.lab) z.lab.set(labelHtml(z));
}
async function loadSebkha() {
  const r = await fetch("data/sebkha-ariana.geojson", { cache: "no-cache" });
  if (!r.ok) throw new Error("sebkha-ariana.geojson HTTP " + r.status);
  const fc = await r.json();
  const feature = fc && Array.isArray(fc.features)
    ? fc.features.find((f) => f && f.properties && f.properties.osm_id === 49730150)
    : null;
  const rings = feature && feature.geometry && feature.geometry.type === "Polygon"
    ? feature.geometry.coordinates
    : null;
  if (!Array.isArray(rings) || !rings.length) throw new Error("Invalid Sebkha Ariana polygon");
  SEBKHA_RINGS = rings.map((ring) => {
    if (!Array.isArray(ring) || ring.length < 4) throw new Error("Invalid Sebkha Ariana ring");
    return ring.map((point) => {
      if (!Array.isArray(point) || !Number.isFinite(+point[0]) || !Number.isFinite(+point[1])) {
        throw new Error("Invalid Sebkha Ariana coordinates");
      }
      return [+point[1], +point[0]];
    });
  });
}
function drawSebkha() {
  if (!MX || !SEBKHA_RINGS.length || sbkOv.length) return;
  const area = MX.poly(SEBKHA_RINGS, { interactive: false });
  area.style({ fill: "#38bdf8", fo: 0.2, sw: 1, so: 0.7, sc: "#0284c7", z: 2 });
  sbkOv.push(area);
  sbkOv.forEach((o) => o.show(S.lvl === "rd"));
}
function buildZones() {
  if (!MX) return;
  zOv.forEach((o) => o.show(false));
  zOv.length = 0;
  zoneBoundaryOv.forEach((o) => o.show(false));
  zoneBoundaryOv.length = 0;
  Z.forEach((z) => {
    z.pgs = z.rings.map((poly) => {
      const h = MX.poly(poly, {
        click: () => pick(z.id),
        over: (ev) => { z.hov = true; styleZ(z); showTip(ev, z); },
        move: (ev) => showTip(ev, z),
        out: () => { z.hov = false; styleZ(z); hideTip(); }
      });
      zOv.push(h);
      return h;
    });
    z.lab = MX.html(z.cc, labelHtml(z), {});
    zOv.push(z.lab);
  });
  zoneBoundaryPaths().forEach((path) => zoneBoundaryOv.push(MX.line(path, { color: "#000000", weight: 3, opacity: 1 })));
  CB = bboxOf(Z.flatMap((z) => z.rings.flat(2)).concat(SEBKHA_RINGS.flat()));
  S.zr = 1;
  setView(S.lvl === "rd");
  drawMap();
}
function setView(rd) {
  if (!MX) return;
  zOv.forEach((o) => o.show(rd));
  zoneBoundaryOv.forEach((o) => o.show(rd));
  ovAg.forEach((o) => o.show(rd));
  sbkOv.forEach((o) => o.show(rd));
  if (tnM) tnM.show(!rd);
}
function fitPad() {
  const box = $("#comm");
  if (innerWidth <= 760) return { top: 20, left: 20, right: 20, bottom: Math.round(box.clientHeight * 0.62) + 16 };
  const dock = $(".dock");
  const dw = dock && !dock.classList.contains("min") ? dock.offsetWidth + 36 : 30;
  const dr = 350 + 64 + 24;
  const rtl = document.documentElement.dir === "rtl";
  return { top: 30, bottom: 30, left: rtl ? dr : dw, right: rtl ? dw : dr };
}
function homePad() {
  if (innerWidth <= 760) return 24;
  const dock = $(".dock");
  const dw = dock && !dock.classList.contains("min") ? dock.offsetWidth + 36 : 30;
  const rtl = document.documentElement.dir === "rtl";
  return { top: 30, bottom: 30, left: rtl ? 70 : dw, right: rtl ? dw : 70 };
}
function toRd() {
  if (S.lvl === "rd") return;
  S.lvl = "rd";
  $("#comm").classList.remove("tn");
  setView(true);
  if (MX && CB) MX.fit(CB, homePad());
  const h = $("#hint");
  if (h) setTimeout(() => { if (h.isConnected) h.remove(); }, 9000);
  drawMap();
}
function back() {
  S.lvl = "tn";
  S.sel = null;
  setPanel($("#drawer"), false);
  $("#comm").classList.add("tn");
  setView(false);
  Z.forEach(styleZ);
  if (MX) MX.fit(TB, 24);
}
function drawMap() {
  zlist();
  if (MX && MX.risk) MX.risk(S.l, S.op, useAlertMap() && S.l !== "e");
  else if (S.l !== "e") setRasterNote(useAlertMap() ? "current" : "unsupported");
  const top = ranked()[0];
  $("#wmini").innerHTML = S.ok
    ? "🌡 " + fr(S.temp.toFixed(0)) + " °C · 💨 " + (S.wind == null ? t("wx.nd") : S.wind + " km/h") + " · 🌧 " + fr(S.rain) + " mm<br><span class=\"mu\">" + esc(t("map.alertMax")) + " : </span>" + bd(esc(lvLabel(top.g.lv)), LC[top.g.lv])
    : "<span class=\"mu\">" + esc(t("map.wxNA")) + "</span>";
  const currentStatus = useAlertMap() && S.l !== "e";
  if (simMapActive()) {
    $("#lg").innerHTML = SIM_RAMP.map((c, i) => `<div style="background:${c};color:${i < 3 ? "#fff" : "#1f2937"}">${SIM_BAND_LABELS[i]}</div>`).join("");
    $("#lgc").textContent = t("legend.sim");
  } else {
    $("#lg").innerHTML = S.l === "e"
      ? "<div style='background:#bae6fd'>" + esc(t("map.few")) + "</div><div style='background:#38bdf8'>" + esc(t("map.mid")) + "</div><div style='background:#0369a1;color:#fff'>" + esc(t("map.many")) + "</div>"
      : currentStatus
        ? ["Normal", "Vigilance Jaune", "Alerte Orange", "Alerte Rouge"].map((level) => `<div style="background:${LC[level]}">${esc(lvLabel(level))}</div>`).join("")
        : [1, 2, 3, 4, 5].map((i) => `<div style="background:${RC[i]}">${i}</div>`).join("");
    $("#lgc").textContent = t(currentStatus ? "legend.current" : "legend." + S.l) + (currentStatus ? "" : " · " + t("map.provisional"));
  }
  if (!S.zr || !MX) return;
  const simOutline = simMapActive();
  zoneBoundaryOv.forEach((line) => { if (line.style) line.style({ color: simOutline ? "#f8fafc" : "#000000", weight: simOutline ? 2.5 : 3 }); });
  Z.forEach(styleZ);
  const on = S.lvl === "rd";
  Z.forEach((z) => { if (z.lab) z.lab.show(on); });
  ovAg.forEach((o) => o.show(false));
  ovAg.length = 0;
}
function mapShow() {
  if (!MX) return;
  MX.resize();
  if (!S.fit) { S.fit = 1; MX.fit(S.lvl === "tn" ? TB : CB, S.lvl === "tn" ? 24 : homePad(), true); }
  drawMap();
}

/* ---------- zone sheet ---------- */
function rbox(z, g) {
  const advice = !S.ok ? t("map.wxNA") : g.lv === "Normal" ? t("rolebox.ok") : (g.h === "Chaleur" ? t("rolebox.heat") : t("rolebox.flood"));
  const html = t("rolebox." + S.role, {
    prio: prioOf(z), lat: z.ll[1], lon: z.ll[0], km: z.km, sc: z.sc, res: z.res,
    water: z.u >= 4 ? t("rolebox.water") : "", low: z.f >= 4 ? t("rolebox.low") : "", advice
  });
  return `<div class="rb">${html}</div>`;
}
function dangerHtml(z, g) {
  if (!S.ok) return bd(esc(t("map.wxNA")), "#94a3b8");
  return bd(esc(lvLabel(g.lv)), LC[g.lv]) + " <b>" + esc(hazardName(g.h)) + "</b> — " + esc(t("drawer.score")) + " " + g.s +
    "<br><span class=\"mu\">" + esc(t("drawer.break", { f: z.f, cr: E.cr(S.rain), fs: g.fs, u: z.u, ct: E.ct(g.te), hs: g.hs })) + "</span>";
}
function pick(id) {
  hideTip(); // a tap on touch screens leaves the hover tooltip behind
  const hint = $("#hint");
  if (hint) hint.remove();
  const z = Z.find((x) => x.id === id);
  if (!z) return;
  if (S.lvl === "tn") toRd();
  S.sel = id;
  const g = dang(z);
  Z.forEach(styleZ);
  zlist();
  if (innerWidth <= 760) { $(".dock").classList.add("min"); $("#dtog").setAttribute("aria-expanded", "false"); }
  if (MX) MX.fit(zb(z), fitPad());
  const d = $("#drawer");
  const measures = [...new Set([...z.mf, ...z.mu])].map((idm) => `<label class="ck"><input type="checkbox"><span>${esc(t("measures." + idm))}</span></label>`).join("");
  const hz = [["drawer.floodName", z.f], ["drawer.heatName", z.u]].map(([n, v], i) =>
    `<div class="hz"><div class="hz-t"><b>${esc(t(n))}</b><span class="mu">${esc(rlLabel(v))} · ${v}/5</span></div><div class="pill"><i data-w="${v * 20}" style="background:${RC[v]};transition-delay:${i * 90}ms"></i></div></div>`).join("");
  const liveLevel = S.ok ? g.lv : null;
  d.style.setProperty("--lc", S.ok ? LC[g.lv] : "#94a3b8");
  d.innerHTML =
    `<div class="dw-h"><button type="button" class="x" aria-label="${esc(t("drawer.close"))}">×</button>` +
    `${bd(esc(S.ok ? lvLabel(liveLevel) : t("map.wxNA")), S.ok ? LC[liveLevel] : "#94a3b8")}<h2>${esc(z.n)}</h2>${bd(esc(zoneCopy(z, "typ")), "#bae6fd")}</div>` +
    `<div class="dw-b">${hz}` +
    `<div class="stats3"><div><b>${fr(z.km)}</b><span>${esc(t("drawer.routes"))} (km)</span></div><div><b>${z.sc}</b><span>${esc(t("drawer.fac"))}</span></div><div><b>${z.res}%</b><span>${esc(t("drawer.res"))}</span></div></div>` +
    `<h4>${esc(t("drawer.diag"))}</h4><p>${esc(zoneCopy(z, "diag"))}</p>` +
    `<h4>${esc(t("drawer.now"))}</h4><div class="rb" id="dng" style="margin:0">${dangerHtml(z, g)}</div><div id="rbx">${rbox(z, g)}</div>` +
    `<h4>${esc(t("drawer.adapt"))}</h4><div class="meas">${measures}</div></div>`;
  setPanel(d, true);
  d.scrollTop = 0;
  const x = d.querySelector(".x");
  if (x) { x.onclick = closeD; try { x.focus({ preventScroll: true }); } catch (e) {} }
  setTimeout(() => $$("#drawer .pill i").forEach((i) => { i.style.width = i.dataset.w + "%"; }), 40);
}
function closeD() {
  S.sel = null;
  setPanel($("#drawer"), false);
  Z.forEach(styleZ);
  zlist();
  if (MX) MX.fit(S.lvl === "tn" ? TB : CB, S.lvl === "tn" ? 24 : homePad());
}
function goTab(v) { const b = $(`.tab[data-v=${v}]`); if (v === "dash" && !S.session) { showAuth(); return; } if (b) b.click(); }
function goZone(id) { goTab("map"); pick(id); }
function pickKeep(z) {
  if (!z) return;
  const g = dang(z);
  const b = $("#dng");
  const r = $("#rbx");
  const head = $("#drawer .dw-h");
  const lv = S.ok ? g.lv : null;
  if (head) {
    const badge = head.querySelector(".badge");
    if (badge) {
      badge.textContent = S.ok ? lvLabel(lv) : t("map.wxNA");
      badge.style.background = S.ok ? LC[lv] : "#94a3b8";
    }
  }
  if (b) b.innerHTML = dangerHtml(z, g);
  if (r) r.innerHTML = rbox(z, g);
  $("#drawer").style.setProperty("--lc", S.ok ? LC[g.lv] : "#94a3b8");
}
function zlist() {
  const el = $("#zlist");
  if (!el) return;
  el.innerHTML = ranked().map(({ z, g }) => {
    const lv = useAlertMap() ? (S.l === "e" ? g.lv : layerLevel(z, S.l)) : null;
    const value = useAlertMap() ? lvLabel(lv) : S.ok ? `${z.f}/5 · ${z.u}/5` : t("map.wxNA");
    return `<button type="button" class="zrow${S.sel === z.id ? " on" : ""}" role="option" aria-selected="${S.sel === z.id}" data-z="${z.id}" title="${esc(value)}"><i class="dt" style="background:${useAlertMap() ? LC[lv] : "#94a3b8"}"></i><span style="flex:1">${esc(z.n)}</span><span class="mu">${esc(value)}</span></button>`;
  }).join("");
  el.querySelectorAll(".zrow").forEach((b) => { b.onclick = () => pick(b.dataset.z); });
}
function fillZones() {
  $("#zl").innerHTML = Z.map((z) => `<option value="${esc(z.n)}">`).join("");
  const cz = $("#cz").value || S.cz;
  $("#cz").innerHTML = Z.map((z) => `<option value="${z.id}">${esc(z.n)}</option>`).join("");
  $("#cz").value = cz;
  const dashboardZone = $("#dashboard-zone").value || S.cz;
  $("#dashboard-zone").innerHTML = Z.map((z) => `<option value="${z.id}">${esc(z.n)}</option>`).join("");
  $("#dashboard-zone").value = [...$("#dashboard-zone").options].some((o) => o.value === dashboardZone) ? dashboardZone : S.cz;
  const cur = $("#hzo").value;
  $("#hzo").innerHTML = `<option value="">${esc(t("his.zoneAll"))}</option>` + Z.map((z) => `<option>${esc(z.n)}</option>`).join("");
  $("#hzo").value = cur;
}

function applyGJ(fc) {
  let n = 0;
  try {
    const res = E.validateCollection(fc);
    res.warnings.forEach((w) => console.warn("[zones.geojson]", w));
    if (res.warnings.length) toast(res.warnings[0] + (res.warnings.length > 1 ? " (+" + (res.warnings.length - 1) + ")" : ""));
    res.updates.forEach((u) => {
      const z = Z.find((x) => x.id === u.id);
      if (!z) return;
      ["f", "u", "km", "sc", "res", "typ", "d"].forEach((k) => { if (u[k] != null) z[k] = u[k]; });
      if (u.ll) z.ll = u.ll.slice();
      if (u.polys) {
        z.rings = u.polys.map((poly) => poly.map((ring) => ring.map((q) => [q[1], q[0]])));
        z.cc = u.ll
          ? [u.ll[1], u.ll[0]]
          : bboxCenter(z.rings.flat(2));
      }
      refreshZone(z);
      n++;
    });
  } catch (e) {
    console.warn("[zones.geojson]", e);
    toast(t("toast.gjStop"));
  }
  return n;
}
function mapNotice(key) {
  const el = $("#map");
  el.innerHTML = `<div class="mapfail"><div class="clay"><h3 style="margin-top:0">${esc(t("map.failTitle"))}</h3><p>${esc(t(key))}</p></div></div>`;
}
function resetMapEl() {
  const old = $("#map");
  const n = document.createElement("div");
  n.id = "map";
  old.replaceWith(n);
  return n;
}
function loadGoogle() {
  const key = CFG.GOOGLE_MAPS_API_KEY;
  if (!key) return Promise.reject(new Error("no key"));
  if (window.google && google.maps && google.maps.importLibrary) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error("timeout")), 15000);
    window.__gmInit = () => { clearTimeout(to); resolve(); };
    const s = document.createElement("script");
    s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) + "&callback=__gmInit&language=fr&region=TN&v=weekly&loading=async";
    s.async = true;
    s.onerror = () => { clearTimeout(to); reject(new Error("load")); };
    document.head.appendChild(s);
  });
}
const RAOUED_HTML = '<div class="mkr">' + SONAR("") + '<b class="mkl">Raoued</b></div>';
function afterMapInit() {
  tnM = MX.html(RAOUED, RAOUED_HTML, { click: () => toRd(), label: "Raoued" });
  MX.onMove((la, lo) => { $("#cxy").textContent = la.toFixed(4) + " N · " + lo.toFixed(4) + " E"; });
  MX.theme(isDark());
  if (S.bm !== "roadmap") MX.base(S.bm);
  buildZones();
  drawSebkha();
  if ($("#v-map.on")) mapShow();
}
function teardownMap() {
  zOv.length = 0; ovAg.length = 0; sbkOv.forEach((o) => o.show(false)); sbkOv.length = 0;
  tnM = null; MX = null; S.zr = 0; S.fit = 0;
  Z.forEach((z) => { z.pgs = null; z.lab = null; });
}
function initOSM() {
  if (typeof L === "undefined") { mapNotice("map.loadFail"); return; }
  MX = leafletAdapter(resetMapEl());
  afterMapInit();
}
async function initGoogle() {
  const mapsLib = await google.maps.importLibrary("maps");
  MX = googleAdapter(resetMapEl(), mapsLib);
  afterMapInit();
}
window.gm_authFailure = () => {
  console.warn("Google Maps: clé refusée — bascule vers OpenStreetMap.");
  toast(t("map.authFail"));
  teardownMap();
  initOSM();
};
async function startMap() {
  const want = String(CFG.MAP_PROVIDER || "auto").toLowerCase();
  if (want !== "osm" && CFG.GOOGLE_MAPS_API_KEY) {
    try { await loadGoogle(); await initGoogle(); return; }
    catch (e) { console.warn("Google Maps indisponible, bascule OpenStreetMap", e); teardownMap(); }
  }
  initOSM();
}

/* ---------- weather ---------- */
async function loadWeather() {
  S.wlast = Date.now();
  const m = Math.max(1, CFG.REFRESH_MINUTES || 10);
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + (CFG.LAT || 36.9569) + "&longitude=" + (CFG.LON || 10.1915) +
    "&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,precipitation&forecast_days=2&timezone=Africa%2FTunis";
  const btn = $("#wref");
  if (btn) btn.disabled = true;
  try {
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), 12000);
    const r = await fetch(url, { cache: "no-store", signal: ac.signal });
    clearTimeout(to);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    const c = j.current;
    const w = E.forecastWindow(j.hourly, c.time);
    S.wind = c.wind_speed_10m;
    S.dir = c.wind_direction_10m;
    S.hrL = w.hr;
    S.base = { t: c.temperature_2m, r: w.rain };
    S.tmaxLive = w.tmax;
    S.wt = new Date();
    S.wfail = 0;
    if (S.live) {
      S.temp = c.temperature_2m;
      S.tmax = w.tmax;
      S.rain = w.rain;
      S.hr = w.hr.slice();
      S.ok = true;
      S.src = t("wx.updated", { time: hhmm(S.wt), min: m });
    }
  } catch (e) {
    S.wfail = (S.wfail || 0) + 1;
    if (S.live) {
      S.src = S.wt ? t("wx.stale", { time: hhmm(S.wt), min: m }) : t("wx.down", { min: m });
      if (!S.wt) S.ok = false;
    }
  }
  if (btn) btn.disabled = false;
  sync();
  if (S.live && S.ok) checkDeviceAlert();
}
function tunisHour() {
  try { return +new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Africa/Tunis" }).format(new Date()) % 24; }
  catch (e) { return new Date().getHours(); }
}
function spark() {
  const svg = $("#spark");
  if (!S.ok || !S.hr.length) { svg.innerHTML = `<text x="260" y="90" text-anchor="middle" font-size="13">${esc(t("wx.chartNA"))}</text>`; return; }
  const h = S.hr, n = h.length;
  const VW = Math.max(360, Math.round(svg.getBoundingClientRect().width || 520));
  svg.setAttribute("viewBox", `0 0 ${VW} 180`);
  const L0 = 40, R0 = VW - 12, T0 = 30, B0 = 150, W = R0 - L0;
  const tv = h.map((x) => x.t);
  const hi = Math.ceil(Math.max(...tv) + 1), lo = Math.floor(Math.min(...tv) - 1);
  const X = (i) => L0 + i * W / Math.max(1, n - 1);
  const Y = (v) => T0 + (hi - v) / Math.max(1, hi - lo) * (B0 - T0);
  const rmax = Math.max(2, ...h.map((x) => x.r));
  const bw = Math.max(4, W / n * 0.55);
  const h0 = tunisHour();
  let s = `<defs><linearGradient id="tga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f97316" stop-opacity=".35"/><stop offset="1" stop-color="#f97316" stop-opacity="0"/></linearGradient></defs>`;
  [hi, (hi + lo) / 2, lo].forEach((v) => { const y = Y(v); s += `<line x1="${L0}" x2="${R0}" y1="${y}" y2="${y}" stroke="currentColor" stroke-opacity=".15" stroke-dasharray="3 4"/><text x="${L0 - 6}" y="${y + 3}" text-anchor="end">${fr(Math.round(v))}°</text>`; });
  h.forEach((x, i) => { const bh = x.r / rmax * 60; if (bh > 0) s += `<rect x="${X(i) - bw / 2}" y="${B0 - bh}" width="${bw}" height="${bh}" rx="2" fill="#38bdf8" opacity=".7"/>`; });
  const pts = h.map((x, i) => X(i).toFixed(1) + "," + Y(x.t).toFixed(1));
  s += `<path d="M${X(0)},${B0}L${pts.join("L")}L${X(n - 1)},${B0}Z" fill="url(#tga)"/>`;
  s += `<polyline points="${pts.join(" ")}" fill="none" stroke="#f97316" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  const im = tv.indexOf(Math.max(...tv));
  s += `<circle cx="${X(im)}" cy="${Y(tv[im])}" r="4" fill="#f97316" stroke="#fff" stroke-width="2"/><text x="${X(im)}" y="${Y(tv[im]) - 9}" text-anchor="middle" font-weight="700" fill="#f97316">${fr(tv[im].toFixed(1))}°</text>`;
  const step = W / n > 34 ? 2 : 3;
  for (let i = 0; i < n; i += step) s += `<text x="${X(i)}" y="${B0 + 18}" text-anchor="middle">${(h0 + i) % 24}h</text>`;
  s += `<text x="${R0}" y="${B0 - 62}" text-anchor="end" fill="#0ea5e9">${fr(rmax.toFixed(1))} mm</text>`;
  s += `<g font-size="10.5"><line x1="${L0}" x2="${L0 + 16}" y1="10" y2="10" stroke="#f97316" stroke-width="2.5"/><text x="${L0 + 22}" y="13.5">${esc(t("wx.temp"))} (°C)</text><rect x="${L0 + 140}" y="5" width="10" height="10" rx="2" fill="#38bdf8"/><text x="${L0 + 156}" y="13.5">${esc(t("sim.rain"))} (mm/h)</text></g>`;
  h.forEach((x, i) => { s += `<rect x="${X(i) - W / n / 2}" y="${T0}" width="${W / n}" height="${B0 - T0}" fill="transparent"><title>${(h0 + i) % 24}h · ${fr(x.t.toFixed(1))} °C · ${fr(x.r.toFixed(1))} mm</title></rect>`; });
  svg.innerHTML = s;
}
function wx() {
  $("#gt").textContent = S.ok ? fr(S.temp.toFixed(1)) + " °C" : "—";
  $("#gw").textContent = S.wind == null ? t("wx.nd") : fr(S.wind) + " km/h";
  $("#gr").textContent = S.ok ? fr(S.rain) + " mm" : "—";
  const shownMax = S.live ? S.tmaxLive : S.tmax;
  $("#gtmax").textContent = S.ok && shownMax != null ? t("wx.tmax") + " : " + fr(Number(shownMax).toFixed(1)) + " °C" : "";
  const arrow = $("#arrow");
  if (arrow) arrow.style.transform = "rotate(" + S.dir + "deg)";
  $("#wsrc").textContent = S.src;
  if (!S.live || !S.hr.length) S.hr = Array.from({ length: 24 }, (_, i) => ({ t: S.temp - 3 + 5 * Math.sin((i - 8) / 24 * 6.28), r: i >= 14 && i < 20 ? S.rain / 6 : 0 }));
  spark();
  const top = ranked()[0];
  $("#gal").innerHTML = S.ok
    ? bd(esc(lvLabel(top.g.lv)), LC[top.g.lv]) + `<span class="mu">${esc(top.z.n)} · ${esc(hazardName(top.g.h))} · ${esc(t("drawer.score"))} ${top.g.s}</span>`
    : `<span class="mu">${esc(t("map.wxNA"))}</span>`;
  $("#atab").innerHTML = "<thead><tr><th>" + esc(t("wx.zone")) + "</th><th>" + esc(t("wx.flood")) + "</th><th>" + esc(t("wx.uhi")) + "</th><th>" + esc(t("wx.score")) + "</th><th>" + esc(t("wx.level")) + "</th></tr></thead><tbody>" +
    ranked().map(({ z, g }) =>
      `<tr><td><button type="button" class="zl-link" data-z="${z.id}">${esc(z.n)}</button></td><td>${S.ok ? `${z.f} × ${E.cr(S.rain)} = <b>${g.fs}</b>` : "—"}</td><td>${S.ok ? `${z.u} × ${E.ct(g.te)} = <b>${g.hs}</b>` : "—"}</td>` +
      `<td>${S.ok ? `<div class="sbar"><b>${g.s}</b><div class="pill"><i style="width:${Math.min(100, g.s / 20 * 100)}%;background:${LC[g.lv]}"></i></div><span class="mu">${esc(hazardName(g.h))}</span></div>` : "—"}</td><td>${S.ok ? bd(esc(lvLabel(g.lv)), LC[g.lv]) : "—"}</td></tr>`
    ).join("") + "</tbody>";
  $("#atab").querySelectorAll(".zl-link").forEach((b) => { b.onclick = () => goZone(b.dataset.z); });
}

/* ---------- alerts / phone ---------- */
function notif() {
  const built = deviceAlert();
  const rankedZones = Array.isArray(built.rankedZones) ? built.rankedZones : [];
  const rankSummary = !S.live && rankedZones.length
    ? t("device.simRankedZones", {
      zones: rankedZones.map((z) => z.name + " (" + z.score + ")").join(" → ")
    })
    : "";
  S.msg = [built.text, rankSummary].filter(Boolean).join("\n");
  S.alertSig = S.role + "|" + built.lv + "|" + built.h + "|" + built.zoneId;
  const ban = built.lv === "Alerte Orange" ? "o" : built.lv === "Vigilance Jaune" ? "y" : built.lv === "Normal" ? "n" : "";
  const html = `<div class="ban ${ban}">${esc(S.msg).replace(/\n/g, "<br>")}</div>`;
  $("#notif").innerHTML = html;
  $("#phoneinline").innerHTML = html;
  const clock = $("#phonetime");
  if (clock) clock.textContent = hhmm(new Date());
  $$("#roles button").forEach((b) => b.classList.toggle("on", b.dataset.r === S.role));
  $("#role").value = S.role;
  if ([...$("#cz").options].some((o) => o.value === S.cz)) $("#cz").value = S.cz;
  const zz = Z.find((x) => x.id === S.sel);
  if (zz && $("#drawer").classList.contains("on")) pickKeep(zz);
  popPhone(false);
}
function loadDevicePreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem("climatrix_device_notifications") || "null");
    if (saved && typeof saved === "object") {
      N.enabled = saved.enabled === true;
      N.sound = saved.sound !== false;
      N.lastSig = typeof saved.lastSig === "string" ? saved.lastSig : null;
    }
  } catch (e) { console.warn("Préférences de notifications indisponibles", e); }
}
function saveDevicePreferences() {
  try {
    localStorage.setItem("climatrix_device_notifications", JSON.stringify({
      enabled: N.enabled, sound: N.sound, lastSig: N.lastSig
    }));
  } catch (e) { console.warn("Préférences de notifications non enregistrées", e); }
}
function vapidApplicationKey(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}
async function postPushSubscription(action, subscription) {
  if (!S.session || !S.session.access_token) throw new Error("A verified signed-in account is required for push notifications");
  const payload = {
    action,
    endpoint: subscription.endpoint,
    keys: subscription.toJSON().keys
  };
  const response = await fetch(CFG.PUSH_SUBSCRIPTION_ENDPOINT || "/api/push-subscription", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + S.session.access_token
    },
    body: JSON.stringify(payload)
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error("Push subscription endpoint returned an invalid response"); }
  if (!response.ok || !result.ok) throw new Error("Push subscription endpoint returned " + (result.code || response.status));
}
async function subscribeDeviceForPush() {
  if (!S.session || !CFG.VAPID_PUBLIC_KEY || !("serviceWorker" in navigator)) return false;
  const registration = await navigator.serviceWorker.ready;
  if (!registration.pushManager) return false;
  let subscription = await registration.pushManager.getSubscription();
  const created = !subscription;
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: vapidApplicationKey(CFG.VAPID_PUBLIC_KEY)
    });
  }
  try {
    await postPushSubscription("subscribe", subscription);
    N.pushSubscribed = true;
    N.pushAssociated = true;
    updateDeviceNotificationUi();
    return true;
  } catch (error) {
    if (created) await subscription.unsubscribe();
    throw error;
  }
}
async function unsubscribeDevicePush() {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.ready;
  if (!registration.pushManager) return;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    N.pushSubscribed = false;
    N.pushAssociated = false;
    updateDeviceNotificationUi();
    return;
  }
  let removeError;
  if (S.session && S.session.access_token) {
    try { await postPushSubscription("unsubscribe", subscription); }
    catch (error) { removeError = error; }
  }
  await subscription.unsubscribe();
  N.pushSubscribed = false;
  N.pushAssociated = false;
  updateDeviceNotificationUi();
  if (removeError) throw removeError;
}
async function restorePushSubscriptionState() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    N.pushSubscribed = !!(registration.pushManager && await registration.pushManager.getSubscription());
    N.pushAssociated = false;
    updateDeviceNotificationUi();
  } catch (error) {
    N.pushAssociated = false;
    console.warn("Push subscription state unavailable", error);
    updateDeviceNotificationUi();
  }
}
function deviceAlert() {
  return E.alertMessage({
    role: S.role, zones: Z, rain: S.rain, temp: alertTemp(), weatherOk: S.ok,
    citizenId: S.cz, i18n: (I18N[S.lang] && I18N[S.lang].alert) || null
  });
}
async function dispatchSimulationEmail() {
  if (S.live || !S.simulationId || S.simulationEmailAttempted) return;
  if (!S.session || !S.session.access_token) {
    toast(t("sim.emailLoginRequired"));
    return;
  }
  const simulationId = S.simulationId;
  const scenario = { rain: S.rain, temp: S.temp, simulationId };
  S.simulationEmailAttempted = true;
  S.simulationEmailErrorKey = null;
  S.simulationEmailCount = 0;
  S.simulationEmailSending = true;
  updateSimulationEmailUi();
  try {
    const response = await fetch(CFG.SIMULATION_EMAIL_ENDPOINT || "/api/simulation-alert", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + S.session.access_token
      },
      body: JSON.stringify(scenario)
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      const currentSimulation = S.simulationId === simulationId;
      console.warn("Simulation email delivery was rejected", response.status, result.code || "");
      if (result.code === "partial_delivery") {
        if (currentSimulation) S.simulationEmailErrorKey = "sim.emailAutoFailed";
        toast(t("sim.alertDeliveryPartial", {
          email: result.sent || 0,
          emailFailed: result.failed || 0,
          push: result.pushSent || 0,
          pushFailed: result.pushFailed || 0,
          pushStatus: result.pushError
            ? t("sim.pushServiceUnavailable")
            : !result.pushConfigured
              ? t("sim.pushServiceNotConfigured")
              : ""
        }));
        return;
      }
      const key = result.code === "too_soon" ? "sim.emailTooSoon"
        : result.code === "sender_not_allowed" ? "sim.emailAdminOnly"
        : result.code === "not_configured" ? "sim.emailNotConfigured"
          : result.code === "authentication_required" || result.code === "email_confirmation_required" ? "sim.emailLoginRequired"
          : result.code === "no_recipients" ? "sim.emailNoRecipients"
            : "sim.emailSendError";
      if (currentSimulation) S.simulationEmailErrorKey = key;
      toast(t(key));
      return;
    }
    if (S.simulationId !== simulationId) {
      toast(result.sent > 0 ? t("sim.emailSent", { count: result.sent }) : t("sim.emailNoRecipients"));
      return;
    }
    S.simulationEmailSent = (result.sent || 0) > 0;
    S.simulationEmailCount = result.sent || 0;
    S.simulationEmailErrorKey = S.simulationEmailSent ? null : "sim.emailNoRecipients";
    if (result.pushError || result.pushFailed > 0) {
      toast(t("sim.emailPushPartial", {
        email: result.sent || 0, push: result.pushSent || 0, failed: result.pushFailed || 0
      }));
    } else if (result.pushSent > 0) {
      toast(t("sim.alertDeliverySent", { email: result.sent || 0, push: result.pushSent }));
    } else {
      toast(result.sent > 0 ? t("sim.emailSent", { count: result.sent }) : t("sim.emailNoRecipients"));
    }
  } catch (error) {
    if (S.simulationId === simulationId) S.simulationEmailErrorKey = "sim.emailSendError";
    console.error("Simulation email request failed", error);
    toast(t("sim.emailSendError"));
  } finally {
    if (S.simulationId === simulationId) {
      S.simulationEmailSending = false;
      updateSimulationEmailUi();
    }
  }
}
function updateSimulationEmailUi(alert) {
  const status = $("#sim-email-status");
  if (!status) return;
  status.hidden = S.live;
  if (S.live) return;
  const built = alert || deviceAlert();
  if (S.simulationEmailSending) {
    status.textContent = t("sim.emailAutoSending");
  } else if (S.simulationEmailErrorKey) {
    status.textContent = t(S.simulationEmailErrorKey);
  } else if (S.simulationEmailSent) {
    status.textContent = S.simulationEmailCount > 0
      ? t("sim.emailAutoSent", { count: S.simulationEmailCount })
      : t("sim.emailAutoPreviouslySent");
  } else if (built.lv !== "Normal") {
    status.textContent = t("sim.emailAutoWaiting");
  } else {
    status.textContent = t("sim.emailAutoInfo");
  }
}
function restoreLiveWeather() {
  S.simulationEmailSent = false;
  S.simulationEmailSending = false;
  S.simulationEmailAttempted = false;
  S.simulationEmailErrorKey = null;
  S.simulationEmailCount = 0;
  S.simulationEmailDeferred = false;
  S.simulationId = null;
  N.lastSimulationAlertId = null;
  S.live = true;
  if (S.base) {
    S.temp = S.base.t;
    S.rain = S.base.r;
    S.hr = (S.hrL || []).slice();
    S.tmax = S.tmaxLive;
    S.ok = true;
    S.src = t("wx.back");
  } else {
    S.ok = false;
    S.rain = 0;
    S.temp = 20;
    S.tmax = null;
    S.hr = [];
    S.src = t("wx.down", { min: Math.max(1, CFG.REFRESH_MINUTES || 10) });
  }
  sync();
  loadWeather();
}
function deviceAlertSignature(built) {
  return [S.role, S.role === "CITOYEN" ? S.cz : "", built.lv, built.h, built.zoneId || ""].join("|");
}
function checkSimulationDeviceAlert() {
  if (S.live || !S.simulationId || N.lastSimulationAlertId === S.simulationId) return;
  const built = deviceAlert();
  if (built.lv === "Normal") return;
  N.lastSimulationAlertId = S.simulationId;
  if (!S.simulationEmailDeferred) dispatchSimulationEmail();
  if (N.sound) {
    try { playDeviceSound(); }
    catch (error) {
      console.warn("Simulation alarm sound unavailable", error);
      toast(t("device.soundError"));
    }
  }
  if (N.enabled && "Notification" in window && Notification.permission === "granted") {
    showDeviceNotification(built, true);
  }
}
function updateDeviceNotificationUi() {
  const button = $("#device-notify-toggle");
  const sound = $("#device-notify-sound");
  const status = $("#device-notify-status");
  if (!button || !sound || !status) return;
  const supported = window.isSecureContext && "Notification" in window;
  const permission = supported ? Notification.permission : "unsupported";
  button.disabled = !supported || permission === "denied";
  button.textContent = N.enabled && permission === "granted" ? t("device.disable") : t("device.enable");
  sound.checked = N.sound;
  sound.disabled = !supported || permission !== "granted" || !N.enabled;
  sound.closest(".sound-toggle").classList.toggle("disabled", sound.disabled);
  status.textContent = !supported ? t("device.unsupported")
    : permission === "denied" ? t("device.blocked")
      : N.enabled && permission === "granted"
        ? N.pushAssociated ? t("device.pushEnabled") : t("device.localOnly")
        : t("device.off");
}
function primeDeviceAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return Promise.resolve(false);
  if (!N.audio) N.audio = new AudioContext();
  return N.audio.state === "suspended" ? N.audio.resume().then(() => true) : Promise.resolve(true);
}
function unlockDeviceAudio() {
  if (!N.sound || (N.audio && N.audio.state === "running")) return;
  primeDeviceAudio().catch((e) => console.warn("Son des notifications indisponible", e));
}
function playDeviceSound() {
  if (!N.sound) return;
  if (N.audio && N.audio.state === "running") return playDeviceTones();
  primeDeviceAudio()
    .then(() => { if (N.audio && N.audio.state === "running") playDeviceTones(); })
    .catch((e) => { console.warn("Simulation alarm sound unavailable", e); toast(t("device.soundError")); });
}
const ALARM_SECONDS = 5;
// Emergency-siren alarm: a rising/falling wail (650 → 1350 Hz, one cycle per second) for 5 seconds.
function playDeviceTones() {
  const ctx = N.audio;
  if (N.alarmNodes) N.alarmNodes.forEach((node) => { try { node.stop(); } catch (e) {} });
  const start = ctx.currentTime + 0.05;
  const end = start + ALARM_SECONDS;
  const master = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 3200;
  master.gain.setValueAtTime(0.0001, start);
  master.gain.exponentialRampToValueAtTime(0.2, start + 0.08);
  master.gain.setValueAtTime(0.2, end - 0.2);
  master.gain.exponentialRampToValueAtTime(0.0001, end);
  filter.connect(master);
  master.connect(ctx.destination);
  N.alarmNodes = [["sawtooth", 1, 0.6], ["square", 0.5, 0.25]].map(([type, ratio, level]) => {
    const oscillator = ctx.createOscillator();
    const voice = ctx.createGain();
    oscillator.type = type;
    voice.gain.value = level;
    for (let cycle = 0; cycle < ALARM_SECONDS; cycle++) {
      const at = start + cycle;
      oscillator.frequency.setValueAtTime(650 * ratio, at);
      oscillator.frequency.linearRampToValueAtTime(1350 * ratio, at + 0.5);
      oscillator.frequency.linearRampToValueAtTime(650 * ratio, at + 1);
    }
    oscillator.connect(voice);
    voice.connect(filter);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
    return oscillator;
  });
}
async function registerClimatrixServiceWorker() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  try { await navigator.serviceWorker.register("sw.js"); }
  catch (e) { console.warn("Service worker Climatrix indisponible", e); }
}
async function showDeviceNotification(built, simulation) {
  if (!N.enabled || !("Notification" in window) || Notification.permission !== "granted") return;
  let notification;
  try {
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification((simulation ? "[SIMULATION] " : "") + "Climatrix · " + lvLabel(built.lv), {
        body: simulation ? S.msg : built.text,
        icon: "assets/climatrix-mark.png",
        badge: "assets/climatrix-mark.png",
        tag: simulation ? "climatrix-simulation-alert" : "climatrix-weather-alert",
        renotify: true,
        requireInteraction: built.lv === "Alerte Rouge",
        vibrate: built.lv === "Alerte Rouge" ? [300, 100, 300, 100, 600] : [200, 100, 200],
        data: { url: "./?view=met" }
      });
    } else {
      notification = new Notification((simulation ? "[SIMULATION] " : "") + "Climatrix · " + lvLabel(built.lv), {
        body: simulation ? S.msg : built.text,
        icon: "assets/climatrix-mark.png",
        tag: simulation ? "climatrix-simulation-alert" : "climatrix-weather-alert"
      });
      notification.onclick = () => { window.focus(); goTab("met"); notification.close(); };
    }
  } catch (e) {
    console.warn("Notification système indisponible", e);
    toast(t("device.error"));
    return;
  }
  if (!simulation) {
    try { playDeviceSound(); }
    catch (e) {
      console.warn("Son des notifications indisponible", e);
      toast(t("device.soundError"));
    }
  }
}
function checkDeviceAlert() {
  if (!S.live || !S.ok) return;
  const built = deviceAlert();
  const signature = deviceAlertSignature(built);
  const previous = N.lastSig ? N.lastSig.split("|") : null;
  N.lastSig = signature;
  saveDevicePreferences();
  if (!N.enabled || !("Notification" in window) || Notification.permission !== "granted") return;
  const levels = { Normal: 0, "Vigilance Jaune": 1, "Alerte Orange": 2, "Alerte Rouge": 3 };
  const scopeMatches = previous && previous[0] === S.role && previous[1] === (S.role === "CITOYEN" ? S.cz : "");
  const escalated = built.lv !== "Normal" && (!previous || (scopeMatches && levels[built.lv] > (levels[previous[2]] || 0)));
  if (escalated) showDeviceNotification(built);
}
async function toggleDeviceNotifications() {
  if (N.enabled && Notification.permission === "granted") {
    N.enabled = false;
    saveDevicePreferences();
    updateDeviceNotificationUi();
    try { await unsubscribeDevicePush(); }
    catch (error) {
      console.error("Could not remove push subscription", error);
      toast(t("device.pushError"));
    }
    updateDeviceNotificationUi();
    return;
  }
  try {
    const permissionRequest = Notification.permission === "granted" ? Promise.resolve("granted") : Notification.requestPermission();
    if (N.sound) {
      try { await primeDeviceAudio(); }
      catch (e) { console.warn("Son des notifications indisponible", e); toast(t("device.soundError")); }
    }
    const permission = await permissionRequest;
    if (permission !== "granted") {
      N.enabled = false;
      saveDevicePreferences();
      updateDeviceNotificationUi();
      return;
    }
    N.enabled = true;
    const built = deviceAlert();
    N.lastSig = deviceAlertSignature(built);
    saveDevicePreferences();
    if (S.session && CFG.VAPID_PUBLIC_KEY) {
      try { await subscribeDeviceForPush(); }
      catch (error) {
        console.error("Push notifications could not be enabled", error);
        toast(t("device.pushError"));
      }
    }
    updateDeviceNotificationUi();
    if (S.ok && S.live && built.lv !== "Normal") showDeviceNotification(built);
  } catch (e) {
    console.warn("Activation des notifications impossible", e);
    toast(t("device.error"));
    updateDeviceNotificationUi();
  }
}
function popPhone(force) {
  const el = $("#phonefloat");
  if (!el) return;
  if (force || S.alertSig !== S.prevSig) S.phoneHidden = false;
  const open = $("#crisis").classList.contains("on") && innerWidth > 900 && !S.phoneHidden;
  el.style.display = open ? "block" : "none";
  el.setAttribute("aria-hidden", open ? "false" : "true");
  if (open && (force || S.alertSig !== S.prevSig)) {
    el.classList.remove("pop");
    void el.offsetWidth;
    el.classList.add("pop");
    S.prevSig = S.alertSig;
  }
  if (!open) S.prevSig = S.alertSig;
}
function setCrisis(on) {
  setPanel($("#crisis"), on);
  $("#crbtn").setAttribute("aria-expanded", String(on));
  popPhone(on);
}
function closeCrisisPanel() {
  setCrisis(false);
  $("#crbtn").focus();
}
// The only way out of a simulation: "Revenir au direct" or "Réinitialiser" (also stops the guided scenario).
function endSimulation() {
  S.run++;
  restoreLiveWeather();
}
function livePill() {
  const p = $("#livep");
  let st, txt;
  if (!S.live) { st = "sim"; txt = t("status.sim"); }
  else if (S.ok && S.wt && !S.wfail) { st = "live"; txt = t("status.live") + " · " + hhmm(S.wt); }
  else if (!S.wt && !S.wfail) { st = "load"; txt = t("status.loading"); }
  else { st = "off"; txt = S.wt ? t("status.live") + " · " + hhmm(S.wt) + " ⚠" : t("status.off"); }
  p.dataset.st = st;
  $("#livet").textContent = txt;
  p.title = S.src || txt;
  p.setAttribute("aria-label", S.src || txt);
}
function setNh() {
  const tb = $(".topbar");
  const simb = $("#simb");
  let h = tb.offsetHeight + 22;
  if (simb && getComputedStyle(simb).display !== "none") h += simb.offsetHeight + 12;
  document.documentElement.style.setProperty("--nh", h + "px");
}
function sync() {
  $("#rv").textContent = fr(S.rain);
  $("#tv").textContent = typeof S.temp === "number" ? fr(String(Math.round(S.temp * 10) / 10)) : S.temp;
  $("#rain").value = S.rain;
  $("#temp").value = S.temp;
  const maxS = Math.max(...Z.map((z) => dang(z).s));
  document.body.classList.toggle("crisis", maxS >= 12);
  $("#tdot").hidden = !(S.ok && maxS >= 8);
  if (MX) MX.theme(isDark());
  $("#dstat").textContent = S.dstat === "seed" ? t("footer.seed") : S.dstat === "open-data" ? t("footer.openData") : "";
  $("#simb").style.display = !S.live && S.ok ? "flex" : "none";
  setNh();
  livePill();
  if (S.lvl === "rd") drawMap();
  else zlist();
  wx();
  notif();
  hist();
  dash();
  home();
  renderDashboard();
  renderAmat();
  updateSimulationEmailUi();
  checkSimulationDeviceAlert();
}
function home() {
  const rk = ranked();
  const top = rk[0];
  const cells = [
    [Z.length, "kpi.zones"],
    [Z.filter((z) => z.f >= 4).length, "kpi.flood"],
    [Z.filter((z) => z.u >= 4).length, "kpi.uhi"],
    [S.ok ? rk.filter((x) => x.g.s >= 8).length : "—", "kpi.alert"],
    [Z.filter((z) => z.imr >= 4).length, "kpi.p1"]
  ];
  $("#kpis").innerHTML = cells.map(([v, key]) => `<div class="clay kpi card"><b>${v}</b><span class="mu">${esc(t(key))}</span></div>`).join("");
  setDataNote($("#home-data-note"));
  const st = !S.live ? t("status.sim") : S.wt ? t("home.updated", { time: hhmm(S.wt) }) : "";
  $("#now").innerHTML = `<div class="now-h"><span>${esc(t("home.now"))}</span><span>${esc(st)}</span></div>` +
    (S.ok
      ? `<div class="now-lv" style="--lc:${LC[top.g.lv]}"><i class="dotb"></i><div><b>${esc(lvLabel(top.g.lv))}</b><span class="mu">${esc(top.z.n)} · ${esc(hazardName(top.g.h))} · ${esc(t("drawer.score"))} ${top.g.s}</span></div></div>`
      : `<div class="now-lv" style="--lc:#94a3b8"><i class="dotb"></i><div><b>${esc(t("map.wxNA"))}</b><span class="mu">${esc(S.src)}</span></div></div>`) +
    `<div class="now-wx"><div><b>${S.ok ? fr(S.temp.toFixed(0)) + "°" : "—"}</b><span>${esc(t("wx.temp"))}</span></div><div><b>${S.ok ? fr(S.rain) : "—"}</b><span>mm / 24 h</span></div><div><b>${S.wind == null ? "—" : fr(Math.round(S.wind))}</b><span>km/h</span></div></div>` +
    `<div class="mu">${esc(t("home.top"))}</div><div class="now-z">` +
    rk.slice(0, 3).map(({ z, g }) => `<button type="button" data-z="${z.id}"><i class="dt" style="background:${S.ok ? LC[g.lv] : "#94a3b8"}"></i><span>${esc(z.n)}</span><span class="mu">${S.ok ? esc(lvLabel(g.lv)) : esc(t("map.wxNA"))}</span></button>`).join("") + `</div>`;
  $("#now").querySelectorAll("[data-z]").forEach((b) => { b.onclick = () => goZone(b.dataset.z); });
}

/* ---------- history ---------- */
function hist() {
  const ty = $("#hty").value, zo = $("#hzo").value, lv = $("#hlv").value, a = $("#hd1").value, b = $("#hd2").value;
  const rows = H.filter((r) => (!ty || r.t === ty) && (!zo || String(r.z).includes(zo)) && (!lv || r.l === lv) && (!a || r.d >= a) && (!b || String(r.d).slice(0, 10) <= b))
    .sort((x, y) => (y.d < x.d ? -1 : 1));
  const body = rows.length
    ? rows.map((r) => {
      let source = `<span class="mu">${esc(t("his.sourceMissing"))}</span>`;
      if (r.sourceUrl) {
        try {
          const url = new URL(r.sourceUrl);
          if (url.protocol === "https:" || url.protocol === "http:") {
            source = `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(r.sourceLabel || t("his.sourceLink"))}</a>`;
          }
        } catch (e) { console.warn("History source URL is invalid", e); }
      }
      return `<tr><td><b>${esc(fd(r.d))}</b></td><td>${esc(r.t === "Inondation" ? "🌊 " + t("his.flood") : r.t === "Îlot de Chaleur" ? "🔥 " + t("his.heat") : r.t)}</td><td>${esc(r.z)}</td><td>${esc(r.p)}</td><td>${bd(esc(lvLabel(r.l)), LC[r.l] || "#ddd")}</td><td>${esc(r.v)}</td><td>${source}</td></tr>`;
    }).join("")
    : `<tr><td colspan="7" class="empty">🗂 ${esc(t("his.empty"))}</td></tr>`;
  $("#htab").innerHTML = "<thead><tr><th>" + esc(t("his.date")) + "</th><th>" + esc(t("his.type")) + "</th><th>" + esc(t("his.zone")) + "</th><th>" + esc(t("his.peak")) + "</th><th>" + esc(t("his.level")) + "</th><th>" + esc(t("his.actions")) + "</th><th>" + esc(t("his.source")) + "</th></tr></thead><tbody>" + body + "</tbody>";
}
function closeMod() {
  $("#mod").classList.remove("on");
  $("#mod").setAttribute("aria-hidden", "true");
  if (closeMod.back && closeMod.back.focus) { try { closeMod.back.focus(); } catch (e) {} }
}
function show(build) {
  closeMod.back = document.activeElement;
  const box = $("#modc");
  box.innerHTML = "";
  build(box);
  $("#mod").classList.add("on");
  $("#mod").setAttribute("aria-hidden", "false");
  const f = box.querySelector("input, select, button");
  if (f) f.focus();
}
const el = (tag, props, kids) => { const n = document.createElement(tag); Object.assign(n, props || {}); (kids || []).forEach((k) => n.append(k)); return n; };
const field = (label, input) => el("label", {}, [label, input]);
function openReport() {
  show((box) => {
    const h = el("h3", { textContent: t("his.report") });
    const nd = el("input", { type: "date", id: "nd", required: true, max: new Date().toISOString().slice(0, 10) });
    const nt = el("select", { id: "nt" });
    [["Inondation", "his.flood"], ["Îlot de Chaleur", "his.heat"]].forEach(([v, k]) => nt.append(el("option", { value: v, textContent: t(k) })));
    const nz = el("select", { id: "nz" });
    Z.forEach((z) => nz.append(el("option", { value: z.n, textContent: z.n })));
    const nl = el("select", { id: "nl" });
    [["Alerte Rouge", "level.red"], ["Alerte Orange", "level.orange"], ["Vigilance Jaune", "level.yellow"]].forEach(([v, k]) => nl.append(el("option", { value: v, textContent: t(k) })));
    const np = el("input", { id: "np", maxLength: 60, placeholder: t("his.peakPh") });
    const nv = el("textarea", { id: "nv", maxLength: 200, rows: 3, placeholder: t("his.actionPh") });
    const nsLabel = el("input", { id: "ns-label", maxLength: 100, required: true, placeholder: t("his.sourceLabelPh") });
    const nsUrl = el("input", { id: "ns-url", type: "url", required: true, placeholder: "https://…" });
    const ns = el("button", { type: "button", className: "btn", textContent: t("his.save") });
    const nc = el("button", { type: "button", className: "btn ghost", textContent: t("fiche.close") });
    nc.onclick = closeMod;
    ns.onclick = async () => {
      const d = nd.value;
      if (!d) { toast(t("his.needDate")); nd.focus(); return; }
      let source;
      try {
        source = new URL(nsUrl.value.trim());
        if (source.protocol !== "https:" && source.protocol !== "http:") throw new Error("Unsupported source protocol");
      } catch (error) {
        toast(t("his.needSource"));
        nsUrl.focus();
        return;
      }
      if (!nsLabel.value.trim()) { toast(t("his.needSource")); nsLabel.focus(); return; }
      const rec = { d, t: nt.value, z: nz.value, p: np.value.trim() || "—", l: nl.value, v: nv.value.trim() || "—", sourceLabel: nsLabel.value.trim(), sourceUrl: source.href };
      // Logged-in users submit to the moderated shared history; local storage is only a fallback.
      if (S.session && S.session.access_token) {
        ns.disabled = true;
        try {
          const result = await historyApi({ action: "submit", report: rec });
          if (result.ok) {
            closeMod();
            toast(t("his.submitted"));
            return;
          }
          console.warn("History report was rejected", result.code);
          if (result.code === "invalid_report") { toast(t("his.submitInvalid")); return; }
        } catch (error) {
          console.warn("History report could not be submitted", error);
        } finally {
          ns.disabled = false;
        }
      }
      H.push(rec);
      try { localStorage.setItem("rcr_h", JSON.stringify(H)); }
      catch (error) {
        H.pop();
        console.error("History could not be saved locally", error);
        toast(t("his.saveError"));
        return;
      }
      closeMod();
      hist();
      toast(t("his.savedLocal"));
    };
    const form = el("div", { className: "form" }, [
      el("div", { className: "two" }, [field(t("his.date"), nd), field(t("his.type"), nt)]),
      el("div", { className: "two" }, [field(t("his.zone"), nz), field(t("his.level"), nl)]),
      field(t("his.peak"), np),
      field(t("his.actions"), nv),
      field(t("his.sourceLabel"), nsLabel),
      field(t("his.source"), nsUrl)
    ]);
    box.append(h, form, el("div", { className: "mact" }, [nc, ns]));
  });
}

/* ---------- moderated shared history ---------- */
async function historyApi(body) {
  const response = await fetch(CFG.HISTORY_ENDPOINT || "/api/history-report", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + S.session.access_token },
    body: JSON.stringify(body)
  });
  let result = {};
  try { result = await response.json(); } catch (e) { result = { ok: false, code: "invalid_response" }; }
  return Object.assign({ status: response.status }, result);
}
// Admins (server-side allowlist) see a "reports to review" button in the History view.
async function refreshReviewButton() {
  const button = $("#hreview");
  if (!button) return;
  if (!S.session || !S.session.access_token) { button.hidden = true; return; }
  try {
    const result = await historyApi({ action: "list" });
    S.pendingReports = result.ok ? result.reports || [] : [];
    button.hidden = !result.ok;
    button.textContent = t("his.review", { n: S.pendingReports.length });
  } catch (e) {
    button.hidden = true;
  }
}
function openReview() {
  show((box) => {
    const list = el("div", { className: "review-list" });
    const render = () => {
      list.replaceChildren();
      if (!S.pendingReports.length) {
        list.append(el("p", { className: "mu", textContent: t("his.reviewEmpty") }));
        return;
      }
      S.pendingReports.forEach((r) => {
        const approve = el("button", { type: "button", className: "btn", textContent: t("his.approve") });
        const reject = el("button", { type: "button", className: "btn ghost", textContent: t("his.reject") });
        const decide = async (decision) => {
          approve.disabled = reject.disabled = true;
          try {
            const result = await historyApi({ action: "review", id: r.id, decision });
            if (!result.ok) throw new Error(result.code || "review_failed");
            S.pendingReports = S.pendingReports.filter((x) => x.id !== r.id);
            toast(t(decision === "approve" ? "his.approved" : "his.rejected"));
            render();
            refreshReviewButton();
            if (decision === "approve") loadSharedHistory();
          } catch (error) {
            console.warn("Review failed", error);
            toast(t("his.reviewError"));
            approve.disabled = reject.disabled = false;
          }
        };
        approve.onclick = () => decide("approve");
        reject.onclick = () => decide("reject");
        let source = null;
        try {
          const url = new URL(r.source_url);
          if (url.protocol === "https:" || url.protocol === "http:") {
            source = el("a", { href: url.href, target: "_blank", rel: "noopener noreferrer", textContent: r.source_label || url.hostname });
          }
        } catch (e) { source = null; }
        list.append(el("div", { className: "clay card review-item" }, [
          el("b", { textContent: `${fd(r.date_declenchement)} · ${r.type_risque} · ${r.zone} · ${lvLabel(r.niveau_alerte)}` }),
          el("p", { className: "mu small", textContent: `${t("his.peak")} : ${r.pic} — ${t("his.actions")} : ${r.interventions_effectuees}` }),
          el("p", { className: "mu small", textContent: `${t("his.submittedBy")} ${r.user_email || "—"}` }),
          source ? el("p", { className: "small" }, [source]) : el("span"),
          el("div", { className: "mact" }, [reject, approve])
        ]));
      });
    };
    render();
    const close = el("button", { type: "button", className: "btn ghost", textContent: t("fiche.close") });
    close.onclick = closeMod;
    box.append(el("h3", { textContent: t("his.reviewTitle") }), list, el("div", { className: "mact" }, [close]));
  });
}

/* ---------- SDSS ---------- */
function miniSVG(dim) {
  const polygons = Z.flatMap((z) => z.rings.map((poly) => poly[0] || []));
  if (!polygons.length) return `<div class="mu">Zones GeoJSON non chargées</div>`;
  const xs = polygons.flatMap((ring) => ring.map((p) => p[1]));
  const ys = polygons.flatMap((ring) => ring.map((p) => -p[0]));
  if (!xs.length || !ys.length) return `<div class="mu">Zones GeoJSON non chargées</div>`;
  // Coordinates are in degrees: pad by a share of the extent, not by fixed units.
  const pad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.04;
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x0 + pad, h = Math.max(...ys) - y0 + pad;
  const paths = Z.map((z) => z.rings.map((poly) => {
    const ring = poly[0] || [];
    if (!ring.length) return "";
    const d = ring.map((p, i) => `${i ? "L" : "M"}${p[1].toFixed(5)},${(-p[0]).toFixed(5)}`).join("");
    return `<path class="z${dim(z) ? " dim" : ""}" d="${d}Z" fill="${col(z, "m")}"><title>${esc(z.n)} · IMR ${fr(z.imr)}</title></path>`;
  }).join("")).join("");
  const labels = Z.filter((z) => z.rings.length).map((z) => {
    const c = bboxCenter(z.rings.flat(2));
    return c ? `<text class="zl" x="${c[1]}" y="${-c[0]}" style="font-size:${Math.max(w, h) / 30}px;stroke-width:${Math.max(w, h) / 220}px">${esc(z.n)}</text>` : "";
  }).join("");
  return `<svg viewBox="${x0} ${y0} ${w} ${h}" style="--o:.85" role="img" aria-label="Zones">${paths}${labels}</svg>`;
}
function renderCharts() {
  const box = $("#charts");
  if (!box) return;
  const assetEmpty = $("#asset-empty");
  const assetHint = $("#assets-hint");
  const assets = $("#ast");
  if (S.dstat !== "final" && S.dstat !== "open-data") {
    box.hidden = true;
    assetEmpty.hidden = false;
    assetHint.hidden = true;
    assets.hidden = true;
    assets.innerHTML = "";
    if (barChart) { barChart.destroy(); barChart = null; }
    if (polChart) { polChart.destroy(); polChart = null; }
    chartSig = "";
    return;
  }
  assetEmpty.hidden = true;
  assetHint.hidden = false;
  assets.hidden = false;
  if (typeof Chart === "undefined") {
    box.hidden = true;
    const mk = [["km", "sds.routes", 15], ["sc", "sds.facilities", 5], ["res", "sds.res", 100]];
    assets.innerHTML = mk.map(([k, n, m]) => `<div class="mu" style="margin-top:8px"><b>${esc(t(n))}</b></div>` + Z.map((z) => `<div class="bar" style="margin:3px 0"><b style="font-weight:500">${esc(z.n)}</b><div class="pill" style="height:10px"><i style="width:${z[k] / m * 100}%;background:#0ea5e9"></i></div><span style="font-size:11px">${z[k]}</span></div>`).join("")).join("");
    return;
  }
  box.hidden = false;
  $("#ast").innerHTML = "";
  if (!$("#v-sds").classList.contains("on") && barChart) return;
  const cs = getComputedStyle(document.body);
  const tx = cs.getPropertyValue("--tx").trim() || "#0f2236";
  const mu = cs.getPropertyValue("--mu").trim() || "#5b6b80";
  const sig = S.lang + "|" + document.documentElement.dataset.theme + "|" + document.body.classList.contains("crisis") + "|" + tx + "|" + Z.map((z) => [z.n, z.imr, z.km, z.sc, z.res].join(":")).join(",");
  if (sig === chartSig && barChart) return;
  chartSig = sig;
  if (barChart) barChart.destroy();
  if (polChart) polChart.destroy();
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  const grid = "rgba(128,148,170,.22)";
  const labels = Z.map((z) => z.n);
  const pack = (label, raw, max, unit, color) => ({ label, data: raw.map((v) => max ? v / max * 100 : 0), rawValues: raw, unit, backgroundColor: color, borderRadius: 6, borderWidth: 0, maxBarThickness: 18 });
  barChart = new Chart($("#barCh"), {
    type: "bar",
    data: { labels, datasets: [pack(t("sds.routes"), Z.map((z) => z.km), 15, "km", "#0284c7"), pack(t("sds.facilities"), Z.map((z) => z.sc), 5, "", "#f97316"), pack(t("sds.res"), Z.map((z) => z.res), 100, "%", "#10b981")] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: tx, usePointStyle: true, boxWidth: 8 } }, tooltip: { callbacks: { label(c) { const unit = c.dataset.unit ? " " + c.dataset.unit : ""; return c.dataset.label + ": " + c.dataset.rawValues[c.dataIndex] + unit; } } } },
      scales: { x: { ticks: { color: mu, maxRotation: 40 }, grid: { display: false } }, y: { min: 0, max: 100, ticks: { color: mu }, grid: { color: grid }, title: { display: true, text: t("sds.scale"), color: mu } } }
    }
  });
  polChart = new Chart($("#polCh"), {
    type: "polarArea",
    data: { labels, datasets: [{ data: Z.map((z) => z.imr), backgroundColor: Z.map((z) => IMR_COLORS[Math.max(1, Math.min(5, Math.round(z.imr)))] + "cc"), borderColor: isDark() ? "#0f172a" : "#fff", borderWidth: 2 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: "bottom", labels: { color: tx, boxWidth: 10, usePointStyle: true } }, title: { display: true, text: t("sds.polar"), color: tx } },
      scales: { r: { min: 0, max: 5, ticks: { color: mu, backdropColor: "transparent", stepSize: 1 }, grid: { color: grid }, angleLines: { color: grid } } }
    }
  });
}
const isHidden = (z) => ($("#f1").checked && !(z.f >= 4 && z.u >= 4)) || ($("#f2").checked && z.sc < 3);
function dash() {
  const s = Z.slice().sort((a, b) => b.imr - a.imr);
  $("#imr").innerHTML = s.map((z) => `<div class="bar k" data-z="${z.id}" role="button" tabindex="0" title="${esc(z.n)}"><b>${esc(z.n)}</b><div class="pill"><i style="width:${z.imr * 20}%;background:${IMR_COLORS[Math.max(1, Math.min(5, Math.round(z.imr)))]}"></i></div><span>${fr(z.imr)}</span></div>`).join("");
  $("#imr").querySelectorAll("[data-z]").forEach((n) => {
    n.onclick = () => goZone(n.dataset.z);
    n.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goZone(n.dataset.z); } };
  });
  renderCharts();
  const ok = Z.filter((z) => !isHidden(z));
  $("#mm").innerHTML = miniSVG(isHidden);
  $("#bud").textContent = t("sds.budgetUnavailable", { n: ok.length });
}
function filteredZones() { return Z.filter((z) => !isHidden(z)).sort((a, b) => b.imr - a.imr); }
function openFiche() {
  const ok = filteredZones();
  S.fiche = [t("fiche.head"), new Date().toLocaleDateString(S.lang === "ar" ? "ar-TN" : S.lang === "en" ? "en-GB" : "fr-FR"), ""].concat(ok.map((z, i) => t("fiche.line", {
    i: i + 1, name: z.n, imr: fr(z.imr), f: z.f, u: z.u,
    actions: [...new Set([...z.mf, ...z.mu])].slice(0, 4).map((id) => t("measures." + id)).join("; "),
    prio: prioOf(z)
  }))).join("\n\n");
  show((box) => {
    const h = el("h3", { textContent: t("fiche.title") });
    const pre = el("pre", { className: "sheet", textContent: S.fiche });
    const copy = el("button", { type: "button", className: "btn", textContent: t("fiche.copy") });
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(S.fiche); toast(t("fiche.copied")); }
      catch (e) { toast(t("fiche.copyFail")); }
    };
    const print = el("button", { type: "button", className: "btn ghost", textContent: t("fiche.print") });
    print.onclick = () => { try { window.print(); } catch (e) { toast(t("fiche.printFail")); } };
    const shut = el("button", { type: "button", className: "btn ghost", textContent: t("fiche.close") });
    shut.onclick = closeMod;
    box.append(h, pre, el("div", { className: "mact" }, [shut, print, copy]));
  });
}
// "open-data" = indicators computed from open data (OSM, Copernicus DEM): shown, but labelled indicative.
function setDataNote(note) {
  if (!note) return;
  note.hidden = S.dstat === "final";
  note.dataset.i18n = S.dstat === "open-data" ? "home.openDataNotice" : "home.seedNotice";
  note.textContent = t(note.dataset.i18n);
}
function renderAmat() {
  setDataNote($("#ada-data-note"));
  const groups = [
    ["ada.f45", "A", "ada.f45p", (z) => z.f >= 4, "#ef4444", "flood-retention"],
    ["ada.f3", "B", "ada.f3p", (z) => z.f === 3, "#f97316", "permeable-paving"],
    ["ada.u45", "C", "ada.u45p", (z) => z.u >= 4, "#eab308", "urban-trees"],
    ["ada.p", "P", "ada.pp", (z) => z.mf === MA.P && z.mu === MA.P, "#10b981", "agriculture"]
  ];
  $("#amat").innerHTML = groups.map(([h, k, g, fn, c, photo]) => {
    const zs = Z.filter(fn);
    const chips = zs.length ? zs.map((z) => `<button type="button" class="chip" data-z="${z.id}">${esc(z.n)}</button>`).join("") : `<span class="mu">${esc(t("ada.none"))}</span>`;
    const alt = esc(t(h));
    const credit = esc(t("ada.imageCredit"));
    return `<div class="clay card acard" style="--c:${c}"><h4><i></i>${esc(t(h))}</h4><figure class="adapt-photo"><img src="assets/adaptation/${photo}.jpg" alt="${alt}" loading="lazy" decoding="async" width="1024" height="680"><figcaption>${credit}</figcaption></figure><p class="mu small adapt-note">${esc(t("ada.photoNote"))}</p><div class="chips">${chips}</div><ul>${MA[k].map((id) => `<li>${esc(t("measures." + id))}</li>`).join("")}</ul><div class="prio">${esc(t(g))}</div></div>`;
  }).join("");
  $("#amat").querySelectorAll("[data-z]").forEach((b) => { b.onclick = () => goZone(b.dataset.z); });
}

async function submitAuth(event) {
  event.preventDefault();
  if (!sb) {
    $("#auth-status").textContent = t("auth.configRequired");
    return;
  }
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const submit = $("#auth-submit");
  submit.disabled = true;
  $("#auth-status").textContent = "";
  try {
    const result = authMode === "signup"
      ? await sb.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: location.href,
          data: { dashboard_role: validRole($("#auth-role").value) }
        }
      })
      : authMode === "recovery"
        ? await sb.auth.updateUser({ password })
        : await sb.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    if (authMode === "recovery") {
      authMode = "login";
      $("#auth-status").textContent = t("auth.passwordChanged");
      renderAuthMode();
      updateAuthUi();
      return;
    }
    if (authMode === "signup" && !result.data.session) {
      $("#auth-status").textContent = t("auth.checkEmail");
      return;
    }
    const user = result.data.user || (result.data.session && result.data.session.user);
    if (user && !user.email_confirmed_at && !user.confirmed_at) {
      const { error } = await sb.auth.signOut();
      if (error) console.error("Unverified account sign-out failed", error);
      $("#auth-status").textContent = t("auth.confirmRequired");
      return;
    }
    $("#auth-status").textContent = t("auth.signedIn");
  } catch (error) {
    console.error("Authentication request failed", error);
    const message = String(error && error.message || "");
    $("#auth-status").textContent = /email not confirmed/i.test(message)
      ? t("auth.confirmRequired")
      : t("auth.error") + (message ? " " + message : "");
  } finally {
    submit.disabled = false;
  }
}
async function resendConfirmation() {
  const email = $("#auth-email").value.trim();
  if (!sb || !email) { $("#auth-status").textContent = t("auth.emailRequired"); return; }
  const button = $("#auth-resend");
  button.disabled = true;
  try {
    const { error } = await sb.auth.resend({ type: "signup", email, options: { emailRedirectTo: location.href } });
    if (error) throw error;
    $("#auth-status").textContent = t("auth.confirmationResent");
  } catch (error) {
    console.error("Confirmation email could not be resent", error);
    $("#auth-status").textContent = t("auth.resendError");
  } finally { button.disabled = false; }
}
async function requestPasswordReset() {
  const email = $("#auth-email").value.trim();
  if (!sb || !email) { $("#auth-status").textContent = t("auth.emailRequired"); return; }
  const button = $("#auth-forgot");
  button.disabled = true;
  try {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href });
    if (error) throw error;
    $("#auth-status").textContent = t("auth.resetSent");
  } catch (error) {
    console.error("Password reset email could not be sent", error);
    $("#auth-status").textContent = t("auth.resetError");
  } finally { button.disabled = false; }
}
async function setDashboardRole(role) {
  if (!sb || !S.session) {
    $("#dashboard-role").value = validRole(S.role);
    showAuth();
    return;
  }
  const next = validRole(role);
  try {
    const { data, error } = await sb.auth.updateUser({ data: { dashboard_role: next } });
    if (error) throw error;
    if (!data || !data.user) throw new Error("Supabase did not return the updated account");
    S.session.user = data.user;
    S.role = next;
    if (N.pushAssociated && CFG.VAPID_PUBLIC_KEY) {
      try { await subscribeDeviceForPush(); }
      catch (error) {
        console.error("Push profile could not be updated", error);
        toast(t("device.pushError"));
      }
    }
    notif();
    renderDashboard();
  } catch (error) {
    console.error("Dashboard preference could not be saved", error);
    toast(t("auth.roleSaveError"));
    renderDashboard();
  }
}
async function setSimulationEmailPreference(enabled, weather) {
  if (!sb || !S.session) {
    updateAuthUi();
    showAuth();
    return;
  }
  const checkbox = $(weather ? "#dashboard-weather-alerts" : "#dashboard-email-alerts");
  checkbox.disabled = true;
  try {
    const field = weather ? "weather_alerts_opt_in" : "simulation_alerts_opt_in";
    const { data, error } = await sb.auth.updateUser({ data: { [field]: enabled } });
    if (error) throw error;
    if (!data || !data.user) throw new Error("Supabase did not return the updated account");
    S.session.user = data.user;
    toast(t(weather
      ? (enabled ? "auth.weatherOptInSaved" : "auth.weatherOptOutSaved")
      : (enabled ? "auth.emailOptInSaved" : "auth.emailOptOutSaved")));
  } catch (error) {
    console.error("Simulation email preference could not be saved", error);
    toast(t("auth.emailPreferenceError"));
    updateAuthUi();
  } finally {
    checkbox.disabled = false;
  }
}

/* ---------- Supabase (optional shared history) ---------- */
async function initSupabase() {
  const url = CFG.SUPABASE_URL, key = CFG.SUPABASE_ANON_KEY;
  if (!url || !key) {
    $("#auth-setup").textContent = t("auth.configRequired");
    $("#auth-setup").hidden = false;
    $("#auth-form").hidden = true;
    return;
  }
  try {
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "vendor/supabase.js"; // supabase-js 2.49.1, identical to the npm package build
      s.onload = resolve;
      s.onerror = () => reject(new Error("supabase"));
      document.head.appendChild(s);
    });
  } catch (e) {
    console.error("Supabase SDK failed to load", e);
    $("#auth-setup").textContent = t("auth.loadError");
    $("#auth-setup").hidden = false;
    $("#auth-form").hidden = true;
    return;
  }
  if (!window.supabase || !window.supabase.createClient) {
    const error = new Error("Supabase SDK is missing createClient");
    console.error(error);
    $("#auth-setup").textContent = t("auth.loadError");
    $("#auth-setup").hidden = false;
    $("#auth-form").hidden = true;
    return;
  }
  try { sb = window.supabase.createClient(url, key); }
  catch (e) {
    console.error("Supabase client initialization failed", e);
    $("#auth-setup").textContent = t("auth.loadError");
    $("#auth-setup").hidden = false;
    $("#auth-form").hidden = true;
    return;
  }
  $("#auth-setup").hidden = true;
  sb.auth.onAuthStateChange((event, session) => {
    authReady = true;
    $("#auth-form").hidden = false;
    if (event === "PASSWORD_RECOVERY") {
      S.session = session;
      authMode = "recovery";
      updateAuthUi();
      showAuth();
      $("#auth-status").textContent = t("auth.chooseNewPassword");
      return;
    }
    if (session && session.user && !session.user.email_confirmed_at && !session.user.confirmed_at) {
      S.session = null;
      S.role = "CITOYEN";
      updateAuthUi();
      authMode = "login";
      showAuth();
      $("#auth-status").textContent = t("auth.confirmRequired");
      setTimeout(() => {
        sb.auth.signOut().then(({ error }) => { if (error) throw error; })
          .catch((error) => console.error("Unverified account sign-out failed", error));
      }, 0);
      return;
    }
    S.session = session;
    if (session && session.user) S.role = validRole(session.user.user_metadata && session.user.user_metadata.dashboard_role);
    else if (event === "SIGNED_OUT") {
      S.role = "CITOYEN";
      authMode = "login";
      $("#auth-status").textContent = "";
      if (!S.live) restoreLiveWeather();
    }
    updateAuthUi();
    if (!session && authReady && document.activeElement === document.body) {
      $(authMode === "recovery" ? "#auth-password" : "#auth-email").focus();
    }
    if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
      Promise.resolve().then(async () => {
        await restorePushSubscriptionState();
        if (S.session !== session) return;
        if (N.enabled && CFG.VAPID_PUBLIC_KEY && "Notification" in window && Notification.permission === "granted") {
          await subscribeDeviceForPush();
        }
        else if (N.pushSubscribed) await unsubscribeDevicePush();
      }).catch((error) => {
        console.error("Push subscription could not be restored for the signed-in account", error);
        toast(t("device.pushError"));
      });
    } else if (event === "INITIAL_SESSION" && !session) {
      Promise.resolve().then(async () => {
        await restorePushSubscriptionState();
        if (!S.session && N.pushSubscribed) await unsubscribeDevicePush();
      }).catch((error) => {
        console.error("Stale push subscription could not be removed", error);
      });
    }
    notif();
    renderDashboard();
    if (event === "SIGNED_IN") {
      closeAuth(false);
      restoreSimulationFromAccountLink();
      goTab("dash");
    } else if (event === "INITIAL_SESSION" && new URLSearchParams(location.search).get("open") === "dashboard") {
      if (session) {
        restoreSimulationFromAccountLink();
        goTab("dash");
      } else {
        authMode = "login";
        showAuth();
        $("#auth-status").textContent = t("auth.signInToViewAlert");
      }
    }
  });
  await loadSharedHistory();
}
async function loadSharedHistory() {
  if (!sb) return;
  try {
    const { data, error } = await sb.from("historique_alertes").select("*").order("date_declenchement", { ascending: false });
    if (error) {
      console.error("Shared history could not be loaded", error);
      return;
    }
    if (!data || !data.length) return;
    H = data.map((row) => ({
      d: String(row.date_declenchement).slice(0, 10),
      t: row.type_risque,
      z: row.zone,
      p: row.pic || [row.pluie_mm != null ? row.pluie_mm + " mm" : "", row.temperature_c != null ? row.temperature_c + " °C" : ""].filter(Boolean).join(" · ") || "—",
      l: row.niveau_alerte,
      v: row.interventions_effectuees || "—",
      sourceLabel: row.source_label || "",
      sourceUrl: row.source_url || ""
    }));
    hist();
  } catch (e) { console.warn(e); }
}

/* ---------- i18n ---------- */
function setLang(l) {
  S.lang = l === "en" || l === "ar" ? l : "fr";
  try { localStorage.setItem("rcr_lang", S.lang); } catch (e) {}
  $$("[data-lang-select]").forEach((select) => { select.value = S.lang; });
  applyI18nStatic();
  fillZones();
  chartSig = "";
  if (S.live && S.wt) S.src = t("wx.updated", { time: hhmm(S.wt), min: Math.max(1, CFG.REFRESH_MINUTES || 10) });
  sync();
  updateDeviceNotificationUi();
  if (S.sel && $("#drawer").classList.contains("on")) pick(S.sel);
}
async function loadI18n() {
  await Promise.all(["fr", "en", "ar"].map(async (l) => {
    try {
      const r = await fetch("i18n/" + l + ".json", { cache: "no-cache" });
      if (r.ok) I18N[l] = await r.json();
    } catch (e) { console.warn(e); }
  }));
}

/* ---------- events ---------- */
function bind() {
  trapFocus($("#nav-drawer"));
  trapFocus($("#auth-modal"));
  $("#auth-open").onclick = showAuth;
  $("#auth-close").onclick = () => closeAuth();
  $("#auth-modal").onclick = (e) => { if (e.target === $("#auth-modal")) closeAuth(); };
  $("#auth-modal").addEventListener("keydown", (e) => { if (e.key === "Escape") closeAuth(); });
  $("#auth-mode-toggle").onclick = () => {
    authMode = authMode === "login" ? "signup" : "login";
    renderAuthMode();
    $("#auth-status").textContent = "";
  };
  $("#auth-form").onsubmit = submitAuth;
  $("#auth-resend").onclick = resendConfirmation;
  $("#auth-forgot").onclick = requestPasswordReset;
  $("#auth-signout").onclick = async () => {
    if (!sb) return;
    try {
      try { await unsubscribeDevicePush(); }
      catch (error) {
        console.error("Could not remove push subscription before sign-out", error);
        toast(t("device.pushError"));
      }
      const { error } = await sb.auth.signOut();
      if (error) throw error;
    } catch (error) {
      console.error("Sign out failed", error);
      toast(t("auth.signOutError"));
    }
  };
  $("#dashboard-role").onchange = (e) => { setDashboardRole(e.target.value); };
  $("#dashboard-email-alerts").onchange = (e) => { setSimulationEmailPreference(e.target.checked, false); };
  $("#dashboard-weather-alerts").onchange = (e) => { setSimulationEmailPreference(e.target.checked, true); };
  $("#dashboard-zone").onchange = (e) => { S.cz = e.target.value; notif(); renderDashboard(); };
  placeNav();
  NAV_INLINE.addEventListener("change", placeNav);
  $("#nav-toggle").onclick = openNav;
  $("#nav-close").onclick = closeNav;
  $("#nav-scrim").onclick = closeNav;
  $("#nav-drawer").addEventListener("keydown", (e) => { if (e.key === "Escape") closeNav(); });
  $$(".tab").forEach((b) => b.onclick = () => {
    if (b.dataset.v === "dash" && !S.session) { showAuth(); return; }
    $$(".tab").forEach((x) => { x.classList.toggle("on", x === b); if (x === b) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    $$(".view").forEach((v) => v.classList.toggle("on", v.id === "v-" + b.dataset.v));
    closeNav();
    hideTip();
    if (b.dataset.v === "map") requestAnimationFrame(mapShow);
    if (b.dataset.v === "sds") { chartSig = ""; requestAnimationFrame(renderCharts); }
    if (b.dataset.v === "met") requestAnimationFrame(spark);
    if (b.dataset.v !== "map") window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#brand").onclick = () => goTab("home");
  $("#device-notify-toggle").onclick = toggleDeviceNotifications;
  // Browsers only start audio after a user gesture: unlock it on any interaction
  // so the simulation alarm can play after a page reload.
  ["pointerdown", "keydown", "touchstart"].forEach((type) =>
    document.addEventListener(type, unlockDeviceAudio, { capture: true, passive: true }));
  $("#device-notify-sound").onchange = async (e) => {
    N.sound = e.target.checked;
    saveDevicePreferences();
    if (N.sound) {
      try { await primeDeviceAudio(); }
      catch (x) { console.warn("Son des notifications indisponible", x); toast(t("device.soundError")); }
    }
  };
  $$("[data-go]").forEach((b) => { b.onclick = () => goTab(b.dataset.go); });
  $("#layers").onclick = (e) => {
    const b = e.target.closest("[data-l]");
    if (!b) return;
    S.l = b.dataset.l;
    $$("#layers button").forEach((x) => x.classList.toggle("on", x === b));
    drawMap();
  };
  $("#map-modes").onclick = (e) => {
    const b = e.target.closest("[data-mapmode]");
    if (!b) return;
    S.mapMode = b.dataset.mapmode;
    $$("#map-modes button").forEach((button) => button.classList.toggle("on", button === b));
    drawMap();
  };
  $("#bases").onclick = (e) => {
    const b = e.target.closest("[data-b]");
    if (!b) return;
    S.bm = b.dataset.b;
    if (MX) MX.base(S.bm);
    $$("#bases button").forEach((x) => x.classList.toggle("on", x === b));
  };
  $("#op").oninput = (e) => { S.op = e.target.value / 100; $("#opv").textContent = e.target.value + "%"; Z.forEach(styleZ); };
  $("#hgo").onclick = () => goTab("map");
  $("#hsd").onclick = () => goTab("dash");
  $("#hjb").onclick = jury;
  $("#zi").onclick = () => MX && MX.zoom(1);
  $("#zo").onclick = () => MX && MX.zoom(-1);
  $("#zh").onclick = () => { if (S.lvl === "tn") toRd(); else closeD(); };
  $("#reset").onclick = closeD;
  $("#bk").onclick = back;
  $("#go").onclick = () => toRd();
  $("#dtog").onclick = () => {
    const d = $(".dock");
    d.classList.toggle("min");
    $("#dtog").setAttribute("aria-expanded", String(!d.classList.contains("min")));
  };
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  $("#q").oninput = (e) => {
    const z = Z.find((x) => norm(x.n) === norm(e.target.value));
    if (z) pick(z.id);
  };
  $("#q").onkeydown = (e) => {
    if (e.key !== "Enter") return;
    const q = norm(e.target.value);
    const z = q && Z.find((x) => norm(x.n).includes(q));
    if (z) { pick(z.id); e.target.value = z.n; } else toast(t("toast.importNone").split(":")[0]);
  };
  $("#wref").onclick = () => { toast(t("wx.refreshing")); loadWeather(); };
  $("#simx").onclick = endSimulation;
  $("#livep").onclick = () => { if (!S.live) setCrisis(true); else goTab("met"); };
  $("#theme").onclick = () => {
    const order = ["auto", "light", "dark"];
    const next = order[(order.indexOf(themeMode()) + 1) % 3];
    try { localStorage.setItem("rcr_theme", next); } catch (e) {}
    applyTheme();
    toast(t("theme." + next));
    renderCharts();
  };
  if (mqDark && mqDark.addEventListener) mqDark.addEventListener("change", () => { if (themeMode() === "auto") { applyTheme(); renderCharts(); } });
  $("#gjf").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const n = applyGJ(JSON.parse(await f.text()));
      if (!n) toast(t("toast.importNone"));
      else {
        buildZones();
        if (MX && CB) MX.fit(CB, homePad());
        fillZones();
        toast(t("toast.importOk", { n, name: f.name }));
        sync();
      }
    } catch (x) { toast(t("toast.importBad")); }
    e.target.value = "";
  };
  $("#crbtn").onclick = () => {
    const on = !$("#crisis").classList.contains("on");
    if (on) { setCrisis(true); $("#crx").focus(); }
    else closeCrisisPanel();
  };
  $("#crx").onclick = closeCrisisPanel;
  $("#phonex").onclick = () => { S.phoneHidden = true; S.prevSig = S.alertSig; popPhone(); };
  const simu = (src) => {
    S.run++; // manual control takes over from a running guided scenario
    if (S.live || S.simulationEmailSent) {
      S.simulationId = crypto.randomUUID();
      S.simulationEmailSent = false;
      S.simulationEmailAttempted = false;
      S.simulationEmailErrorKey = null;
      S.simulationEmailCount = 0;
      S.simulationEmailDeferred = false;
      N.lastSimulationAlertId = null;
    }
    if (S.live) {
      // Live readings can fall outside the simulator's ranges (e.g. 17 °C in winter); keep them within the sliders.
      S.rain = Math.min(90, Math.max(0, +S.rain || 0));
      S.temp = Math.min(47, Math.max(22, +S.temp || 22));
      S.tmax = Math.min(47, Math.max(22, +S.tmax || S.temp));
    }
    S.live = false;
    S.ok = true;
    S.src = src || t("wx.sim");
  };
  $("#rain").oninput = (e) => { simu(t("wx.simSlider")); S.rain = +e.target.value; sync(); };
  $("#temp").oninput = (e) => { simu(t("wx.simSlider")); S.temp = +e.target.value; S.tmax = S.temp; sync(); };
  $("#roles").onclick = (e) => { const b = e.target.closest("[data-r]"); if (b) { S.role = b.dataset.r; notif(); } };
  $("#role").onchange = (e) => { S.role = e.target.value; notif(); };
  $("#cz").onchange = (e) => { S.cz = e.target.value; notif(); };
  $("#p60").onclick = () => { simu(); S.rain = 60; S.temp = 27; S.tmax = 27; sync(); };
  $("#p44").onclick = () => { simu(); S.temp = 44; S.tmax = 44; S.rain = 0; sync(); };
  $("#p0").onclick = endSimulation;
  [["#hty", "change"], ["#hzo", "change"], ["#hlv", "change"], ["#hd1", "input"], ["#hd2", "input"]].forEach(([i, ev]) => { $(i).addEventListener(ev, hist); });
  ["#f1", "#f2"].forEach((i) => { $(i).onchange = dash; });
  $("#hadd").onclick = openReport;
  $("#hreview").onclick = openReview;
  $("#exp").onclick = openFiche;
  $$("[data-lang-select]").forEach((select) => { select.onchange = (e) => setLang(e.target.value); });
  $("#mod").onclick = (e) => { if (e.target.id === "mod") closeMod(); };
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if ($("#mod").classList.contains("on")) closeMod();
    else if ($("#crisis").classList.contains("on")) closeCrisisPanel();
    else if ($("#drawer").classList.contains("on")) closeD();
  });
  trapFocus($("#crisis"));
  trapFocus($("#mod"));
  if (innerWidth <= 760) { $(".dock").classList.add("min"); $("#dtog").setAttribute("aria-expanded", "false"); }
}
async function jury() {
  const id = ++S.run;
  const ok = () => id === S.run;
  toast(t("sim.juryStart"));
  setCrisis(false);
  S.live = false; S.ok = true; S.src = t("wx.simJury"); S.rain = 0; S.temp = 27; S.tmax = 27; S.role = "CITOYEN";
  const simulationId = crypto.randomUUID();
  S.simulationId = simulationId;
  S.simulationEmailSent = false;
  S.simulationEmailSending = false;
  S.simulationEmailAttempted = false;
  S.simulationEmailErrorKey = null;
  S.simulationEmailCount = 0;
  S.simulationEmailDeferred = true;
  N.lastSimulationAlertId = null;
  try {
    goTab("map"); back(); sync();
    await sl(1800); if (!ok()) return;
    toRd(); await sl(1600); if (!ok()) return;
    pick("enk"); await sl(3200); if (!ok()) return;
    $("[data-l=u]").click(); await sl(1200); if (!ok()) return;
    pick("jaa"); await sl(3200); if (!ok()) return;
    closeD(); $("[data-l=f]").click();
    setCrisis(true); S.cz = "enk";
    for (let r = 0; r <= 60 && ok(); r += 6) { S.rain = r; sync(); await sl(140); }
    for (const r of ["CITOYEN", "PROTECTION_CIVILE", "MUNICIPALITE"]) { if (!ok()) return; S.role = r; notif(); await sl(2400); }
    if (!ok()) return;
    goTab("sds"); $("#f1").checked = true; dash();
    toast(t("sim.juryEnd"));
  } finally {
    if (S.simulationId === simulationId) {
      S.simulationEmailDeferred = false;
      if (deviceAlert().lv !== "Normal") dispatchSimulationEmail();
      if (ok()) setCrisis(false);
    }
  }
}
$("#jbtn").onclick = jury;

addEventListener("resize", () => {
  setNh(); popPhone(false);
  clearTimeout(spark.rt);
  spark.rt = setTimeout(() => { if ($("#v-met").classList.contains("on")) spark(); }, 150);
});

async function boot() {
  applyTheme();
  loadDevicePreferences();
  registerClimatrixServiceWorker();
  bind();
  await loadI18n();
  let saved = null;
  try { saved = localStorage.getItem("rcr_lang"); } catch (e) {}
  if (saved === "en" || saved === "ar" || saved === "fr") S.lang = saved;
  $$("[data-lang-select]").forEach((select) => { select.value = S.lang; });
  applyI18nStatic();
  updateDeviceNotificationUi();
  fillZones();
  S.src = t("wx.loading");
  sync();
  loadWeather();
  setInterval(loadWeather, Math.max(1, CFG.REFRESH_MINUTES || 10) * 60000);
  document.addEventListener("visibilitychange", () => {
    updateDeviceNotificationUi();
    if (!document.hidden && Date.now() - (S.wlast || 0) > 3 * 60000) loadWeather();
  });
  try {
    const r = await fetch("data/zones.geojson", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    const fc = await r.json();
    S.dstat = (fc.meta || {}).status;
    applyGJ(fc);
    fillZones();
  } catch (e) { console.warn("data/zones.geojson indisponible", e); }
  try { await loadSebkha(); }
  catch (e) {
    console.error("data/sebkha-ariana.geojson indisponible", e);
    toast(t("map.sebkhaUnavailable"));
  }
  sync();
  if (S.live && S.ok) checkDeviceAlert();
  await startMap();
  await initSupabase();
}
boot();
