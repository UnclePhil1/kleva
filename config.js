/* ------------------------------------------------------------------
   STORE SETTINGS. Currency, Supabase and payment settings.
   ------------------------------------------------------------------ */
window.STORE_CONFIG = {
  // Prices show in this currency. Use any 3-letter code, like "USD", "EUR", "GBP" or "NGN".
  // Your guide prices are stored as plain numbers, so change these together.
  currency: "USD",
  locale: "en-US",

  // Supabase project "kelva". These two values are safe to share publicly.
  // Admin access is controlled in Supabase (Auth users + the store_admins table).
  supabaseUrl: "https://zoapqyiqdftgtqzsefpe.supabase.co",
  supabaseKey: "sb_publishable_Fmnn9lPP6KSA_oebFjO9fg_zomZJyJS",

  // Optional: your Paystack PUBLIC key (pk_live_... or pk_test_...).
  // Only needed for guides where "Use built-in Paystack checkout" is on.
  paystackPublicKey: "",

  // Your page text, numbers and social links are edited in the admin at /admin/site.
};
