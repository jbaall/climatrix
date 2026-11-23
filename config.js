// Configuration du site — à adapter avant la mise en ligne.
window.RCR_CONFIG = {
  // Set true after adding QGIS XYZ PNG tiles under data/tiles/{flood,heat,multi}.
  RISK_TILES_ENABLED: false,
  // Point météo (centre de la commune de Raoued)
  LAT: 36.9569,
  LON: 10.1915,
  // Actualisation automatique de la météo (minutes)
  REFRESH_MINUTES: 10,
  // Fonction serveur d'envoi Telegram (Netlify). Laissez tel quel si vous déployez sur Netlify.
  ALERT_ENDPOINT: "/.netlify/functions/alert",
  // Supabase Auth and shared history. Use the public anon key, never a service-role key.
  SUPABASE_URL: "https://vvortnvztyapspqxdzfp.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_LAK1qOu4BsGRV4Umx907wg_vIpKQbpf"
};
