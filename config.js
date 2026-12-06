// Configuration du site — à adapter avant la mise en ligne.
window.RCR_CONFIG = {
  // XYZ PNG tiles under data/tiles/{flood,heat,multi}, built from open data by tools/build_risk_raster.js.
  RISK_TILES_ENABLED: true,
  // Point météo (centre de la commune de Raoued)
  LAT: 36.9569,
  LON: 10.1915,
  // Actualisation automatique de la météo (minutes)
  REFRESH_MINUTES: 10,
  // Vercel function that emails opted-in users when an authorized simulation starts.
  SIMULATION_EMAIL_ENDPOINT: "/api/simulation-alert",
  PUSH_SUBSCRIPTION_ENDPOINT: "/api/push-subscription",
  // Public VAPID key only; generate a matching private key for Vercel environment variables.
  VAPID_PUBLIC_KEY: "BM87pn2WvfEmShioTLZ798TYR3H-sAf8VRAtOIg-yH3Pw8uRcgjcYafPg54m-gsg1gQqfaWT-j4xm7aaqE06_5Q",
  // Supabase Auth and shared history. Use the public anon key, never a service-role key.
  SUPABASE_URL: "https://tzaxjajsinvfhzzeeimm.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_9RaUrtVX7b-BbQN-uXF12g_RNrgGbrY"
};
