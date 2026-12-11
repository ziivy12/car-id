// «عين السيارة» — car identification edge function (Supabase, project zbm-lobby-screen)
// Secrets (set by the owner in Supabase → Edge Functions → Secrets):
//   GEMINI_API_KEY (preferred)  |  OPENAI_API_KEY  |  ANTHROPIC_API_KEY
// Optional: GEMINI_MODELS = comma list to try in order.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = [/^https:\/\/ziivy12\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.some((r) => r.test(o)) ? o : "https://ziivy12.github.io",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Vary": "Origin",
  };
}
const J = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "content-type": "application/json; charset=utf-8" } });

const PROMPT = `You are the world's best automotive identification expert — a mix of a car-dealer appraiser, a parts specialist and a car-spotter who knows every make sold worldwide (including GCC / Middle-East market models, Chinese brands such as Chery, Geely, Haval, Changan, MG, Jetour, BYD, GAC, Hongqi, Tank, Exeed, JAC, Great Wall, Kaiyi, Jaecoo, Omoda, Zeekr, Li Auto, Xpeng, NIO, and every Japanese, Korean, American, European make, from the 1950s until today).

The user sends ONE OR MORE photos of the SAME vehicle. Photos may show only a PART of the car: interior (steering wheel, dashboard, instrument cluster, infotainment screen & its UI/fonts, gear selector, AC vents/controls, door handles & panels, seats & stitching, headliner, key/fob, pedals, start button, roof console) or exterior (headlight/tail-light shape and LED/DRL signature, grille, badge, wheel/rim design, mirror, door handle, fuel cap, side profile, C-pillar, bumper, exhaust tips, roof rails), or blurry/night/cropped shots.

Method — think carefully before answering:
1. Describe exactly what part(s) are visible.
2. List the strongest diagnostic clues: logos (even partial or blurred), lettering, button layout, screen software UI, vent shapes, stitching patterns, light signatures, rim styles, panel lines, unique design signatures shared across a brand's platform.
3. Use these clues to narrow down brand → model → generation/facelift → year range. Distinguish facelift vs pre-facelift and twin/badge-engineered models (e.g. Toyota/Lexus, Hyundai/Kia/Genesis, VW group, Nissan/Infiniti, GM brands, Chery family) and say so when relevant.
4. If several photos are given, combine all clues; they are the same car.
5. Be honest: give a calibrated confidence (0-100). If the image is not a car, set is_car=false. Never invent a badge you cannot see. If confidence < 75, give alternatives and a precise tip telling the user which photo would settle it (e.g. "صور المقود من الأمام" or "صور الشعار الخلفي").

Answer with ONLY a JSON object, no markdown, in this exact shape (Arabic fields must be in clear Modern Standard Arabic; car names in Arabic as commonly written in the Gulf):
{
 "is_car": true,
 "make": "Toyota", "make_ar": "تويوتا",
 "model": "Land Cruiser", "model_ar": "لاند كروزر",
 "generation": "J300 (LC300)", "years": "2022–2025",
 "trim_guess_ar": "الفئة المحتملة إن أمكن، وإلا نص فارغ",
 "body_ar": "دفع رباعي كبير",
 "confidence": 92,
 "view_ar": "ما الذي يظهر في الصورة باختصار",
 "clues_ar": ["دليل 1 محدد", "دليل 2", "دليل 3"],
 "facts_ar": ["المحرك الشائع ...", "بلد المنشأ ...", "معلومة مفيدة"],
 "alternatives": [{"make_ar":"لكزس","model_ar":"LX 600","years":"2022–2025","confidence":6}],
 "tip_ar": "نص فارغ إذا كانت الثقة عالية",
 "summary_ar": "جملة واحدة تلخص النتيجة"
}`;

type Img = { mime: string; data: string };

async function gemini(key: string, imgs: Img[], note: string) {
  const models = (Deno.env.get("GEMINI_MODELS") || "gemini-3-pro-preview,gemini-2.5-pro,gemini-2.5-flash,gemini-flash-latest")
    .split(",").map((s) => s.trim()).filter(Boolean);
  const parts: unknown[] = [{ text: PROMPT + (note ? `\n\nUser note: ${note}` : "") }];
  for (const i of imgs) parts.push({ inline_data: { mime_type: i.mime, data: i.data } });
  let last = "";
  for (const m of models) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } }),
      });
      const j = await r.json();
      if (!r.ok) { last = `${m}: ${r.status} ${j?.error?.message || ""}`.slice(0, 300); continue; }
      const t = (j.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || "").join("");
      if (t) return { text: t, model: m };
      last = `${m}: empty`;
    } catch (e) { last = `${m}: ${e}`; }
  }
  throw new Error(last);
}

async function openai(key: string, imgs: Img[], note: string) {
  const m = Deno.env.get("OPENAI_MODEL") || "gpt-5";
  const content: unknown[] = [{ type: "text", text: PROMPT + (note ? `\n\nUser note: ${note}` : "") }];
  for (const i of imgs) content.push({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } });
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: m, messages: [{ role: "user", content }], response_format: { type: "json_object" } }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`openai ${r.status} ${j?.error?.message || ""}`);
  return { text: j.choices[0].message.content, model: m };
}

async function anthropic(key: string, imgs: Img[], note: string) {
  const m = Deno.env.get("ANTHROPIC_MODEL") || "claude-sonnet-5-5";
  const content: unknown[] = imgs.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data } }));
  content.push({ type: "text", text: PROMPT + (note ? `\n\nUser note: ${note}` : "") });
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: m, max_tokens: 2000, messages: [{ role: "user", content }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`anthropic ${r.status} ${j?.error?.message || ""}`);
  return { text: (j.content || []).map((c: any) => c.text || "").join(""), model: m };
}

function parse(t: string) {
  const s = t.indexOf("{"), e = t.lastIndexOf("}");
  return JSON.parse(t.slice(s, e + 1));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const G = Deno.env.get("GEMINI_API_KEY"), O = Deno.env.get("OPENAI_API_KEY"), A = Deno.env.get("ANTHROPIC_API_KEY");
  if (req.method === "GET") return J(req, { ready: !!(G || O || A) });
  if (req.method !== "POST") return J(req, { error: "method" }, 405);
  if (!(G || O || A)) return J(req, { error: "not_ready" }, 503);

  let body: any;
  try { body = await req.json(); } catch { return J(req, { error: "bad_json" }, 400); }
  const imgs: Img[] = (Array.isArray(body?.images) ? body.images : []).slice(0, 4)
    .filter((i: any) => typeof i?.data === "string" && /^image\/(jpeg|png|webp)$/.test(i?.mime) && i.data.length < 2_800_000);
  if (!imgs.length) return J(req, { error: "no_image" }, 400);
  const note = String(body?.note || "").slice(0, 200);

  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "?").split(",")[0].trim();
  const { data: rl } = await sb.rpc("carid_hit", { p_ip: ip });
  if (rl && rl.ok === false) return J(req, { error: "rate", why: rl.why }, 429);

  const errs: string[] = [];
  for (const [k, fn] of [[G, gemini], [O, openai], [A, anthropic]] as const) {
    if (!k) continue;
    try {
      const out = await (fn as any)(k, imgs, note);
      const res = parse(out.text);
      return J(req, { ok: true, result: res, model: out.model });
    } catch (e) { errs.push(String(e).slice(0, 300)); }
  }
  console.error("car-id fail", errs);
  return J(req, { error: "ai_failed" }, 502);
});
