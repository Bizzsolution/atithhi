// AtithiBook admin: free picture search for QR cards (v5.61.0)
// No npm dependencies, no key, no environment variable needed.
//
// ?q=words&page=1  → pictures from Openverse (openverse.org), ONLY CC0 and
//                    Public Domain, so they may be printed for a hotel.
// ?img=<id>&s=t|f  → that picture (t = thumbnail, f = full size).
//
// The panel's Content-Security-Policy does not allow outside picture hosts,
// so both go through here. Only Openverse can be reached: the caller sends a
// word or a picture id, never a URL.

const API = "https://api.openverse.org/v1/images/";
const UA = "AtithiBook-QR-Cards/1.0 (+https://github.com/Bizzsolution/atithhi)";
const MAX = 4.2 * 1024 * 1024; // Netlify allows 6 MB per answer after base64
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const hits = new Map();
function allowed(event, kind, max) {
  const h = event.headers || {}, k = kind + ":" + String(h["x-nf-client-connection-ip"] || "x").slice(0, 64), now = Date.now();
  if (hits.size > 3000) hits.clear();
  const a = (hits.get(k) || []).filter(t => now - t < 60000);
  if (a.length >= max) return false;
  a.push(now); hits.set(k, a); return true;
}
const json = (statusCode, o) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, body: JSON.stringify(o) });
const get = (u, ms) => fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(ms) });
const BUSY = "Free search abhi busy hai. 1-2 minute baad dobara dabao, ya neeche Google / Pinterest se dhoondo.";

async function picture(id, full) {
  const r = await get(API + id + "/thumb/" + (full ? "?full_size=true&compressed=true" : ""), full ? 8000 : 6000);
  if (!r.ok) return { status: r.status };
  const type = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!/^image\/(jpeg|png|webp)$/.test(type) || Number(r.headers.get("content-length") || 0) > MAX) return { status: 415 };
  const b = Buffer.from(await r.arrayBuffer());
  return b.length > MAX ? { status: 413 } : { type, b };
}

export async function handler(event) {
  if (event.httpMethod !== "GET") return json(405, { error: "Method not allowed" });
  const site = (event.headers || {})["sec-fetch-site"];
  if (site && site !== "same-origin") return json(403, { error: "Not allowed" });
  const p = event.queryStringParameters || {};
  try {
    if (p.img !== undefined) {
      if (!ID.test(String(p.img))) return json(400, { error: "Galat picture id" });
      if (!allowed(event, "i", 150)) return json(429, { error: BUSY });
      let o = await picture(p.img, p.s === "f");
      if (!o.b && p.s === "f") o = await picture(p.img, false);
      if (!o.b) return json(o.status === 429 ? 429 : 502, { error: o.status === 429 ? BUSY : "Ye picture nahi khul rahi. Dusri chuno." });
      return { statusCode: 200, isBase64Encoded: true, headers: { "Content-Type": o.type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" }, body: o.b.toString("base64") };
    }
    const q = String(p.q || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80);
    if (!q) return json(400, { error: "Kya dhoondna hai, likho." });
    if (!allowed(event, "q", 15)) return json(429, { error: BUSY });
    const page = Math.max(1, Math.min(12, parseInt(p.page, 10) || 1));
    const r = await get(API + "?" + new URLSearchParams({ q, page: String(page), page_size: "12", license: "cc0,pdm", mature: "false" }), 8000);
    if (r.status === 429) return json(429, { error: BUSY });
    if (!r.ok) return json(502, { error: BUSY });
    const d = await r.json();
    const items = (Array.isArray(d.results) ? d.results : []).filter(x => x && ID.test(String(x.id)) && /^(cc0|pdm)$/.test(x.license)).map(x => ({
      id: x.id, title: String(x.title || "").slice(0, 90), by: String(x.creator || "").slice(0, 60), lic: x.license === "cc0" ? "CC0" : "Public Domain",
      page: /^https:\/\//.test(x.foreign_landing_url || "") ? x.foreign_landing_url : "", w: Number(x.width) || 0, h: Number(x.height) || 0
    }));
    return json(200, { items, more: page < Math.min(12, Number(d.page_count) || 0) });
  } catch (e) {
    return json(502, { error: BUSY });
  }
}
