# Kleva: PDF Storefront + Admin

Plain HTML, CSS and JavaScript. There's no build step.

## Run it on your computer
```bash
python3 server.py
```
Then open http://localhost:5178. Use `server.py` rather than a plain file server, because it sends every page (like `/admin`) to the app.

## Putting it online
Clean URLs need your host to send every path to `index.html`. These files already handle that:
- Netlify: `_redirects`
- Vercel: `vercel.json`
- Anything else: add a rule that serves `index.html` for any path that isn't a real file.

## Pages
| URL | What it is |
|---|---|
| `/` | Storefront: hero, numbers, the guide grid and the footer |
| `/guides/<slug>` | Product page. This is the link you put in your ads |
| `/admin` | Admin dashboard. Shows the sign in form if you're signed out |
| `/admin/new`, `/admin/edit/<id>` | Upload or edit a guide |
| `/admin/site` | Edit the words, numbers and social links on the storefront |

## Backend: Supabase project "kelva"
- **`guides` table**: one row per PDF. Buyers can read only `published` rows. Only admins can add, edit or delete.
- **`store_admins` table**: the emails allowed into /admin (right now that's `kleva@gmail.com`). It can't be read through the API. To add another admin, run this in the Supabase SQL editor:
  `insert into store_admins (email) values ('someone@example.com');` (lowercase), then create their Auth user.
- **`site_content` table**: one row (id 1) holding the text you save at `/admin/site`. Anyone can read it. Only admins can change it. An empty box falls back to the original text built into `app.js`.
- **`exchange_rates` table**: today's currency rates. The `refresh-rates` Edge Function updates it every day at 01:15 UTC (pg_cron job "refresh-exchange-rates").
- **Storage**: the `guide-covers` bucket is public (ad banners, 5 MB max). The `guide-pdfs` bucket is private (50 MB max). Only admins can upload. Admins open PDFs through short-lived signed links.

### One-time setup (do this in the Supabase dashboard)
1. Done: the `kleva@gmail.com` user exists and is confirmed.
2. Authentication → Sign In / Providers → turn **off** "Allow new users to sign up". (Strangers who sign up still can't touch the store, but this keeps the Users list clean.)

## Changing the text on your site
Sign in at `/admin` and click **Site text**. Every heading, sentence, the four numbers, the buy button and your social links are there. Click save and the live site updates right away, no code push needed.
- In the big headlines, each line in the box is a line on the page. Type `[shield]` for the shield sticker and `[coin]` for a sticker with the visitor's currency sign.
- In the buy button, `{price}` is swapped for the price in the buyer's currency.
- Leave a social link empty to hide that icon.

## Local prices for each visitor
You set one price in US dollars. Each visitor sees it in their own currency, rounded to a clean number (like ₦12,600 or ₹839).
- Country comes from Vercel (`api/geo.js` reads the `x-vercel-ip-country` header). If that's missing, the browser's time zone and language are used.
- Visitors can change currency with the picker at the top of the page.
- In the guide editor you can set your own price and checkout link for any currency. That overrides the converted price.
- To preview a country locally, add `?country=NG` (or `IN`, `GB`, ...) to the URL, or run `GEO_COUNTRY=NG python3 server.py`.

## Settings (`config.js`)
Base currency (US dollars), Supabase URL and public key, and an optional Paystack public key.

## Still to do
- **Sales numbers are sample data.** A Paystack webhook (Supabase Edge Function) should record real orders and email the PDF link after payment.
- Revenue = orders × *current* price.

## Framer CMS mapping (`PDF Guides` collection)
| App field | Framer CMS field type |
|---|---|
| title | Plain Text |
| slug | Slug → page `/guides/[slug]` |
| cover | Image (Meta Ad Banner) |
| summary | Plain Text (≤120 chars) |
| price / compareAt | Number |
| pages, readTime | Number, Plain Text |
| category | Option: Home Safety, Business & Hustle, Personal Finance, Health & Family |
| urgency | Plain Text |
| bullets | Formatted Text (bulleted list) |
| checkoutUrl | Link |
| pdf | File |
| status | Framer's built-in Draft / Published |
