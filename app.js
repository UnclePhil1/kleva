/* =====================================================================
   PDF storefront + admin (single page app, no build step)
   Routes:
     /                    storefront
     /guides/:slug        product page (the link you use in your ads)
     /admin               admin dashboard (shows the sign in form if you're signed out)
     /admin/new           upload a new PDF
     /admin/edit/:id      edit a PDF
     /admin/site          edit the words and numbers on the storefront
   ===================================================================== */
(() => {
"use strict";

const CFG = window.STORE_CONFIG || {};
let BRAND = "Kleva"; // replaced by the brand name saved in Admin > Site text
const app = document.getElementById("app");
const modalRoot = document.getElementById("modal-root");

/* ---------------- helpers ---------------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const CURRENCY = CFG.currency || "USD";
const LOCALE = CFG.locale || "en-US";
const naira = (n) => {
  const v = Number(n) || 0;
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY, minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(v);
};
const CUR_SYMBOL = (new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY }).formatToParts(0).find((x) => x.type === "currency") || {}).value || "$";
const num = (n) => (Number(n) || 0).toLocaleString(LOCALE);

/* ---------------- local currency for each visitor ----------------
   Each guide has its own currency (picked in the editor, Naira by default).
   Buyers in that currency see the exact price you typed.
   Each visitor sees prices in their own currency:
     1. /api/geo (Vercel tells us the visitor's country)
     2. if that fails: the browser's time zone, then its language
     3. the visitor can always change it with the currency picker
   Rates come from the exchange_rates table, refreshed daily in Supabase. */
const BASE = CURRENCY;
const COUNTRY_CURRENCY = {
  US: "USD", NG: "NGN", IN: "INR", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", GH: "GHS", KE: "KES", ZA: "ZAR",
  EG: "EGP", UG: "UGX", TZ: "TZS", RW: "RWF", CM: "XAF", SN: "XOF", CI: "XOF", BJ: "XOF", TG: "XOF", MA: "MAD",
  ET: "ETB", ZM: "ZMW", BW: "BWP", AE: "AED", SA: "SAR", QA: "QAR", KW: "KWD", SG: "SGD", MY: "MYR", PH: "PHP",
  ID: "IDR", PK: "PKR", BD: "BDT", LK: "LKR", NP: "NPR", JP: "JPY", KR: "KRW", CN: "CNY", HK: "HKD", TW: "TWD",
  TH: "THB", VN: "VND", BR: "BRL", MX: "MXN", AR: "ARS", CO: "COP", CL: "CLP", PE: "PEN", JM: "JMD", TT: "TTD",
  CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", TR: "TRY", IL: "ILS", UA: "UAH",
};
"AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ").forEach((c) => (COUNTRY_CURRENCY[c] = "EUR"));
const TZ_COUNTRY = {
  "Africa/Lagos": "NG", "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Europe/London": "GB", "Africa/Accra": "GH",
  "Africa/Nairobi": "KE", "Africa/Johannesburg": "ZA", "Africa/Cairo": "EG", "America/Toronto": "CA", "America/Vancouver": "CA",
  "Australia/Sydney": "AU", "Australia/Melbourne": "AU", "Pacific/Auckland": "NZ", "Asia/Dubai": "AE", "Asia/Riyadh": "SA",
  "Asia/Singapore": "SG", "Asia/Manila": "PH", "Asia/Karachi": "PK", "Asia/Dhaka": "BD", "Asia/Tokyo": "JP",
  "Asia/Jakarta": "ID", "Asia/Kuala_Lumpur": "MY", "America/Sao_Paulo": "BR", "America/Mexico_City": "MX",
};
const PICKER = ["USD", "EUR", "GBP", "NGN", "INR", "CAD", "AUD", "GHS", "KES", "ZAR", "AED", "SGD", "PHP", "PKR", "BRL", "MXN", "JPY", "EGP", "NZD", "SAR"];
const PAYSTACK_CURRENCIES = ["NGN", "GHS", "ZAR", "KES", "USD"];
const CUR_KEY = "kleva.currency", RATES_KEY = "kleva.rates", GEO_KEY = "kleva.country";
const PRODUCT_DEFAULT = CFG.productCurrency || "NGN";   // currency for new guides and admin totals
let RATES = {};          // units of each currency per 1 USD
let VIEW_CUR = BASE;     // the currency this visitor sees

const store = {
  get(k, session) { try { return (session ? sessionStorage : localStorage).getItem(k); } catch (e) { return null; } },
  set(k, v, session) { try { (session ? sessionStorage : localStorage).setItem(k, v); } catch (e) { /* private mode */ } },
};
function fmt(v, cur) {
  const n = Number(v) || 0;
  let digits = 2;
  try { digits = new Intl.NumberFormat(LOCALE, { style: "currency", currency: cur }).resolvedOptions().maximumFractionDigits; } catch (e) { /* unknown code */ }
  try {
    return new Intl.NumberFormat(LOCALE, { style: "currency", currency: cur, currencyDisplay: "narrowSymbol",
      minimumFractionDigits: n % 1 && digits ? 2 : 0, maximumFractionDigits: digits ? 2 : 0 }).format(n);
  } catch (e) { return cur + " " + n.toLocaleString(LOCALE); }
}
function symbolOf(cur) {
  try {
    const part = new Intl.NumberFormat(LOCALE, { style: "currency", currency: cur, currencyDisplay: "narrowSymbol" }).formatToParts(0).find((x) => x.type === "currency");
    return part ? part.value : cur;
  } catch (e) { return cur; }
}
const rateOf = (c) => (c === "USD" ? 1 : RATES[c]);
// Turns an amount in one currency into another using today's rates. null if a rate is missing.
function convertBetween(amount, from, to) {
  if (from === to) return Number(amount) || 0;
  const rf = rateOf(from), rt = rateOf(to);
  if (!rf || !rt) return null;
  return (Number(amount) || 0) * rt / rf;
}
const ownCur = (g) => (g && g.currency) || "USD";
// Turn a raw converted number into a clean shop price: 8.27 -> 8.99, 743 -> 749, 13,847 -> 13,900
function nicePrice(v) {
  if (v < 20) return Math.max(0.99, Math.ceil(v) - 0.01);
  if (v < 200) return Math.ceil(v) - 0.01;
  if (v < 2000) return Math.ceil(v / 10) * 10 - 1;
  if (v < 20000) return Math.ceil(v / 100) * 100;
  return Math.ceil(v / 1000) * 1000;
}
// The price a visitor should see for a guide, plus which checkout link to use.
function priceFor(g, cur = VIEW_CUR) {
  const own = ownCur(g);
  const m = (g.markets || {})[cur] || {};
  let amount, compare = null;
  if (cur === own) {
    amount = Number(g.price) || 0;
    compare = Number(g.compareAt) || null;
  } else {
    const conv = convertBetween(g.price, own, cur);
    if (Number(m.price) > 0) amount = Number(m.price);
    else if (conv == null) return priceFor(g, own);
    else amount = nicePrice(conv);
    const cmp = g.compareAt ? convertBetween(g.compareAt, own, cur) : null;
    compare = cmp != null ? nicePrice(cmp) : null;
  }
  if (compare && compare <= amount) compare = null;
  return { cur, amount, compare, url: m.url || g.checkoutUrl || "", ownPrice: Number(m.price) > 0, ownLink: !!m.url };
}
async function loadRates() {
  try {
    const cached = JSON.parse(store.get(RATES_KEY) || "null");
    if (cached && Date.now() - cached.at < 12 * 3600000) { RATES = cached.rates; return; }
  } catch (e) { /* ignore */ }
  const { data, error } = await sb.from("exchange_rates").select("currency,rate");
  if (error || !data) return;
  RATES = Object.fromEntries(data.map((r) => [r.currency, Number(r.rate)]));
  store.set(RATES_KEY, JSON.stringify({ at: Date.now(), rates: RATES }));
}
async function detectCountry() {
  const cached = store.get(GEO_KEY, true);
  if (cached != null) return cached;
  let country = "";
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch("/api/geo", { signal: ctrl.signal, cache: "no-store" });
    clearTimeout(t);
    if (r.ok) country = ((await r.json()).country || "").toUpperCase();
  } catch (e) { /* offline or not on Vercel */ }
  if (!country) {
    try { country = TZ_COUNTRY[Intl.DateTimeFormat().resolvedOptions().timeZone] || ""; } catch (e) { /* ignore */ }
  }
  if (!country) {
    const m = (navigator.language || "").match(/-([A-Z]{2})$/i);
    if (m) country = m[1].toUpperCase();
  }
  store.set(GEO_KEY, country, true);
  return country;
}
async function initCurrency() {
  const ratesReady = loadRates();
  const test = new URLSearchParams(location.search).get("country");   // e.g. ?country=IN to preview
  const saved = store.get(CUR_KEY);
  let cur;
  if (test) cur = COUNTRY_CURRENCY[test.toUpperCase()] || BASE;
  else if (saved) cur = saved;
  else cur = COUNTRY_CURRENCY[await detectCountry()] || BASE;
  await ratesReady;
  VIEW_CUR = cur === BASE || RATES[cur] ? cur : BASE;
}
const CUR_NAMES = (() => { try { return new Intl.DisplayNames([LOCALE], { type: "currency" }); } catch (_) { return null; } })();
const curName = (c) => { try { return (CUR_NAMES && CUR_NAMES.of(c)) || c; } catch (_) { return c; } };
const CHEVRON = `<svg class="cur-chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function curList() {
  const list = PICKER.filter((c) => c === BASE || RATES[c]);
  if (!list.includes(VIEW_CUR)) list.unshift(VIEW_CUR);
  return list;
}
// The button that opens the currency menu. The menu itself is built on open (see openCurMenu).
function currencyPicker(cls = "") {
  if (curList().length < 2) return "";
  return `<div class="cur-dd ${cls}">
    <button type="button" class="cur-trigger" data-cur-trigger aria-haspopup="listbox" aria-expanded="false"
      aria-label="Prices in ${esc(curName(VIEW_CUR))}. Change currency" title="Change currency">
      <span class="cur-sym">${esc(symbolOf(VIEW_CUR))}</span><span class="cur-code">${VIEW_CUR}</span>${CHEVRON}</button></div>`;
}

let curMenu = null;
const isSheet = () => window.matchMedia("(max-width: 640px)").matches;
function closeCurMenu(refocus = true) {
  if (!curMenu) return;
  const { panel, backdrop, trigger } = curMenu;
  curMenu = null;
  panel.remove(); backdrop.remove();
  document.body.classList.remove("cur-lock");
  if (trigger && trigger.isConnected) {
    trigger.setAttribute("aria-expanded", "false");
    if (refocus) trigger.focus();
  }
}
function placeCurMenu() {
  if (!curMenu) return;
  const { panel, trigger } = curMenu;
  if (isSheet()) { panel.style.top = panel.style.right = panel.style.maxHeight = ""; return; }
  const r = trigger.getBoundingClientRect();
  const below = window.innerHeight - r.bottom - 16;
  panel.style.top = `${Math.round(r.bottom + 8)}px`;
  panel.style.right = `${Math.max(12, Math.round(document.documentElement.clientWidth - r.right))}px`;
  panel.style.maxHeight = `${Math.max(220, Math.min(440, below))}px`;
}
function openCurMenu(trigger) {
  closeCurMenu(false);
  const list = curList();
  const backdrop = document.createElement("div");
  backdrop.className = "cur-backdrop";
  const panel = document.createElement("div");
  panel.className = "cur-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Choose your currency");
  panel.innerHTML = `<div class="cur-grab" aria-hidden="true"></div>
    <div class="cur-head"><strong>Show prices in</strong>
      <button type="button" class="cur-close" data-cur-close aria-label="Close">${I.x}</button></div>
    <label class="cur-search">${I.search}<input type="text" data-cur-search placeholder="Search a currency" aria-label="Search a currency"
      role="combobox" aria-expanded="true" aria-controls="cur-listbox" aria-autocomplete="list" autocomplete="off" spellcheck="false"></label>
    <ul class="cur-list" id="cur-listbox" role="listbox" aria-label="Currencies">
      ${list.map((c) => `<li class="cur-opt" role="option" id="cur-opt-${c}" data-cur="${c}" aria-selected="${c === VIEW_CUR}">
        <span class="cur-opt-sym${symbolOf(c).length > 2 ? " long" : ""}">${esc(symbolOf(c))}</span>
        <span class="cur-opt-text"><strong>${c}</strong><span>${esc(curName(c))}</span></span>
        <span class="cur-tick">${I.check}</span></li>`).join("")}
    </ul>
    <p class="cur-empty" hidden>No currency matches that.</p>
    <p class="cur-foot">Converted at today’s rate. You pay the exact amount shown at checkout.</p>`;
  document.body.append(backdrop, panel);
  trigger.setAttribute("aria-expanded", "true");
  curMenu = { panel, backdrop, trigger, active: Math.max(0, list.indexOf(VIEW_CUR)) };
  if (isSheet()) document.body.classList.add("cur-lock");
  placeCurMenu();
  requestAnimationFrame(() => panel.classList.add("open"));

  const input = panel.querySelector("[data-cur-search]");
  const items = [...panel.querySelectorAll(".cur-opt")];
  const visible = () => items.filter((li) => !li.hidden);
  const setActive = (i) => {
    const v = visible();
    if (!v.length) { input.removeAttribute("aria-activedescendant"); return; }
    curMenu.active = (i + v.length) % v.length;
    items.forEach((li) => li.classList.remove("active"));
    const li = v[curMenu.active];
    li.classList.add("active");
    input.setAttribute("aria-activedescendant", li.id);
    li.scrollIntoView({ block: "nearest" });
  };
  setActive(curMenu.active);
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    items.forEach((li) => {
      const c = li.dataset.cur;
      li.hidden = !!q && !(c.toLowerCase().includes(q) || curName(c).toLowerCase().includes(q) || symbolOf(c).toLowerCase() === q);
    });
    panel.querySelector(".cur-empty").hidden = visible().length > 0;
    setActive(0);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(curMenu.active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(curMenu.active - 1); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(visible().length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); const li = visible()[curMenu.active]; if (li) chooseCurrency(li.dataset.cur); }
    else if (e.key === "Tab") { closeCurMenu(false); }
  });
  panel.addEventListener("click", (e) => {
    if (e.target.closest("[data-cur-close]")) return closeCurMenu();
    const li = e.target.closest(".cur-opt");
    if (li) chooseCurrency(li.dataset.cur);
  });
  panel.addEventListener("mousemove", (e) => {
    const li = e.target.closest(".cur-opt");
    if (li && !li.classList.contains("active")) setActive(visible().indexOf(li));
  });
  backdrop.addEventListener("click", () => closeCurMenu());
  // On phones the keyboard would cover the sheet, so only jump into search on bigger screens.
  if (!isSheet()) input.focus({ preventScroll: true }); else panel.querySelector(".cur-close").focus({ preventScroll: true });
}
function chooseCurrency(c) {
  closeCurMenu(false);
  if (c === VIEW_CUR) { const t = document.querySelector("[data-cur-trigger]"); if (t) t.focus(); return; }
  VIEW_CUR = c;
  store.set(CUR_KEY, VIEW_CUR);
  const y = window.scrollY;
  route().then(() => {
    window.scrollTo({ top: y, behavior: "instant" });
    const t = document.querySelector("[data-cur-trigger]");
    if (t) t.focus({ preventScroll: true });
    toast(`Prices now show in ${curName(c)}`);
  });
}
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-cur-trigger]");
  if (!t) return;
  if (curMenu && curMenu.trigger === t) closeCurMenu(); else openCurMenu(t);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && curMenu) { e.stopPropagation(); closeCurMenu(); }
  const t = e.target.closest && e.target.closest("[data-cur-trigger]");
  if (t && (e.key === "ArrowDown" || e.key === "ArrowUp") && !curMenu) { e.preventDefault(); openCurMenu(t); }
}, true);
window.addEventListener("resize", () => { if (curMenu) placeCurMenu(); });
window.addEventListener("scroll", () => { if (curMenu && !isSheet()) closeCurMenu(false); }, { passive: true });
const slugify = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/[’'`]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
function go(path, replace = false) {
  if (path !== location.pathname + location.search) history[replace ? "replaceState" : "pushState"]({}, "", path);
  route();
}
const adLink = (slug) => location.origin + "/guides/" + encodeURIComponent(slug);

function toast(msg, kind = "ok") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  document.getElementById("toasts").appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

/* ---------------- editable site text ----------------
   Every storefront sentence and number lives here. The admin can change
   them at /admin/site; saved text is stored in the Supabase "site_content"
   table and replaces these defaults. An empty box falls back to the default.
*/
const DEFAULT_CONTENT = {
  brandName: "Kleva",
  tagline: "Simple PDF guides for home, money and work",
  heroTitle: "Practical guides to\n[shield] protect your home\n& grow your [coin] income",
  heroSub: "Step-by-step checklists you can use today. Download straight to your phone. Written in plain, everyday English.",
  heroButton: "Browse Guides",
  readersCount: "15K+",
  readersLabel: "Readers worldwide",
  metricsTitle: "Trusted by families\n& small business owners",
  metrics: [
    { value: "94%", label: "Used the Steps\nthe Same Day" },
    { value: "15k+", label: "PDFs\nDownloaded" },
    { value: "25+", label: "Practical\nChecklists" },
    { value: "100%", label: "Instant Download\nto Any Phone" },
  ],
  catalogTitle: "Choose a guide",
  allTab: "All",
  categories: ["Home Safety", "Business & Hustle", "Personal Finance", "Health & Family"],
  trustBadge: "Instant PDF Download • Works on Any Phone",
  insideTitle: "What you’ll get inside",
  buyButton: "Buy and download now for {price}",
  payNote: "Secure checkout. You get your PDF right after you pay.",
  moreTitle: "More guides you may need",
  backLink: "Back to All Guides",
  footerTitle: "Knowledge that [shield] protects your home & pays your bills",
  footerSub: "Stop guessing about your family’s safety or your money. Grab a simple, step-by-step guide and put it to work today.",
  footerButton: "Browse all guides",
  footerTagline: "Simple guides for home, money and work.",
  socials: {
    instagram: "https://instagram.com/",
    facebook: "https://facebook.com/",
    tiktok: "https://tiktok.com/",
    whatsapp: "https://wa.me/2348000000000",
    x: "https://x.com/",
  },
};
const METRIC_COUNT = 4;
const CAT_MAX = 40;
const SOCIAL_KEYS = [["instagram", "Instagram"], ["facebook", "Facebook"], ["tiktok", "TikTok"], ["whatsapp", "WhatsApp"], ["x", "X (Twitter)"]];
let C = mergeContent({});
function mergeContent(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_CONTENT)) {
    if (k === "metrics" || k === "socials" || k === "categories") continue;
    out[k] = typeof r[k] === "string" && r[k].trim() ? r[k] : v;
  }
  const rm = Array.isArray(r.metrics) ? r.metrics : [];
  out.metrics = DEFAULT_CONTENT.metrics.map((d, i) => {
    const m = rm[i] || {};
    return { value: String(m.value || "").trim() || d.value, label: String(m.label || "").trim() || d.label };
  });
  // Categories: the tabs above the guides, in this order.
  const seenCat = new Set();
  out.categories = (Array.isArray(r.categories) ? r.categories : [])
    .map((c) => String(c || "").trim().slice(0, CAT_MAX))
    .filter((c) => c && !seenCat.has(c.toLowerCase()) && seenCat.add(c.toLowerCase()));
  if (!out.categories.length) out.categories = [...DEFAULT_CONTENT.categories];
  // Social links: an empty box hides that icon.
  const rs = r.socials && typeof r.socials === "object" ? r.socials : {};
  out.socials = {};
  for (const [k] of SOCIAL_KEYS) out.socials[k] = typeof rs[k] === "string" ? rs[k].trim() : DEFAULT_CONTENT.socials[k];
  return out;
}
function applyContent(raw) { C = mergeContent(raw); BRAND = C.brandName; }
let RAW_CONTENT = {};
async function loadContent() {
  try {
    const { data, error } = await sb.from("site_content").select("content").eq("id", 1).maybeSingle();
    if (!error && data && data.content) { RAW_CONTENT = data.content; applyContent(RAW_CONTENT); }
  } catch (_) { /* keep the defaults */ }
}
// Escapes text, then turns [shield] / [coin] into stickers and new lines into <br>.
function rich(text, coin = "") {
  return esc(text)
    .replace(/\[shield\]/gi, `<span class="sticker">${I.shield}</span>`)
    .replace(/\[coin\]/gi, `<span class="sticker coin">${esc(coin)}</span>`)
    .replace(/\n/g, "<br>");
}
const lines = (text, coin) => String(text).split("\n").filter((l) => l.trim()).map((l) => `<span class="line">${rich(l, coin)}</span>`).join("");

/* ---------------- icons ---------------- */
const I = {
  // Brand logo (from the KLEVA logo files). Colour comes from the CSS `color` of the parent.
  logo: `<svg viewBox="430 395 640 710" fill="currentColor" aria-hidden="true"><path d="M 984.789062 1067.210938 L 851.929688 1067.210938 L 839.375 1054.660156 L 633.394531 848.65625 L 534.738281 750 L 600.4375 684.296875 L 633.394531 651.339844 L 840.1875 444.523438 L 851.929688 432.789062 L 984.789062 432.789062 L 667.550781 750 Z M 600.4375 1023.265625 L 468.609375 1023.265625 L 468.609375 816.125 L 511.4375 773.300781 L 600.4375 862.300781 Z M 468.609375 683.871094 L 468.609375 476.730469 L 600.4375 476.730469 L 600.4375 637.695312 L 511.4375 726.695312 Z M 1064.34375 399.828125 L 838.285156 399.828125 L 833.453125 404.65625 L 633.394531 604.714844 L 633.394531 443.773438 L 435.652344 443.773438 L 435.652344 697.515625 L 488.136719 750 L 468.609375 769.523438 L 435.652344 802.480469 L 435.652344 1056.222656 L 633.394531 1056.222656 L 633.394531 895.28125 L 833.453125 1095.339844 L 838.285156 1100.167969 L 1064.34375 1100.167969 L 714.15625 750 L 1064.34375 399.828125"/></svg>`,
  wordmark: `<svg class="wordmark" viewBox="298 582 884 336" fill="currentColor" aria-hidden="true"><path d="M 558.308594 896.871094 L 496.789062 896.871094 L 490.976562 891.0625 L 395.601562 795.675781 L 380.34375 780.414062 L 349.921875 749.996094 L 380.34375 719.574219 L 395.601562 704.3125 L 491.355469 608.550781 L 496.789062 603.117188 L 558.308594 603.117188 L 411.417969 749.996094 Z M 380.34375 876.523438 L 319.300781 876.523438 L 319.300781 780.613281 L 339.132812 760.785156 L 380.34375 801.992188 Z M 319.300781 719.375 L 319.300781 623.464844 L 380.34375 623.464844 L 380.34375 697.996094 L 339.132812 739.203125 Z M 595.144531 587.855469 L 490.472656 587.855469 L 488.234375 590.089844 L 395.601562 682.722656 L 395.601562 608.203125 L 304.042969 608.203125 L 304.042969 725.691406 L 319.300781 740.953125 L 328.34375 749.996094 L 319.300781 759.035156 L 304.042969 774.296875 L 304.042969 891.785156 L 395.601562 891.785156 L 395.601562 817.265625 L 488.234375 909.898438 L 490.472656 912.132812 L 595.144531 912.132812 L 432.996094 749.996094 L 595.144531 587.855469"/><path transform="translate(595.156686, 912.444285)" d="M 121.90625 -17.703125 L 119.84375 0 L 26.5625 0 L 28.046875 -56.96875 L 26.5625 -189.203125 L 50.765625 -189.203125 L 49.296875 -59.03125 L 50.171875 -19.78125 L 120.140625 -19.78125 Z M 121.90625 -17.703125"/><path transform="translate(715.293742, 912.444285)" d="M 135.484375 -18.296875 L 133.71875 0 L 27.453125 0 L 28.921875 -56.96875 L 27.453125 -189.203125 L 134.015625 -189.203125 L 135.1875 -186.84375 L 133.421875 -168.546875 L 88.84375 -169.421875 L 51.359375 -168.84375 L 50.765625 -106.859375 L 86.1875 -106.265625 L 117.484375 -107.140625 L 119.25 -105.078125 L 117.1875 -86.78125 L 84.125 -87.375 L 50.46875 -87.078125 L 50.171875 -59.03125 L 51.0625 -19.78125 L 88.546875 -19.484375 L 134.015625 -20.65625 Z M 135.484375 -18.296875"/><path transform="translate(854.912417, 912.444285)" d="M 95.046875 0 L 67.59375 0 L 4.421875 -189.203125 L 28.625 -189.203125 L 33.0625 -170.015625 L 81.171875 -23.90625 L 82.9375 -23.90625 L 136.078125 -168.84375 L 140.796875 -189.203125 L 164.40625 -189.203125 Z M 95.046875 0"/><path transform="translate(1012.241704, 912.444285)" d="M 164.109375 0 L 139.90625 0 L 135.484375 -18.890625 L 124.859375 -51.359375 L 82.359375 -52.25 L 43.984375 -51.359375 L 32.46875 -20.078125 L 27.75 0 L 4.125 0 L 73.5 -189.203125 L 100.953125 -189.203125 Z M 118.359375 -71.4375 L 87.671875 -164.703125 L 85.59375 -164.703125 L 51.359375 -71.4375 L 84.421875 -70.84375 Z M 118.359375 -71.4375"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5z"/><path fill="#F7D056" d="M10.6 15.6l-3.3-3.3 1.4-1.4 1.9 1.9 4.6-4.6 1.4 1.4z"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 2L4 13.5h6.5L9 22l11-13h-7z"/></svg>`,
  code: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M16 8V5.5A2.5 2.5 0 0 0 13.5 3h-8A2.5 2.5 0 0 0 3 5.5v8A2.5 2.5 0 0 0 5.5 16H8"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`,
  x: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>`,
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>`,
  ig: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none"/></svg>`,
  fb: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-7.5H16l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.8 1.4-3.8 3.9v2.3H8v3h2.5V21z"/></svg>`,
  tt: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.6 3c.3 2.2 1.6 3.6 3.9 3.8v3a7 7 0 0 1-3.9-1.2v6.1A5.8 5.8 0 1 1 10.8 9v3.1a2.8 2.8 0 1 0 2 2.7V3z"/></svg>`,
  wa: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.3z"/><path fill="currentColor" stroke="none" d="M9 7.8c.2-.4.5-.4.8-.4h.5c.2 0 .4.1.5.4l.7 1.6c.1.3 0 .5-.1.7l-.5.6c-.1.1-.2.3 0 .5.4.7 1.4 1.8 2.6 2.3.2.1.4.1.5-.1l.6-.7c.2-.2.4-.2.6-.1l1.6.8c.2.1.4.3.3.6-.1.9-.9 1.7-1.9 1.8-1.4.1-3.3-.6-5-2.3-1.6-1.6-2.3-3.4-2.1-4.6 0-.4.2-.8.4-1.1z"/></svg>`,
  xlogo: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.7 8 10.3h-6.2l-4.9-6.3L5.4 21H2.3l7.2-8.3L1.9 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.01"/></svg>`,
};

/* ---------------- cover art (placeholder Meta banners) ---------------- */
const ART = {
  circles: { bg: "#3F72DA", svg: `<circle cx="200" cy="92" r="58" fill="#4E86F0"/><circle cx="146" cy="150" r="56" fill="#3060C2"/><circle cx="254" cy="150" r="56" fill="#3060C2"/><path d="M200 168l16 30 32 4-24 18 8 30h-64l8-30-24-18 32-4z" fill="#244C9C"/>` },
  leaves: { bg: "#5B9C61", svg: `<path d="M200 260C196 200 180 160 150 130" stroke="#3E7044" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M198 250C210 190 236 160 270 140" stroke="#3E7044" stroke-width="10" fill="none" stroke-linecap="round"/><ellipse cx="248" cy="68" rx="74" ry="38" transform="rotate(-8 248 68)" fill="#73B577"/><ellipse cx="120" cy="140" rx="70" ry="34" transform="rotate(14 120 140)" fill="#4D8853"/><ellipse cx="290" cy="150" rx="66" ry="32" transform="rotate(-14 290 150)" fill="#4D8853"/>` },
  petals: { bg: "#EAC8D7", svg: `${[0, 30, 60, 90, 120, 150, 180].map((a) => `<ellipse cx="200" cy="70" rx="26" ry="64" transform="rotate(${a - 90} 200 134)" fill="#F7E0EA"/>`).join("")}<circle cx="104" cy="120" r="44" fill="#DDB0C4"/><circle cx="296" cy="120" r="44" fill="#DDB0C4"/><rect x="188" y="150" width="24" height="110" rx="12" fill="#5E5458"/>` },
  pills: { bg: "#F7D056", svg: `<path d="M200 260c0-60-6-120-4-170" stroke="#7A6A2E" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M198 200c-20-20-50-30-84-30" stroke="#7A6A2E" stroke-width="8" fill="none" stroke-linecap="round"/><rect x="130" y="40" width="140" height="56" rx="28" fill="#DDB746"/><rect x="40" y="130" width="140" height="56" rx="28" fill="#F2C94C" stroke="#E5BC3C" stroke-width="3"/><rect x="230" y="120" width="130" height="56" rx="28" fill="#E5BC3C"/>` },
  drop: { bg: "#D95D48", svg: `<path d="M206 260c4-40 0-80-10-110" stroke="#6E281D" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M196 160C196 90 240 40 330 40c0 80-50 128-134 120z" fill="#C04A37"/><path d="M70 150c0-44 30-74 76-74v74z" fill="#F06A52"/><path d="M70 150h76c0 40-30 64-76 64z" fill="#F06A52"/>` },
  cloud: { bg: "#232323", svg: `<circle cx="160" cy="80" r="46" fill="#333"/><circle cx="240" cy="80" r="46" fill="#333"/><circle cx="200" cy="56" r="44" fill="#2E2E2E"/><path d="M110 120c40-20 80 0 90 40-20 50-70 60-110 40-10-30 0-60 20-80z" fill="#151515"/><path d="M290 120c-40-20-80 0-90 40 20 50 70 60 110 40 10-30 0-60-20-80z" fill="#151515"/><rect x="190" y="180" width="20" height="80" fill="#3B3B3B"/>` },
};
const ART_KEYS = Object.keys(ART);
const artCache = {};
function coverArt(kind) {
  if (artCache[kind]) return artCache[kind];
  const a = ART[kind] || ART.circles;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice"><rect width="400" height="250" fill="${a.bg}"/>${a.svg}</svg>`;
  return (artCache[kind] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
}
const coverSrc = (g) => g.coverPreview || g.cover || coverArt(g.art);

/* ---------------- data ---------------- */
// Categories are edited in Admin > Site text.
const filters = () => [[C.allTab, ""], ...C.categories.map((c) => [c, c])];
/* ---------------- Supabase data layer ---------------- */
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "pdfstore-auth" },
});
let GUIDES = [];
const fromRow = (r) => ({
  id: r.id, title: r.title, slug: r.slug, category: r.category, summary: r.summary || "", urgency: r.urgency || "",
  bullets: r.bullets || [], cover: r.cover_url || null, coverPath: r.cover_path || null, art: r.art,
  pdf: r.pdf_path ? { path: r.pdf_path, name: r.pdf_name, size: r.pdf_size } : null,
  pages: r.pages ?? "", price: r.price, compareAt: r.compare_at ?? "", readTime: r.read_time,
  checkoutUrl: r.checkout_url || "", usePaystack: r.use_paystack, status: r.status, sales: r.sales, markets: r.markets || {}, currency: r.currency || "USD",
  createdAt: Date.parse(r.created_at), updatedAt: Date.parse(r.updated_at),
});
const toRow = (g) => ({
  id: g.id, title: g.title, slug: g.slug, category: g.category, summary: g.summary, urgency: g.urgency,
  bullets: g.bullets, cover_url: g.cover || null, cover_path: g.coverPath || null, art: g.art,
  pdf_path: g.pdf ? g.pdf.path : null, pdf_name: g.pdf ? g.pdf.name : null, pdf_size: g.pdf ? g.pdf.size : null,
  pages: Number(g.pages) || null, price: Number(g.price) || 0, compare_at: Number(g.compareAt) || null,
  read_time: g.readTime, checkout_url: g.checkoutUrl || null, use_paystack: !!g.usePaystack, status: g.status, markets: g.markets || {}, currency: g.currency || PRODUCT_DEFAULT,
});
async function fetchGuides() {
  const { data, error } = await sb.from("guides").select("*").order("updated_at", { ascending: false });
  if (error) throw error;
  GUIDES = data.map(fromRow);
  return GUIDES;
}
const loadGuides = () => GUIDES;
const published = () => GUIDES.filter((g) => g.status === "published");
const dbError = (error) => (error && error.code === "23505") ? "Another guide already uses this slug."
  : (error && /row-level security|permission/i.test(error.message || "")) ? "Your account isn’t allowed to change the store."
  : "Couldn’t save. Check your connection and try again.";

/* ---------------- auth (Supabase Auth + store_admins allowlist) ---------------- */
let ADMIN = null;
async function refreshAdmin() {
  const { data } = await sb.auth.getSession();
  const session = data && data.session;
  if (!session) { ADMIN = null; return null; }
  const { data: ok, error } = await sb.rpc("is_store_admin");
  ADMIN = !error && ok ? { email: session.user.email } : null;
  return ADMIN;
}
const isAuthed = () => !!ADMIN;
let failCount = 0, lockedUntil = 0;

/* ---------------- shared UI pieces ---------------- */
const logoBadge = (cls = "") => `<a class="logo-badge ${cls}" href="/" aria-label="${esc(BRAND)} home">${I.logo}</a>`;
const wordmarkLink = (cls = "") => `<a class="wordmark-link ${cls}" href="/" aria-label="${esc(BRAND)} home">${I.wordmark}</a>`;

function guideCard(g, linked = true) {
  const tag = linked ? "a" : "div";
  const pp = priceFor(g, linked ? VIEW_CUR : ownCur(g));
  const href = linked ? ` href="/guides/${encodeURIComponent(g.slug)}"` : "";
  return `<${tag} class="g-card"${href}>
    <div class="g-cover"><img src="${esc(coverSrc(g))}" alt="${esc(g.title)} cover" loading="lazy"></div>
    <div class="g-body">
      <h3>${esc(g.title || "Your PDF title")}</h3>
      <p>${esc(g.summary || "Your short card description appears here.")}</p>
      <div class="pills">
        <span class="pill">${esc(g.pages || 0)} Pages</span>
        <span class="pill">${esc(g.readTime || "Read time")}</span>
        <span class="pill pill-price">${fmt(pp.amount, pp.cur)}</span>
      </div>
    </div>
  </${tag}>`;
}

function footer() {
  const s = C.socials;
  const items = [["instagram", "Instagram", I.ig], ["facebook", "Facebook", I.fb], ["tiktok", "TikTok", I.tt], ["whatsapp", "WhatsApp", I.wa], ["x", "X (Twitter)", I.xlogo]];
  return `<footer class="footer">
    <h2 class="display footer-title">${rich(C.footerTitle)}</h2>
    <p class="footer-sub">${rich(C.footerSub)}</p>
    <button class="pill-btn" data-action="scroll-catalog">${esc(C.footerButton)} <span class="arrow">↑</span></button>
    <div class="footer-bar">
      <div class="footer-brand"><span class="footer-wordmark" aria-label="${esc(BRAND)}">${I.wordmark}</span>
        <div><span>© ${new Date().getFullYear()} ${esc(BRAND)}. All rights reserved. ${esc(C.footerTagline)}</span><span class="rates-credit">Local prices use rates from <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">ExchangeRate-API</a>.</span></div>
      </div>
      <nav class="socials" aria-label="Social profiles">
        ${items.filter(([k]) => s[k]).map(([k, label, icon]) => `<a class="social" href="${esc(s[k])}" target="_blank" rel="noopener" aria-label="${label}" title="${label}">${icon}</a>`).join("")}
      </nav>
    </div>
  </footer>`;
}

/* ---------------- STOREFRONT ---------------- */
let homeCat = "";
let pendingScroll = false;

const BLOB = `<svg viewBox="0 0 600 520" aria-hidden="true"><path fill="#C44E3A" opacity=".75" d="M318 22c40-8 70 22 104 30 46 10 92 2 112 40 18 34-14 62-6 98 8 40 52 64 50 106-2 46-46 66-62 104-18 42 0 92-38 112-40 22-84-12-128-8-46 4-82 40-126 22-40-16-42-64-70-94-30-32-84-42-94-86-10-42 30-74 38-114 8-42-18-88 12-120 30-32 80-18 120-34 32-12 46-50 88-56z"/><path fill="#C44E3A" opacity=".5" d="M90 120c14-10 30 2 26 18-4 14-24 18-32 6-4-8-2-18 6-24zM520 400c12-6 26 4 22 18-4 12-20 14-28 4-6-8-2-18 6-22zM470 60c10-4 20 4 16 14-2 8-14 10-20 4-4-6-2-14 4-18z"/></svg>`;

function renderHome() {
  document.title = `${BRAND} | ${C.tagline}`;
  const coin = symbolOf(VIEW_CUR).length <= 2 ? symbolOf(VIEW_CUR) : CUR_SYMBOL;
  const avatars = [["AO", "#2D68C4"], ["CE", "#16A34A"], ["FB", "#1A1A1A"]];
  const metrics = C.metrics;
  app.innerHTML = `<div class="page">
    <section class="hero">
      <div class="hero-blob">${BLOB}</div>
      <header class="hero-nav">
        ${wordmarkLink("on-coral")}
        <nav class="hero-links" aria-label="Main">
          <a href="/" data-cat-link="">Home</a>
          <a href="/" data-cat-link="" data-scroll="1">All Guides</a>
          ${C.categories.slice(0, 2).map((c) => `<a href="/" data-cat-link="${esc(c)}" data-scroll="1">${esc(c)}</a>`).join("")}
        </nav>
        <div class="nav-right">${currencyPicker("on-coral")}<button class="pill-btn" data-action="scroll-catalog">${esc(C.heroButton)} <span class="arrow">↗</span></button></div>
      </header>
      <div class="hero-center">
        <h1 class="display hero-title">${lines(C.heroTitle, coin)}</h1>
      </div>
      <div class="hero-bottom">
        <p class="hero-sub">${rich(C.heroSub)}</p>
        <div class="readers">
          <div class="avatars">${avatars.map(([t, c]) => `<span class="avatar" style="background:${c}">${t}</span>`).join("")}</div>
          <div><div class="readers-num">${esc(C.readersCount)}</div><div class="readers-label">${esc(C.readersLabel)}</div></div>
        </div>
      </div>
    </section>

    <section class="panel">
      <h2 class="display section-title">${rich(C.metricsTitle)}</h2>
      <div class="stat-grid">
        ${metrics.map((m) => `<div><div class="stat-num">${esc(m.value)}</div><div class="stat-label">${rich(m.label)}</div></div>`).join("")}
      </div>
    </section>

    <section class="panel" id="catalog">
      <h2 class="display section-title">${rich(C.catalogTitle)}</h2>
      <div class="catalog-filter" role="tablist" aria-label="Filter guides by category">
        ${filters().map(([label, val]) => `<button class="filter-pill ${homeCat === val ? "active" : ""}" data-home-filter="${esc(val)}" role="tab" aria-selected="${homeCat === val}">${esc(label)}</button>`).join("")}
      </div>
      <div class="grid" id="home-grid"></div>
    </section>

    ${footer()}
  </div>`;
  renderHomeGrid();
  if (pendingScroll) { pendingScroll = false; requestAnimationFrame(scrollToCatalog); }
}
function renderHomeGrid() {
  const grid = document.getElementById("home-grid");
  if (!grid) return;
  if (homeCat && !C.categories.includes(homeCat)) homeCat = "";
  const list = published().filter((g) => !homeCat || g.category === homeCat);
  grid.innerHTML = list.length ? list.map((g) => guideCard(g)).join("") : `<div class="empty-state">No guides here yet. Check back soon.</div>`;
  document.querySelectorAll("[data-home-filter]").forEach((b) => {
    const on = b.dataset.homeFilter === homeCat;
    b.classList.toggle("active", on); b.setAttribute("aria-selected", on);
  });
}
function scrollToCatalog() {
  const el = document.getElementById("catalog");
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  else { pendingScroll = true; go("/"); }
}

/* ---------------- PRODUCT / META AD PAGE ---------------- */
function renderGuide(slug) {
  const all = loadGuides();
  const g = all.find((x) => x.slug === slug);
  const adminPreview = g && g.status !== "published" && isAuthed();
  if (!g || (g.status !== "published" && !adminPreview)) return renderNotFound("This guide isn’t available right now.");
  document.title = `${g.title} | ${BRAND}`;

  const others = all.filter((x) => x.status === "published" && x.id !== g.id)
    .sort((a, b) => (b.category === g.category) - (a.category === g.category) || (b.sales || 0) - (a.sales || 0))
    .slice(0, 3);
  const pp = priceFor(g);
  const saving = pp.compare ? Math.round((1 - pp.amount / pp.compare) * 100) : 0;
  const bullets = (g.bullets || []).filter((b) => b.trim());
  const priceText = fmt(pp.amount, pp.cur);
  const ctaText = `${esc(C.buyButton.includes("{price}") ? C.buyButton.replace(/\{price\}/g, priceText) : `${C.buyButton} ${priceText}`)} →`;
  const usePopup = g.usePaystack && CFG.paystackPublicKey && !pp.ownLink;
  const popupMatches = usePopup && PAYSTACK_CURRENCIES.includes(pp.cur);
  const mkCta = (cls, text, extra = "") => {
    if (usePopup) return `<button class="${cls}" data-action="paystack" data-id="${esc(g.id)}"${extra}>${text}</button>`;
    if (pp.url) return `<a class="${cls}" href="${esc(pp.url)}" rel="noopener"${extra}>${text}</a>`;
    return `<button class="${cls}" data-action="no-checkout"${extra}>${text}</button>`;
  };
  const cta = mkCta("buy-btn", ctaText);

  app.innerHTML = `<div class="page product-page">
    ${adminPreview ? `<div class="preview-banner">You’re looking at a <strong>draft</strong>. Buyers can’t see this page yet. <a href="/admin/edit/${esc(g.id)}">Edit it</a></div>` : ""}
    <header class="topbar">
      ${wordmarkLink("on-light")}
      <div class="nav-right">${currencyPicker("on-light")}<a class="text-link" href="/" data-action="back-all" aria-label="${esc(C.backLink)}"><span class="back-arrow" aria-hidden="true">←</span><span class="back-text">${esc(C.backLink)}</span></a></div>
    </header>
    <section class="product">
      <div class="product-media">
        <img src="${esc(coverSrc(g))}" alt="${esc(g.title)} cover">
        <div class="trust-badge">${I.phone} ${esc(C.trustBadge)}</div>
      </div>
      <div class="product-info">
        ${g.urgency ? `<span class="urgency"><span class="dot"></span>${esc(g.urgency)}</span>` : ""}
        <h1 class="display product-title">${esc(g.title)}</h1>
        <div class="price-row">
          <span class="price-big">${fmt(pp.amount, pp.cur)}</span>
          ${saving ? `<span class="price-strike">${fmt(pp.compare, pp.cur)}</span><span class="save-tag">SAVE ${saving}%</span>` : ""}
          <span class="pills"><span class="pill">${esc(g.pages)} Pages</span><span class="pill">${esc(g.readTime)}</span></span>
        </div>
        ${bullets.length ? `<div class="inside"><h2>${esc(C.insideTitle)}</h2>
          <ul class="checklist">${bullets.map((b) => `<li><span class="check">${I.check}</span><span>${esc(b)}</span></li>`).join("")}</ul></div>` : ""}
        ${cta}
        <div class="pay-strip">${I.lock}<span>${esc(C.payNote)}</span></div>
        ${pp.cur !== ownCur(g) && !pp.ownPrice && !pp.ownLink && !popupMatches ? `<p class="price-note">Converted from ${fmt(g.price, ownCur(g))} at today’s rate. You’ll see the exact amount on the checkout page.</p>` : ""}
      </div>
    </section>
    ${others.length ? `<section class="panel">
      <h2 class="display section-title sm">${rich(C.moreTitle)}</h2>
      <div class="grid">${others.map((x) => guideCard(x)).join("")}</div>
    </section>` : ""}
    ${footer()}
    <div class="buy-sticky" data-buy-sticky aria-hidden="true">
      <div class="bs-price"><strong>${fmt(pp.amount, pp.cur)}</strong>${saving ? `<span>${fmt(pp.compare, pp.cur)}</span>` : ""}</div>
      ${mkCta("bs-btn", "Buy now →", ' tabindex="-1"')}
    </div>
  </div>`;
  watchBuyButton();
}

/* On phones and tablets, a small buy bar sticks to the bottom while the main buy button is off screen. */
let buyObserver = null;
function watchBuyButton() {
  if (buyObserver) { buyObserver.disconnect(); buyObserver = null; }
  const main = app.querySelector(".buy-btn"), bar = app.querySelector("[data-buy-sticky]");
  if (!main || !bar || !("IntersectionObserver" in window)) return;
  const btn = bar.querySelector(".bs-btn");
  const set = (show) => {
    bar.classList.toggle("show", show);
    bar.setAttribute("aria-hidden", String(!show));
    btn.tabIndex = show ? 0 : -1;
  };
  // Set it right away, then keep it in sync as the buyer scrolls.
  const r = main.getBoundingClientRect();
  set(r.bottom <= 0 || r.top >= window.innerHeight);
  buyObserver = new IntersectionObserver(([entry]) => set(!entry.isIntersecting));
  buyObserver.observe(main);
}

/* Built-in Paystack inline checkout (needs paystackPublicKey in config.js). */
let paystackLoading = null;
function loadPaystack() {
  if (window.PaystackPop) return Promise.resolve();
  if (!paystackLoading) paystackLoading = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://js.paystack.co/v1/inline.js"; s.onload = res; s.onerror = () => { paystackLoading = null; rej(); };
    document.head.appendChild(s);
  });
  return paystackLoading;
}
function startPaystack(id) {
  const g = loadGuides().find((x) => x.id === id);
  if (!g) return;
  const local = priceFor(g);
  // Paystack only takes some currencies. Use the buyer's if we can, then the guide's own, then US dollars.
  const pay = PAYSTACK_CURRENCIES.includes(local.cur) ? local
    : PAYSTACK_CURRENCIES.includes(ownCur(g)) ? priceFor(g, ownCur(g)) : priceFor(g, "USD");
  openModal(`<div class="m-ico ok">${I.lock}</div>
    <h3>Where should we send your PDF?</h3>
    <p>Enter your email. We’ll send your download link right after you pay.</p>
    <form data-form="paystack-email" class="m-field field">
      <input class="input" type="email" name="email" required placeholder="you@example.com" autocomplete="email">
      <div class="m-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button class="btn btn-cobalt">Continue to pay ${fmt(pay.amount, pay.cur)}</button></div>
    </form>`, (form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = form.email.value.trim();
      closeModal();
      try { await loadPaystack(); } catch (err) { return toast("Couldn’t reach Paystack. Check your connection.", "bad"); }
      const handler = window.PaystackPop.setup({
        key: CFG.paystackPublicKey, email, amount: Math.round(pay.amount * 100), currency: pay.cur,
        ref: "PDF-" + g.slug.slice(0, 20) + "-" + Date.now(),
        metadata: { guide_id: g.id, guide_slug: g.slug, guide_title: g.title },
        callback: (resp) => {
          openModal(`<div class="m-ico ok">${I.check}</div><h3>Payment received</h3>
            <p>Thanks! Your reference is <strong>${esc(resp.reference)}</strong>. We’re sending your download link to <strong>${esc(email)}</strong>.</p>
            <div class="m-actions"><button class="btn btn-cobalt" data-action="close-modal">Done</button></div>`);
        },
        onClose: () => {},
      });
      handler.openIframe();
    });
  });
}

/* ---------------- NOT FOUND ---------------- */
function renderNotFound(msg = "We couldn’t find that page.") {
  document.title = `Page not found | ${BRAND}`;
  app.innerHTML = `<div class="page"><div class="notfound"><div>
    <h1 class="display">Page not found</h1><p>${esc(msg)}</p>
    <a class="btn btn-cobalt" href="/">Browse all guides →</a></div></div>${footer()}</div>`;
}

/* ---------------- ADMIN: LOGIN ---------------- */
function renderLogin() {
  document.title = `Admin sign in | ${BRAND}`;
  app.innerHTML = `<div class="auth-wrap">
    <form class="auth-card" data-form="login" novalidate>
      <div class="auth-accent"></div>
      <div class="auth-inner">
        <div class="brand-chip">${wordmarkLink("on-light")}</div>
        <h1 class="display">Store admin access</h1>
        <p class="sub">Sign in to add, edit or manage your PDF guides.</p>
        <div class="field"><label for="l-email">Admin Email</label>
          <input class="input" id="l-email" name="email" type="email" autocomplete="username" required placeholder="you@example.com"></div>
        <div class="field"><label for="l-pw">Password</label>
          <div class="pw-wrap"><input class="input" id="l-pw" name="password" type="password" autocomplete="current-password" required placeholder="••••••••">
          <button type="button" class="pw-toggle" data-action="toggle-pw">Show</button></div></div>
        <div class="form-error" hidden></div>
        <button class="btn btn-cobalt btn-block" style="height:50px">SIGN IN TO DASHBOARD →</button>
        <div class="auth-foot"><a class="text-link" href="/">← Back to store</a></div>
      </div>
    </form>
  </div>`;
  const form = app.querySelector("[data-form=login]");
  form.email.focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = form.querySelector(".form-error");
    const show = (m) => { errEl.textContent = m; errEl.hidden = !m; };
    if (Date.now() < lockedUntil) return show(`Too many attempts. Try again in ${Math.ceil((lockedUntil - Date.now()) / 1000)}s.`);
    const email = form.email.value.trim().toLowerCase(), pw = form.password.value;
    if (!email || !pw) return show("Enter your admin email and password.");
    const btn = form.querySelector("button.btn-cobalt");
    btn.disabled = true; btn.textContent = "SIGNING IN…";
    show("");
    const { error } = await sb.auth.signInWithPassword({ email, password: pw });
    const admin = error ? null : await refreshAdmin();
    btn.disabled = false; btn.textContent = "SIGN IN TO DASHBOARD →";
    if (error) {
      failCount++;
      if (failCount >= 5) { lockedUntil = Date.now() + 30000; failCount = 0; }
      form.password.value = "";
      return show(/fetch|network/i.test(error.message) ? "Can’t reach the server. Check your connection and try again." : "That email and password don’t match.");
    }
    if (!admin) { await sb.auth.signOut(); return show("This account isn’t a store admin."); }
    failCount = 0;
    toast("Welcome back");
    route();
  });
}

/* ---------------- ADMIN: SHELL ---------------- */
function adminShell(inner) {
  return `<div class="admin">
    <header class="admin-nav">
      <div class="left"><a class="logo-badge sm ink" href="/admin" aria-label="Admin home">${I.logo}</a>
        <span class="display admin-badge">${esc(BRAND)} Admin</span></div>
      <div class="right">
        <a class="text-link hide-sm" href="/" target="_blank" rel="noopener">View Live Store ↗</a>
        <a class="btn btn-ghost btn-sm" href="/admin/site">Site text</a>
        <a class="btn btn-coral btn-sm" href="/admin/new">+ UPLOAD<span class="hide-sm">&nbsp;NEW PDF</span></a>
        <button class="btn btn-ghost btn-sm" data-action="logout">Log out</button>
      </div>
    </header>
    <main class="admin-main">${inner}</main>
  </div>`;
}

/* ---------------- ADMIN: SITE TEXT ---------------- */
const CONTENT_FORM = [
  ["Brand and page title", [
    ["brandName", "Brand name", "input", "Used in the browser tab, the admin and the footer."],
    ["tagline", "Page title", "input", "Shows after your brand name in the browser tab and on Google."],
  ]],
  ["Top of the homepage", [
    ["heroTitle", "Big headline", "textarea:3", "Each line here is a line on the page. Type [shield] for the shield sticker and [coin] for a sticker with the visitor’s currency sign."],
    ["heroSub", "Text under the headline", "textarea:3"],
    ["heroButton", "Button text", "input"],
    ["readersCount", "Readers number", "input", "For example 15K+"],
    ["readersLabel", "Text under the readers number", "input"],
  ]],
  ["Numbers section", [
    ["metricsTitle", "Heading", "textarea:2", "Press Enter to start a new line."],
    ["__metrics"],
  ]],
  ["Guides section", [
    ["catalogTitle", "Heading above the guides", "input"],
    ["allTab", "Name of the first tab (shows every guide)", "input"],
    ["__categories"],
  ]],
  ["Product page", [
    ["trustBadge", "Badge on the cover image", "input"],
    ["insideTitle", "Heading above the checklist", "input"],
    ["buyButton", "Buy button text", "input", "{price} is swapped for the guide’s price in the buyer’s currency."],
    ["payNote", "Note under the buy button", "input"],
    ["moreTitle", "Heading above other guides", "input"],
    ["backLink", "Back link text", "input"],
  ]],
  ["Footer", [
    ["footerTitle", "Big footer headline", "textarea:2", "Type [shield] for the shield sticker."],
    ["footerSub", "Text under the headline", "textarea:3"],
    ["footerButton", "Button text", "input"],
    ["footerTagline", "Line next to the copyright", "input"],
  ]],
  ["Social links", [["__socials"]]],
];

function renderSiteEditor() {
  document.title = `Site text | ${BRAND}`;
  let d = JSON.parse(JSON.stringify(C));
  const field = ([key, label, type, help]) => {
    const id = "c-" + key;
    const helpHtml = help ? `<p class="field-help">${esc(help)}</p>` : "";
    if (type.startsWith("textarea")) {
      const rows = Number(type.split(":")[1]) || 3;
      return `<div class="field"><label for="${id}">${esc(label)}</label>
        <textarea class="textarea" id="${id}" data-key="${key}" rows="${rows}" placeholder="${esc(DEFAULT_CONTENT[key])}">${esc(d[key])}</textarea>${helpHtml}</div>`;
    }
    return `<div class="field"><label for="${id}">${esc(label)}</label>
      <input class="input" id="${id}" data-key="${key}" value="${esc(d[key])}" placeholder="${esc(DEFAULT_CONTENT[key])}">${helpHtml}</div>`;
  };
  const metricsHtml = () => `<div class="metric-rows">${d.metrics.map((m, i) => `<div class="metric-row">
      <span class="metric-num">${i + 1}</span>
      <div class="field"><label for="m-v-${i}">Number</label><input class="input" id="m-v-${i}" data-metric="${i}" data-part="value" value="${esc(m.value)}" placeholder="${esc(DEFAULT_CONTENT.metrics[i].value)}" maxlength="12"></div>
      <div class="field"><label for="m-l-${i}">Label</label><textarea class="textarea" id="m-l-${i}" data-metric="${i}" data-part="label" rows="2" placeholder="${esc(DEFAULT_CONTENT.metrics[i].label)}">${esc(m.label)}</textarea></div>
    </div>`).join("")}</div>
    <p class="field-help">Press Enter in a label to split it over two lines.</p>`;
  const socialsHtml = () => SOCIAL_KEYS.map(([k, label]) => `<div class="field"><label for="s-${k}">${esc(label)}</label>
      <input class="input" id="s-${k}" type="url" data-social="${k}" value="${esc(d.socials[k])}" placeholder="https://" spellcheck="false" autocapitalize="off"></div>`).join("")
    + `<p class="field-help">Leave a box empty to hide that icon.</p>`;
  const section = ([title, fields], n) => `<section class="card-block form-card">
      <h2 class="form-h"><span class="num">${n}</span> ${esc(title)}</h2>
      ${fields.map((f) => f[0] === "__metrics" ? metricsHtml() : f[0] === "__socials" ? socialsHtml() : f[0] === "__categories" ? `<div data-cats></div>` : field(f)).join("")}
    </section>`;
  const left = CONTENT_FORM.slice(0, 4), right = CONTENT_FORM.slice(4);

  app.innerHTML = adminShell(`
    <div class="editor-head">
      <div><a class="back" href="/admin">← Back to dashboard</a>
      <h1 class="display admin-h">Site text</h1>
      <p class="admin-greet">Change the words and numbers on your storefront. Click save and the live site updates right away. If you leave a box empty, it goes back to the original text.</p></div>
      <a class="btn btn-ghost btn-sm" href="/" target="_blank" rel="noopener">View store ↗</a>
    </div>
    <form class="editor" data-form="site" novalidate>
      <div class="col">${left.map((s, i) => section(s, i + 1)).join("")}</div>
      <div class="col">${right.map((s, i) => section(s, i + 1 + left.length)).join("")}</div>
      <div class="save-bar">
        <button type="button" class="btn btn-ghost" data-action="reset-content">Use original text</button>
        <button type="submit" class="btn btn-green">SAVE SITE TEXT →</button>
      </div>
    </form>`);

  const form = app.querySelector("[data-form=site]");

  /* --- category tabs --- */
  const guideCount = (name) => loadGuides().filter((g) => g.category === name).length;
  // Each row remembers the name it was loaded with, so a rename can move its guides along.
  let cats = d.categories.map((name) => ({ name, orig: name }));
  const renderCats = () => {
    form.querySelector("[data-cats]").innerHTML = `<div class="field"><span class="field-label">Categories <span class="hint">the tabs buyers use to filter guides</span></span>
      <div class="cat-rows">${cats.map((c, i) => {
        const n = c.orig ? guideCount(c.orig) : 0;
        return `<div class="cat-row">
          <span class="cat-num">${i + 1}</span>
          <input class="input" data-cat="${i}" value="${esc(c.name)}" maxlength="${CAT_MAX}" placeholder="e.g. Parenting" aria-label="Category ${i + 1} name">
          <span class="cat-count">${n ? `${n} guide${n === 1 ? "" : "s"}` : "No guides"}</span>
          <span class="cat-btns">
            <button type="button" class="icon-btn" data-cat-move="-1" data-i="${i}" aria-label="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="icon-btn" data-cat-move="1" data-i="${i}" aria-label="Move down" ${i === cats.length - 1 ? "disabled" : ""}>↓</button>
            <button type="button" class="icon-btn" data-cat-remove="${i}" aria-label="Remove ${esc(c.name || "category")}">${I.x}</button>
          </span></div>`;
      }).join("")}</div>
      <button type="button" class="add-bullet" data-action="add-cat">+ Add a category</button>
      <p class="field-help">The first two also show in the menu at the top of the homepage. Renaming a category moves its guides with it.</p></div>`;
  };
  renderCats();
  form.addEventListener("input", (e) => {
    if (e.target.dataset.cat != null) cats[+e.target.dataset.cat].name = e.target.value;
  });
  form.addEventListener("click", (e) => {
    const mv = e.target.closest("[data-cat-move]"), rm = e.target.closest("[data-cat-remove]");
    if (e.target.closest("[data-action=add-cat]")) {
      cats.push({ name: "", orig: null }); renderCats();
      const inputs = form.querySelectorAll("[data-cat]"); inputs[inputs.length - 1].focus();
    } else if (mv) {
      const i = +mv.dataset.i, j = i + Number(mv.dataset.catMove);
      [cats[i], cats[j]] = [cats[j], cats[i]]; renderCats();
      const b = form.querySelector(`[data-cat-move="${mv.dataset.catMove}"][data-i="${j}"]`); if (b && !b.disabled) b.focus();
    } else if (rm) {
      const i = +rm.dataset.catRemove, c = cats[i], n = c.orig ? guideCount(c.orig) : 0;
      if (cats.length === 1) return toast("Keep at least one category.", "bad");
      if (n) return toast(`${n} guide${n === 1 ? " is" : "s are"} in “${c.orig}”. Move ${n === 1 ? "it" : "them"} to another category first.`, "bad");
      cats.splice(i, 1); renderCats();
    }
  });
  // Checks the list and returns an error message, or "" when it's fine.
  const checkCats = () => {
    const seen = new Set();
    for (const c of cats) {
      const name = c.name.trim();
      if (!name) return "A category name is empty. Type a name or remove that row.";
      if (seen.has(name.toLowerCase())) return `“${name}” is in the list twice.`;
      seen.add(name.toLowerCase());
    }
    return "";
  };

  const collect = () => {
    const out = { metrics: [], socials: {}, categories: cats.map((c) => c.name.trim()) };
    form.querySelectorAll("[data-key]").forEach((el) => { out[el.dataset.key] = el.value.trim(); });
    for (let i = 0; i < METRIC_COUNT; i++) {
      out.metrics.push({
        value: form.querySelector(`[data-metric="${i}"][data-part=value]`).value.trim(),
        label: form.querySelector(`[data-metric="${i}"][data-part=label]`).value.trim(),
      });
    }
    form.querySelectorAll("[data-social]").forEach((el) => { out.socials[el.dataset.social] = el.value.trim(); });
    return out;
  };
  form.addEventListener("click", (e) => {
    if (!e.target.closest("[data-action=reset-content]")) return;
    if (!confirm("Fill every box with the original text? Nothing changes on the live site until you click save.")) return;
    form.querySelectorAll("[data-key]").forEach((el) => { el.value = DEFAULT_CONTENT[el.dataset.key]; });
    DEFAULT_CONTENT.metrics.forEach((m, i) => {
      form.querySelector(`[data-metric="${i}"][data-part=value]`).value = m.value;
      form.querySelector(`[data-metric="${i}"][data-part=label]`).value = m.label;
    });
    form.querySelectorAll("[data-social]").forEach((el) => { el.value = DEFAULT_CONTENT.socials[el.dataset.social]; });
    // Keep categories that still have guides, so no guide is left without a tab.
    const keep = cats.filter((c) => c.orig && guideCount(c.orig) && !DEFAULT_CONTENT.categories.includes(c.name.trim()));
    cats = [...DEFAULT_CONTENT.categories.map((name) => cats.find((c) => c.orig === name) ? { name, orig: name } : { name, orig: null }), ...keep];
    renderCats();
    toast("Original text filled in. Click save to use it.");
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const catErr = checkCats();
    if (catErr) {
      form.querySelector("[data-cats]").scrollIntoView({ behavior: "smooth", block: "center" });
      toast(catErr, "bad");
      return;
    }
    const content = collect();
    const bad = Object.entries(content.socials).find(([, v]) => v && !/^https?:\/\/\S+$/i.test(v));
    if (bad) {
      const el = form.querySelector(`[data-social="${bad[0]}"]`);
      el.focus(); el.scrollIntoView({ behavior: "smooth", block: "center" });
      toast("Social links need to start with https://", "bad");
      return;
    }
    const btns = form.querySelectorAll(".save-bar .btn");
    btns.forEach((b) => (b.disabled = true));
    const submit = form.querySelector("[type=submit]");
    const label = submit.textContent;
    submit.textContent = "SAVING…";
    // Renamed categories: move their guides to the new name first.
    const renames = cats.filter((c) => c.orig && c.name.trim() !== c.orig && guideCount(c.orig));
    let error = null;
    for (const c of renames) {
      ({ error } = await sb.from("guides").update({ category: c.name.trim() }).eq("category", c.orig));
      if (error) break;
    }
    if (!error) ({ error } = await sb.from("site_content").upsert({ id: 1, content }));
    btns.forEach((b) => (b.disabled = false));
    submit.textContent = label;
    if (error) { toast(dbError(error), "bad"); return; }
    if (renames.length) await fetchGuides();
    RAW_CONTENT = content;
    applyContent(content);
    toast("Saved. Your site is updated.");
    renderSiteEditor();
  });
}

/* ---------------- ADMIN: OVERVIEW ---------------- */
let adminQ = "", adminCat = "";
function renderAdmin() {
  document.title = `Admin | ${BRAND}`;
  const list = loadGuides();
  const live = list.filter((g) => g.status === "published");
  const orders = list.reduce((s, g) => s + (Number(g.sales) || 0), 0);
  // Guides can be priced in different currencies, so add revenue up in one: the default product currency.
  const revenue = list.reduce((s, g) => {
    const v = convertBetween((Number(g.sales) || 0) * (Number(g.price) || 0), ownCur(g), PRODUCT_DEFAULT);
    return s + (v == null ? 0 : v);
  }, 0);
  const top = [...list].sort((a, b) => (b.sales || 0) - (a.sales || 0))[0];

  app.innerHTML = adminShell(`
    <h1 class="display admin-h">Store overview</h1>
    <p class="admin-greet">Manage the guides buyers see on your storefront and Meta ad pages. To change the words and numbers on your pages, go to <a class="text-link" href="/admin/site">Site text</a>.</p>
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Total Active PDFs</div><div class="kpi-num">${live.length}<small>Guides</small></div><div class="kpi-sub">${list.length - live.length} in draft</div></div>
      <div class="kpi"><div class="kpi-label">Total PDF Sales</div><div class="kpi-num">${orders.toLocaleString(LOCALE)}<small>Orders</small></div><div class="kpi-sub">All time</div></div>
      <div class="kpi"><div class="kpi-label">Total Revenue (${esc(PRODUCT_DEFAULT)})</div><div class="kpi-num">${fmt(Math.round(revenue), PRODUCT_DEFAULT)}</div><div class="kpi-sub">Orders × current price</div></div>
      <div class="kpi"><div class="kpi-label">Top Converting Guide</div>
        ${top ? `<div class="kpi-top">${esc(top.title)}</div><div class="kpi-sub">${(top.sales || 0).toLocaleString(LOCALE)} orders</div>` : `<div class="kpi-top">No sales yet</div>`}</div>
    </div>

    <section class="card-block manage">
      <div class="manage-head">
        <h2 class="display">Manage published PDFs</h2>
        <a class="btn btn-cobalt btn-sm" href="/admin/new">+ Upload New PDF</a>
      </div>
      <div class="toolbar">
        <div class="search">${I.search}<input class="input" type="search" placeholder="Search by title or slug…" value="${esc(adminQ)}" data-admin-search aria-label="Search guides"></div>
        <div class="filters">${filters().map(([label, val]) => `<button class="filter-pill ${adminCat === val ? "active" : ""}" data-admin-filter="${esc(val)}">${esc(label)}</button>`).join("")}</div>
      </div>
      <div class="rows">
        <div class="rows-head"><span>Banner</span><span>Guide &amp; Meta ad link</span><span>Price</span><span>Status</span><span style="text-align:right">Actions</span></div>
        <div id="admin-rows"></div>
      </div>
    </section>`);
  renderAdminRows();
}
function renderAdminRows() {
  const box = document.getElementById("admin-rows");
  if (!box) return;
  const q = adminQ.trim().toLowerCase();
  const list = loadGuides()
    .filter((g) => !adminCat || g.category === adminCat)
    .filter((g) => !q || g.title.toLowerCase().includes(q) || g.slug.includes(q))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  document.querySelectorAll("[data-admin-filter]").forEach((b) => b.classList.toggle("active", b.dataset.adminFilter === adminCat));
  if (!list.length) {
    box.innerHTML = `<div class="empty-state">${q || adminCat ? "No guides match your search." : "No PDFs yet. Upload your first guide to get started."}</div>`;
    return;
  }
  box.innerHTML = list.map((g) => {
    const live = g.status === "published";
    const noPay = !g.checkoutUrl && !g.usePaystack;
    return `<div class="row">
      <img class="thumb" src="${esc(coverSrc(g))}" alt="">
      <div class="c-info">
        <div class="row-title">${esc(g.title)}</div>
        <div class="row-meta">
          <span class="slug-chip" title="${esc(adLink(g.slug))}">/guides/${esc(g.slug)}</span>
          <button class="copy-btn" data-action="copy-link" data-slug="${esc(g.slug)}">${I.copy} Copy Ad Link</button>
        </div>
        <div class="row-meta"><span class="cat-tag">${esc(g.category)}</span>${noPay ? `<span class="warn-tag">No checkout link</span>` : ""}</div>
      </div>
      <div class="c-price row-price">${fmt(g.price, ownCur(g))}${g.compareAt > g.price ? `<s>${fmt(g.compareAt, ownCur(g))}</s>` : ""}<small>${esc(g.pages)} Pages • ${(g.sales || 0).toLocaleString(LOCALE)} sold</small></div>
      <div class="c-status"><button class="status ${live ? "live" : "draft"}" data-action="toggle-status" data-id="${esc(g.id)}" role="switch" aria-checked="${live}" title="Click to ${live ? "hide" : "publish"}">
        <span class="knob"></span>${live ? "Published / Live" : "Draft / Hidden"}</button></div>
      <div class="row-actions">
        <a class="btn btn-ghost btn-sm" href="/guides/${encodeURIComponent(g.slug)}" target="_blank" rel="noopener" title="Open page">View</a>
        <a class="btn btn-ghost btn-sm" href="/admin/edit/${esc(g.id)}">Edit</a>
        <button class="btn btn-ghost btn-sm btn-del" data-action="delete" data-id="${esc(g.id)}">Delete</button>
      </div>
    </div>`;
  }).join("");
}

async function toggleStatus(id) {
  const list = loadGuides();
  const g = list.find((x) => x.id === id);
  if (!g) return;
  if (g.status !== "published" && !g.checkoutUrl && !(g.usePaystack && CFG.paystackPublicKey)) {
    return toast("Add a checkout link before publishing this guide.", "bad");
  }
  const status = g.status === "published" ? "draft" : "published";
  const { error } = await sb.from("guides").update({ status }).eq("id", id);
  if (error) return toast(dbError(error), "bad");
  toast(status === "published" ? "Guide is now live on the store" : "Guide hidden from the store");
  await fetchGuides(); renderAdmin();
}
async function deleteGuide(id) {
  const g = loadGuides().find((x) => x.id === id);
  const { error } = await sb.from("guides").delete().eq("id", id);
  if (error) return toast(dbError(error), "bad");
  if (g && g.coverPath) sb.storage.from("guide-covers").remove([g.coverPath]);
  if (g && g.pdf && g.pdf.path) sb.storage.from("guide-pdfs").remove([g.pdf.path]);
  closeModal(); toast("PDF deleted");
  await fetchGuides(); renderAdmin();
}

function confirmDelete(id) {
  const g = loadGuides().find((x) => x.id === id);
  if (!g) return;
  openModal(`<div class="m-ico">${I.trash}</div>
    <h3>Delete “${esc(g.title)}”?</h3>
    <p>Are you sure you want to delete this PDF? This cannot be undone.</p>
    <div class="m-actions"><button class="btn btn-ghost" data-action="close-modal">Cancel</button>
    <button class="btn btn-danger" data-action="confirm-delete" data-id="${esc(g.id)}">Yes, delete PDF</button></div>`);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch (err) { /* ignore */ }
    ta.remove(); return ok;
  }
}

/* ---------------- ADMIN: UPLOAD / EDIT ---------------- */
// Every currency we have a rate for, with the common ones first.
const PRODUCT_CURS_FN = () => [...new Set([PRODUCT_DEFAULT, ...PICKER, ...Object.keys(RATES).sort()])].filter((c) => c === "USD" || RATES[c]);
let PRODUCT_CURS = [];
// An example price for the placeholder, written in the chosen currency (based on a Naira amount).
function pricePlaceholder(cur, ngn) {
  const v = convertBetween(ngn, "NGN", cur);
  return v == null ? "" : String(cur === "NGN" ? ngn : nicePrice(v));
}
function blankGuide() {
  return { id: crypto.randomUUID(), title: "", slug: "", category: C.categories[0], summary: "", urgency: "", bullets: ["", "", ""],
    cover: null, art: ART_KEYS[Math.floor(Math.random() * ART_KEYS.length)], pdf: null, pages: "", price: "", compareAt: "",
    readTime: "5-Min Read", checkoutUrl: "", usePaystack: false, markets: {}, currency: PRODUCT_DEFAULT, status: "draft", sales: 0, createdAt: Date.now(), updatedAt: Date.now() };
}
const SUMMARY_MAX = 120;

function renderEditor(id) {
  const all = loadGuides();
  const existing = id ? all.find((g) => g.id === id) : null;
  if (id && !existing) { app.innerHTML = adminShell(`<div class="notfound"><div><h1 class="display">Guide not found</h1><p>It may have been deleted.</p><a class="btn btn-cobalt" href="/admin">Back to dashboard</a></div></div>`); return; }
  const d = existing ? JSON.parse(JSON.stringify(existing)) : blankGuide();
  if (!Array.isArray(d.bullets) || !d.bullets.length) d.bullets = [""];
  if (!d.currency) d.currency = PRODUCT_DEFAULT;
  PRODUCT_CURS = PRODUCT_CURS_FN();
  if (!PRODUCT_CURS.includes(d.currency)) PRODUCT_CURS.unshift(d.currency);
  const mkRows = Object.entries(d.markets || {}).map(([cur, v]) => ({ cur, price: v.price ?? "", url: v.url ?? "" }));
  let slugTouched = !!existing;
  document.title = `${existing ? "Edit" : "Upload"} PDF | Admin`;

  app.innerHTML = adminShell(`
    <div class="editor-head">
      <div><a class="back" href="/admin">← Back to dashboard</a>
      <h1 class="display admin-h">${existing ? "Edit PDF" : "Upload new PDF"}</h1></div>
      ${existing ? `<span class="status ${d.status === "published" ? "live" : "draft"}" style="pointer-events:none"><span class="knob"></span>${d.status === "published" ? "Published / Live" : "Draft / Hidden"}</span>` : ""}
    </div>
    <form class="editor" data-form="editor" novalidate>
      <div class="col">
        <section class="card-block form-card">
          <h2 class="form-h"><span class="num">1</span> Core details &amp; copy</h2>
          <div class="field"><label for="f-title">PDF Title</label>
            <input class="input" id="f-title" name="title" value="${esc(d.title)}" placeholder="e.g. The Kitchen Gas Safety Checklist" maxlength="120">
            <div class="err" data-err="title"></div></div>
          <div class="field"><label for="f-slug">URL Slug for Meta Ads <span class="hint">fills in from the title, and you can change it</span></label>
            <div class="prefix-input"><span>/guides/</span><input class="input" id="f-slug" name="slug" value="${esc(d.slug)}" placeholder="kitchen-gas-safety" maxlength="60" spellcheck="false" autocapitalize="off"></div>
            <div class="hint" data-ad-url></div>
            <div class="err" data-err="slug"></div></div>
          <div class="field"><label for="f-cat">Category Tag</label>
            <select class="select" id="f-cat" name="category">${(C.categories.includes(d.category) ? C.categories : [d.category, ...C.categories]).map((c) => `<option value="${esc(c)}" ${c === d.category ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
            <p class="field-help">Add or rename categories in <a class="text-link" href="/admin/site">Site text</a>.</p></div>
          <div class="field"><label for="f-sum">Short Card Description <span class="counter" data-counter></span></label>
            <textarea class="textarea" id="f-sum" name="summary" rows="2" maxlength="${SUMMARY_MAX}" placeholder="2-line hook shown on the homepage card">${esc(d.summary)}</textarea>
            <div class="err" data-err="summary"></div></div>
          <div class="field"><label for="f-urg">Urgency Hook Banner <span class="hint">amber alert pill on the product page</span></label>
            <input class="input" id="f-urg" name="urgency" value="${esc(d.urgency)}" placeholder="e.g. Check your gas hose today. Most leaks start small." maxlength="90"></div>
          <div class="field"><span class="field-label">What’s Inside <span class="hint">bullet checklist on the sales page</span></span>
            <div class="bullets" data-bullets></div>
            <button type="button" class="add-bullet" data-action="add-bullet">+ Add Bullet Point</button>
            <div class="err" data-err="bullets"></div></div>
        </section>
      </div>

      <div class="col">
        <section class="card-block form-card">
          <h2 class="form-h"><span class="num">2</span> Files</h2>
          <div class="field"><span class="field-label">Meta Ad Banner / Cover Image <span class="hint">any size, shown in full</span></span>
            <label class="drop" data-drop="cover"><input type="file" accept="image/png,image/jpeg,image/webp" hidden data-file="cover">
              ${I.image}<strong>Drag &amp; drop your ad banner</strong><span>or click to pick a PNG, JPG or WebP. Tall fliers like 1080×1350 are kept whole.</span></label>
            <div data-cover-full></div>
            <div class="preview-wrap"><div class="preview-label"><span>Live storefront card preview</span><span data-cover-actions></span></div><div data-preview></div></div>
          </div>
          <div class="field"><span class="field-label">PDF File</span>
            <label class="drop" data-drop="pdf"><input type="file" accept="application/pdf,.pdf" hidden data-file="pdf">
              ${I.upload}<strong>Drag &amp; drop your .pdf</strong><span>We’ll read the file size and page count</span></label>
            <div data-pdf-meta></div>
          </div>
          <div class="two">
            <div class="field"><label for="f-pages">Page Count</label>
              <input class="input" id="f-pages" name="pages" type="number" min="1" step="1" inputmode="numeric" value="${esc(d.pages)}" placeholder="8">
              <div class="err" data-err="pages"></div></div>
            <div class="field"><label for="f-read">Read Time Badge</label>
              <input class="input" id="f-read" name="readTime" value="${esc(d.readTime)}" placeholder="5-Min Read" maxlength="20"></div>
          </div>
        </section>

        <section class="card-block form-card">
          <h2 class="form-h"><span class="num">3</span> Pricing &amp; checkout</h2>
          <div class="field"><label for="f-cur">Product currency <span class="hint">the currency you set this price in</span></label>
            <select class="select" id="f-cur" name="currency">${PRODUCT_CURS.map((c) => `<option value="${c}" ${c === d.currency ? "selected" : ""}>${c} · ${esc(curName(c))}</option>`).join("")}</select>
            <p class="field-help">Buyers who use this currency pay exactly this price. Everyone else sees it in their own currency at today’s rate, rounded to a clean number.</p></div>
          <div class="two">
            <div class="field"><label for="f-price">Price (<span data-cur-code>${esc(d.currency)}</span>)</label>
              <div class="prefix-input price-prefix"><span data-cur-sym>${esc(symbolOf(d.currency))}</span><input class="input" id="f-price" name="price" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(d.price)}" placeholder="${pricePlaceholder(d.currency, 2499)}"></div>
              <div class="err" data-err="price"></div></div>
            <div class="field"><label for="f-cmp">Compare-At Price (<span data-cur-code>${esc(d.currency)}</span>) <span class="hint">optional</span></label>
              <div class="prefix-input price-prefix"><span data-cur-sym>${esc(symbolOf(d.currency))}</span><input class="input" id="f-cmp" name="compareAt" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(d.compareAt)}" placeholder="${pricePlaceholder(d.currency, 5000)}"></div>
              <div class="err" data-err="compareAt"></div></div>
          </div>
          <div class="local-preview" data-local-preview></div>
          <div class="field"><label for="f-url">Payment / Checkout Link <span class="hint">Stripe, Paystack, Gumroad or any payment page</span></label>
            <input class="input" id="f-url" name="checkoutUrl" type="url" value="${esc(d.checkoutUrl)}" placeholder="https://buy.stripe.com/your-guide" spellcheck="false" autocapitalize="off">
            <div class="err" data-err="checkoutUrl"></div></div>
          <div class="toggle-row">
            <div><strong>Use built-in Paystack checkout</strong><span>${CFG.paystackPublicKey ? "Buyers pay in a Paystack popup on the product page instead of going to the link." : "Add your Paystack public key in config.js to turn this on."}</span></div>
            <label class="switch"><input type="checkbox" name="usePaystack" ${d.usePaystack ? "checked" : ""}><span class="track"></span></label>
          </div>
          <div class="field"><span class="field-label">Prices and links for other currencies <span class="hint">optional</span></span>
            <p class="field-help">Buyers already see your price turned into their own currency. Add a currency here only if you want to set your own price for it, or send those buyers to a different checkout, like a Stripe link for USD.</p>
            <div class="markets" data-markets></div>
            <button type="button" class="add-bullet" data-action="add-market">+ Add a currency</button>
            <div class="err" data-err="markets"></div></div>
        </section>
      </div>

      <div class="save-bar">
        <button type="button" class="btn btn-ghost" data-action="save-draft">Save as Draft</button>
        <button type="submit" class="btn btn-green">PUBLISH PDF TO STORE →</button>
      </div>
    </form>`);

  const form = app.querySelector("[data-form=editor]");
  const $ = (sel) => form.querySelector(sel);

  /* --- live bits --- */
  const updatePreview = () => { $("[data-preview]").innerHTML = guideCard(d, false); };
  const updateCounter = () => {
    const n = (d.summary || "").length, c = $("[data-counter]");
    c.textContent = `${n}/${SUMMARY_MAX}`; c.classList.toggle("over", n > SUMMARY_MAX - 10);
  };
  const updateAdUrl = () => { $("[data-ad-url]").textContent = d.slug ? "Ad link: " + adLink(d.slug) : ""; };
  // Shows the banner at its real shape, with its size, so nothing is hidden.
  const updateCoverFull = () => {
    const box = $("[data-cover-full]"), src = d.coverPreview || d.cover;
    if (!src) { box.innerHTML = ""; return; }
    box.innerHTML = `<figure class="cover-full"><div class="cover-full-frame"><img src="${esc(src)}" alt="Your banner"></div>
      <figcaption><span data-cover-size>Reading size…</span><span>Shown in full. Nothing is cut off.</span></figcaption></figure>`;
    const img = box.querySelector("img");
    const done = () => { const el = box.querySelector("[data-cover-size]"); if (el && img.naturalWidth) el.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`; };
    if (img.complete) done(); else img.addEventListener("load", done, { once: true });
  };
  const updateCoverActions = () => {
    updateCoverFull();
    $("[data-cover-actions]").innerHTML = (d.cover || d.coverPreview) ? `<button type="button" class="text-link" style="border:0;background:none;color:var(--red);font-size:11.5px;font-weight:800;padding:0" data-action="remove-cover">REMOVE IMAGE</button>` : "Placeholder art";
  };
  const renderBullets = () => {
    $("[data-bullets]").innerHTML = d.bullets.map((b, i) => `<div class="bullet">
      <span class="check">${I.check}</span>
      <input class="input" data-bullet="${i}" value="${esc(b)}" placeholder="e.g. The soap-water leak test anyone can do in 2 minutes" maxlength="140">
      <button type="button" class="icon-btn" data-action="remove-bullet" data-i="${i}" aria-label="Remove bullet">${I.x}</button></div>`).join("");
  };
  const renderPdfMeta = () => {
    const p = d.pdf;
    $("[data-pdf-meta]").innerHTML = p ? `<div class="file-meta"><span class="file-ico">PDF</span>
      <div><div class="file-name">${esc(p.name)}</div><div class="file-sub">${(p.size / 1048576).toFixed(2)} MB${p.pages ? ` • ${p.pages} pages detected` : ""}</div></div>
      <span style="display:flex;gap:6px">${p.path && !d.pdfFile ? `<button type="button" class="btn btn-ghost btn-sm" data-action="open-pdf">Open</button>` : ""}
      <button type="button" class="icon-btn" data-action="remove-pdf" aria-label="Remove PDF">${I.x}</button></span></div>` : "";
  };
  const marketCurs = () => PRODUCT_CURS.filter((c) => c !== d.currency);
  // Shows what buyers in a few big markets will see, so the admin can check the conversion.
  const renderLocalPreview = () => {
    const box = $("[data-local-preview]");
    if (!(Number(d.price) > 0)) { box.innerHTML = ""; return; }
    const sample = ["NGN", "USD", "GBP", "EUR", "INR", "GHS", "KES"].filter((c) => c !== d.currency && rateOf(c)).slice(0, 5);
    box.innerHTML = `<span class="lp-label">Buyers will see about</span>
      <span class="lp-list">${sample.map((c) => { const pp = priceFor(d, c); return `<span class="lp-chip"><b>${esc(fmt(pp.amount, pp.cur))}</b> ${c}</span>`; }).join("")}</span>`;
  };
  const updateCurrencyBits = () => {
    form.querySelectorAll("[data-cur-code]").forEach((el) => (el.textContent = d.currency));
    form.querySelectorAll("[data-cur-sym]").forEach((el) => (el.textContent = symbolOf(d.currency)));
    $("#f-price").placeholder = pricePlaceholder(d.currency, 2499);
    $("#f-cmp").placeholder = pricePlaceholder(d.currency, 5000);
    renderLocalPreview(); renderMarkets(); updatePreview();
  };
  const renderMarkets = () => {
    const curs = marketCurs();
    $("[data-markets]").innerHTML = mkRows.map((r, i) => {
      const auto = convertBetween(d.price, d.currency, r.cur);
      return `<div class="market-row">
        <select class="select" data-mk="${i}" data-mk-field="cur" aria-label="Currency">${(curs.includes(r.cur) ? curs : [r.cur, ...curs]).map((c) => `<option ${c === r.cur ? "selected" : ""}>${c}</option>`).join("")}</select>
        <input class="input" data-mk="${i}" data-mk-field="price" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(r.price)}" placeholder="${auto != null && d.price ? "Auto: " + esc(fmt(nicePrice(auto), r.cur)) : "Price"}" aria-label="Price in ${esc(r.cur)}">
        <input class="input" data-mk="${i}" data-mk-field="url" type="url" value="${esc(r.url)}" placeholder="Checkout link (uses main link if empty)" spellcheck="false" autocapitalize="off" aria-label="Checkout link for ${esc(r.cur)}">
        <button type="button" class="icon-btn" data-action="remove-market" data-i="${i}" aria-label="Remove ${esc(r.cur)}">${I.x}</button></div>`;
    }).join("");
  };
  updatePreview(); updateCounter(); updateAdUrl(); updateCoverActions(); renderBullets(); renderPdfMeta(); renderMarkets(); renderLocalPreview();

  /* --- inputs --- */
  form.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.bullet != null) { d.bullets[+t.dataset.bullet] = t.value; return; }
    if (t.dataset.mk != null) { mkRows[+t.dataset.mk][t.dataset.mkField] = t.value; clearErr("markets"); if (t.dataset.mkField === "cur") renderMarkets(); return; }
    if (!t.name) return;
    if (t.name === "usePaystack") d.usePaystack = t.checked;
    else if (t.name === "currency") { d.currency = t.value; clearErr("markets"); updateCurrencyBits(); return; }
    else if (t.name === "pages") d.pages = t.value === "" ? "" : Math.max(0, Math.round(Number(t.value)));
    else if (["price", "compareAt"].includes(t.name)) d[t.name] = t.value === "" ? "" : Math.max(0, Math.round(Number(t.value) * 100) / 100);
    else d[t.name] = t.value;
    if (t.name === "title" && !slugTouched) { d.slug = slugify(d.title); $("[name=slug]").value = d.slug; updateAdUrl(); }
    if (t.name === "slug") { slugTouched = true; updateAdUrl(); }
    if (t.name === "summary") updateCounter();
    if (t.name === "price") renderMarkets();
    clearErr(t.name);
    updatePreview();
  });
  form.addEventListener("change", (e) => {
    if (e.target.name === "slug") { d.slug = slugify(e.target.value); e.target.value = d.slug; updateAdUrl(); }
    if (e.target.name === "usePaystack") d.usePaystack = e.target.checked;
    if (e.target.dataset.file) handleFile(e.target.dataset.file, e.target.files[0]);
  });
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-action]");
    if (!b) return;
    const a = b.dataset.action;
    if (a === "add-bullet") { d.bullets.push(""); renderBullets(); form.querySelector(`[data-bullet="${d.bullets.length - 1}"]`).focus(); }
    if (a === "remove-bullet") { d.bullets.splice(+b.dataset.i, 1); if (!d.bullets.length) d.bullets.push(""); renderBullets(); }
    if (a === "remove-cover") { e.preventDefault(); d.cover = null; d.coverPreview = null; d.coverFile = null; updatePreview(); updateCoverActions(); }
    if (a === "remove-pdf") { e.preventDefault(); d.pdf = null; d.pdfFile = null; renderPdfMeta(); }
    if (a === "open-pdf") {
      e.preventDefault();
      const win = window.open("", "_blank");
      sb.storage.from("guide-pdfs").createSignedUrl(d.pdf.path, 120).then(({ data, error }) => {
        if (error || !data) { if (win) win.close(); return toast("Couldn’t open the PDF.", "bad"); }
        if (win) win.location = data.signedUrl; else location.href = data.signedUrl;
      });
    }
    if (a === "save-draft") save("draft");
    if (a === "add-market") {
      const used = mkRows.map((r) => r.cur);
      mkRows.push({ cur: marketCurs().find((c) => !used.includes(c)) || marketCurs()[0], price: "", url: "" });
      renderMarkets();
    }
    if (a === "remove-market") { mkRows.splice(+b.dataset.i, 1); renderMarkets(); }
  });
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset.bullet != null) {
      e.preventDefault(); const i = +e.target.dataset.bullet;
      d.bullets.splice(i + 1, 0, ""); renderBullets(); form.querySelector(`[data-bullet="${i + 1}"]`).focus();
    }
  });
  form.querySelectorAll("[data-drop]").forEach((zone) => {
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("over"); handleFile(zone.dataset.drop, e.dataTransfer.files[0]); });
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); save("published"); });

  async function handleFile(kind, file) {
    if (!file) return;
    if (kind === "cover") {
      if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return toast("Cover must be a PNG, JPG or WebP image.", "bad");
      try {
        d.coverFile = await compressImage(file);
        if (d.coverPreview) URL.revokeObjectURL(d.coverPreview);
        d.coverPreview = URL.createObjectURL(d.coverFile);
        updatePreview(); updateCoverActions(); toast("Banner added");
      }
      catch (err) { toast("Couldn’t read that image.", "bad"); }
    } else {
      if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return toast("Please choose a .pdf file.", "bad");
      if (file.size > 50 * 1048576) return toast("PDF must be under 50 MB.", "bad");
      const pages = await countPdfPages(file);
      d.pdf = { name: file.name, size: file.size, pages };
      d.pdfFile = file;
      if (pages) { d.pages = pages; $("[name=pages]").value = pages; clearErr("pages"); }
      renderPdfMeta(); updatePreview();
      toast(pages ? `PDF added. We counted ${pages} pages.` : "PDF added. Please type in the page count.");
    }
  }

  function clearErr(name) {
    const el = form.querySelector(`[data-err="${name}"]`); if (el) el.textContent = "";
    const inp = form.querySelector(`[name="${name}"]`); if (inp) inp.classList.remove("invalid");
  }
  function validate(status) {
    const errs = {};
    const list = loadGuides();
    if (!d.title.trim()) errs.title = "Give your PDF a title.";
    if (!d.slug) errs.slug = "Add a URL slug for your Meta ad link.";
    else if (list.some((g) => g.slug === d.slug && g.id !== d.id)) errs.slug = "Another guide already uses this slug.";
    if (status === "published") {
      if (!d.summary.trim()) errs.summary = "Add a short description for the store card.";
      if (!(Number(d.price) > 0)) errs.price = "Please enter a price.";
      if (!(Number(d.pages) > 0)) errs.pages = "Enter the page count.";
      if (!d.bullets.some((b) => b.trim())) errs.bullets = "Add at least one “What’s Inside” point.";
      if (!d.checkoutUrl && !(d.usePaystack && CFG.paystackPublicKey)) errs.checkoutUrl = "Add a checkout link so buyers can pay.";
    }
    if (d.checkoutUrl && !/^https:\/\/[^\s]+\.[^\s]+/i.test(d.checkoutUrl)) errs.checkoutUrl = "Use a full https:// link.";
    const seen = new Set();
    for (const r of mkRows) {
      if (seen.has(r.cur)) { errs.markets = `You added ${r.cur} twice. Remove one of them.`; break; }
      if (r.cur === d.currency) { errs.markets = `${r.cur} is already this guide’s main currency. Remove that row.`; break; }
      seen.add(r.cur);
      if (r.url && !/^https:\/\/[^\s]+\.[^\s]+/i.test(r.url.trim())) { errs.markets = `The ${r.cur} checkout link needs to be a full https:// link.`; break; }
      if (r.price !== "" && !(Number(r.price) > 0)) { errs.markets = `The ${r.cur} price needs to be more than 0, or leave it empty.`; break; }
    }
    if (d.compareAt !== "" && Number(d.compareAt) > 0 && Number(d.compareAt) <= Number(d.price)) errs.compareAt = "Should be higher than the price.";
    return errs;
  }
  async function save(status) {
    form.querySelectorAll(".err").forEach((el) => (el.textContent = ""));
    form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
    const errs = validate(status);
    const keys = Object.keys(errs);
    if (keys.length) {
      keys.forEach((k) => {
        const el = form.querySelector(`[data-err="${k}"]`); if (el) el.textContent = errs[k];
        const inp = form.querySelector(`[name="${k}"]`); if (inp) inp.classList.add("invalid");
      });
      const first = form.querySelector(`[data-err="${keys[0]}"]`);
      if (first) first.closest(".field").scrollIntoView({ behavior: "smooth", block: "center" });
      return toast(status === "published" ? "Fix the highlighted fields to publish." : "Fix the highlighted fields.", "bad");
    }
    const btns = form.querySelectorAll(".save-bar .btn");
    btns.forEach((b) => (b.disabled = true));
    const label = btns[1].textContent;
    btns[1].textContent = "SAVING…";
    try {
      const clean = { ...d, title: d.title.trim(), summary: d.summary.trim(), urgency: d.urgency.trim(),
        bullets: d.bullets.map((b) => b.trim()).filter(Boolean), checkoutUrl: d.checkoutUrl.trim(), status,
        markets: Object.fromEntries(mkRows.filter((r) => r.price !== "" || r.url.trim()).map((r) => [r.cur, {
          ...(r.price !== "" ? { price: Math.round(Number(r.price) * 100) / 100 } : {}),
          ...(r.url.trim() ? { url: r.url.trim() } : {}),
        }])) };
      const oldCoverPath = existing && existing.coverPath, oldPdfPath = existing && existing.pdf && existing.pdf.path;
      if (d.coverFile) {
        const path = `${d.id}/cover-${Date.now()}.jpg`;
        const up = await sb.storage.from("guide-covers").upload(path, d.coverFile, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up.error) throw new Error("Banner upload failed: " + up.error.message);
        clean.coverPath = path;
        clean.cover = sb.storage.from("guide-covers").getPublicUrl(path).data.publicUrl;
      } else if (!d.cover) clean.coverPath = null;
      if (d.pdfFile) {
        btns[1].textContent = "UPLOADING PDF…";
        const safe = d.pdfFile.name.replace(/[^\w.-]+/g, "-").slice(-80);
        const path = `${d.id}/${Date.now()}-${safe}`;
        const up = await sb.storage.from("guide-pdfs").upload(path, d.pdfFile, { contentType: "application/pdf" });
        if (up.error) throw new Error("PDF upload failed: " + up.error.message);
        clean.pdf = { path, name: d.pdfFile.name, size: d.pdfFile.size };
      }
      const { error } = existing
        ? await sb.from("guides").update(toRow(clean)).eq("id", d.id)
        : await sb.from("guides").insert(toRow(clean));
      if (error) {
        if (error.code === "23505") { form.querySelector('[data-err="slug"]').textContent = dbError(error); form.querySelector("[name=slug]").classList.add("invalid"); }
        throw new Error(dbError(error));
      }
      // tidy replaced files (best effort)
      if (oldCoverPath && oldCoverPath !== clean.coverPath) sb.storage.from("guide-covers").remove([oldCoverPath]);
      if (oldPdfPath && oldPdfPath !== (clean.pdf && clean.pdf.path)) sb.storage.from("guide-pdfs").remove([oldPdfPath]);
      toast(status === "published" ? "Your guide is live on the store" : "Saved as a draft");
      go("/admin");
    } catch (err) {
      toast(err.message || "Couldn’t save.", "bad");
      btns.forEach((b) => (b.disabled = false));
      btns[1].textContent = label;
    }
  }
}

function compressImage(file, maxW = 1440) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / img.width);
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject()), "image/jpeg", 0.92);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(); };
    img.src = url;
  });
}

async function countPdfPages(file) {
  try {
    const text = new TextDecoder("latin1").decode(await file.arrayBuffer());
    const counts = [...text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)].map((m) => +(m[1] || m[2]));
    if (counts.length) return Math.max(...counts);
    const pages = (text.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
    return pages || 0;
  } catch (e) { return 0; }
}

/* ---------------- modal ---------------- */
let lastFocus = null;
function openModal(html, onMount) {
  lastFocus = document.activeElement;
  modalRoot.innerHTML = `<div class="modal-back" data-action="close-modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const m = modalRoot.querySelector(".modal");
  if (onMount) onMount(m.querySelector("form") || m);
  const f = m.querySelector("input, .btn-danger, .btn-cobalt, button");
  if (f) f.focus();
}
function closeModal() {
  modalRoot.innerHTML = "";
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

/* ---------------- global events ---------------- */
document.addEventListener("click", async (e) => {
  const catLink = e.target.closest("[data-cat-link]");
  if (catLink) {
    e.preventDefault();
    homeCat = catLink.dataset.catLink;
    if (catLink.dataset.scroll) { renderHomeGrid(); scrollToCatalog(); }
    else { renderHomeGrid(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    return;
  }
  const hf = e.target.closest("[data-home-filter]");
  if (hf) { homeCat = hf.dataset.homeFilter; renderHomeGrid(); return; }
  const af = e.target.closest("[data-admin-filter]");
  if (af) { adminCat = af.dataset.adminFilter; renderAdminRows(); return; }

  const link = e.target.closest('a[href^="/"]');
  if (link && !link.target && !link.hasAttribute("download") && !link.dataset.action && link.dataset.catLink == null
      && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    go(link.getAttribute("href"));
    return;
  }

  const el = e.target.closest("[data-action]");
  if (!el) return;
  const a = el.dataset.action;
  if (a === "close-modal-back" && e.target !== el) return;
  switch (a) {
    case "scroll-catalog": e.preventDefault(); scrollToCatalog(); break;
    case "back-all": e.preventDefault(); homeCat = ""; pendingScroll = true; go("/"); break;
    case "no-checkout": toast("Checkout isn’t ready yet. Please check back soon.", "bad"); break;
    case "paystack": startPaystack(el.dataset.id); break;
    case "toggle-pw": {
      const inp = el.parentElement.querySelector("input");
      inp.type = inp.type === "password" ? "text" : "password";
      el.textContent = inp.type === "password" ? "Show" : "Hide"; break;
    }
    case "logout": await sb.auth.signOut(); ADMIN = null; toast("You’re signed out"); go("/admin"); break;
    case "copy-link": {
      const ok = await copyText(adLink(el.dataset.slug));
      if (ok) { const old = el.innerHTML; el.innerHTML = `${I.check} Copied!`; setTimeout(() => (el.innerHTML = old), 1600); }
      toast(ok ? "Ad link copied. Paste it into Ads Manager." : "Couldn’t copy. Please select the link and copy it yourself.", ok ? "ok" : "bad");
      break;
    }
    case "toggle-status": toggleStatus(el.dataset.id); break;
    case "delete": confirmDelete(el.dataset.id); break;
    case "confirm-delete": el.disabled = true; el.textContent = "Deleting…"; deleteGuide(el.dataset.id); break;
    case "close-modal": case "close-modal-back": closeModal(); break;
  }
});
document.addEventListener("input", (e) => {
  if (e.target.matches("[data-admin-search]")) { adminQ = e.target.value; renderAdminRows(); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modalRoot.innerHTML) closeModal(); });
sb.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") { ADMIN = null; if (location.pathname.startsWith("/admin")) route(); }
});

/* ---------------- router ---------------- */
let routeSeq = 0, adminChecked = false;
async function route() {
  const seq = ++routeSeq;
  closeModal();
  closeCurMenu(false);
  const path = location.pathname.replace(/\/+$/, "") || "/";
  if (!app.innerHTML) app.innerHTML = `<div class="loading" role="status" aria-live="polite">
    <div class="spinner-wrap"><span class="spinner"></span><span class="spinner-mark">${I.logo}</span></div>
    <p class="loading-text">Loading…</p></div>`;
  try {
    if (!adminChecked) { await Promise.all([refreshAdmin(), initCurrency(), loadContent()]); adminChecked = true; }
    await fetchGuides();
  } catch (err) {
    if (seq !== routeSeq) return;
    app.innerHTML = `<div class="page"><div class="notfound"><div><h1 class="display">Can’t load the store</h1>
      <p>Check your internet connection and try again.</p><button class="btn btn-cobalt" onclick="location.reload()">Try again</button></div></div></div>`;
    return;
  }
  if (seq !== routeSeq) return;
  let m;
  if (path === "/" || path === "") { if (!pendingScroll) window.scrollTo({ top: 0, behavior: "instant" }); renderHome(); return; }
  window.scrollTo({ top: 0, behavior: "instant" });
  if ((m = path.match(/^\/guides\/([^/]+)\/?$/))) return renderGuide(decodeURIComponent(m[1]));
  if (path === "/admin/login") return go("/admin", true);
  if (path === "/admin" || path.startsWith("/admin/")) {
    if (!isAuthed()) return renderLogin();
    if (path === "/admin") return renderAdmin();
    if (path === "/admin/new") return renderEditor(null);
    if (path === "/admin/site") return renderSiteEditor();
    if ((m = path.match(/^\/admin\/edit\/([^/]+)$/))) return renderEditor(decodeURIComponent(m[1]));
  }
  renderNotFound();
}
window.addEventListener("popstate", route);
// Old links like /#/guides/x still work: move them to the clean URL.
if (location.hash.startsWith("#/")) history.replaceState({}, "", location.hash.slice(1));
route();
})();
