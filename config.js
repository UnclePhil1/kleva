/* ------------------------------------------------------------------
   STORE SETTINGS. Currency, Supabase and payment settings.
   ------------------------------------------------------------------ */
window.STORE_CONFIG = {
  // New guides start in this currency (you can change it per guide in the editor).
  // Admin revenue totals are also shown in it.
  productCurrency: "NGN",

  // Fallback for visitors whose country we can't detect.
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
