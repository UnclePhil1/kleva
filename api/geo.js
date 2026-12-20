// Vercel Edge Function: tells the page which country the visitor is in.
// Vercel adds the x-vercel-ip-country header to every request for free.
export const config = { runtime: "edge" };

export default function handler(request) {
  const country = (request.headers.get("x-vercel-ip-country") || "").toUpperCase();
  return new Response(JSON.stringify({ country: /^[A-Z]{2}$/.test(country) ? country : "" }), {
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
  });
}
