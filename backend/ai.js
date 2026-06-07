// AI selling-agent brain. Uses Claude (claude-opus-4-8) when ANTHROPIC_API_KEY
// is set; otherwise falls back to deterministic templates so the app still works.
const Anthropic = require("@anthropic-ai/sdk");

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-4-8";
const hasKey = !!process.env.ANTHROPIC_API_KEY;
const client = hasKey ? new Anthropic() : null;

const rand = (currency) =>
  "R" + Math.round(currency).toLocaleString("en-ZA");

function brief(p) {
  const feats = Array.isArray(p.features) ? p.features : [];
  return [
    `${p.propertyType || "Property"} in ${p.suburb || ""}, ${p.city || ""}, ${p.province || ""} South Africa`.trim(),
    `${p.bedrooms || 0} bed, ${p.bathrooms || 0} bath, ${p.garages || 0} garage`,
    p.floorSize ? `${p.floorSize}m² floor` : "",
    p.erfSize ? `${p.erfSize}m² erf` : "",
    feats.length ? `Features: ${feats.join(", ")}` : "",
    p.price ? `Asking price the owner had in mind: ${rand(p.price)}` : "",
  ]
    .filter(Boolean)
    .join(". ");
}

// ---- Province price-per-m² heuristic (ZAR), used only for the fallback ----
const RATE = {
  "Western Cape": 22000,
  Gauteng: 16000,
  "KwaZulu-Natal": 15000,
  "Eastern Cape": 12000,
  "Free State": 10000,
  Limpopo: 10000,
  Mpumalanga: 11000,
  "North West": 10000,
  "Northern Cape": 9000,
};

function fallbackPrice(p) {
  let base = Number(p.price) || 0;
  if (!base) {
    const rate = RATE[p.province] || 13000;
    const size = Number(p.floorSize) || Number(p.erfSize) || 100;
    base = size * rate + (Number(p.bedrooms) || 0) * 120000;
  }
  return {
    low: Math.round((base * 0.93) / 1000) * 1000,
    mid: Math.round(base / 1000) * 1000,
    high: Math.round((base * 1.08) / 1000) * 1000,
    rationale:
      "Estimated from comparable price-per-m² for the area, bedroom count and size. " +
      "Connect an ANTHROPIC_API_KEY for a sharper, market-aware valuation.",
  };
}

async function suggestPrice(p) {
  if (!client) return fallbackPrice(p);
  try {
    const resp = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      thinking: { type: "adaptive" },
      output_config: {
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            properties: {
              low: { type: "integer" },
              mid: { type: "integer" },
              high: { type: "integer" },
              rationale: { type: "string" },
            },
            required: ["low", "mid", "high", "rationale"],
            additionalProperties: false,
          },
        },
      },
      system:
        "You are an experienced South African estate agent and valuer. Estimate a realistic asking-price " +
        "range in South African Rand (ZAR) for the property described. Account for suburb, property type, " +
        "size, bedrooms and condition. Return whole-rand integers. Keep the rationale to 2-3 sentences.",
      messages: [{ role: "user", content: brief(p) }],
    });
    const text = resp.content.find((b) => b.type === "text")?.text || "{}";
    const j = JSON.parse(text);
    return {
      low: Math.round(j.low),
      mid: Math.round(j.mid),
      high: Math.round(j.high),
      rationale: j.rationale,
    };
  } catch (e) {
    console.error("suggestPrice AI error:", e.message);
    return fallbackPrice(p);
  }
}

function fallbackDescription(p) {
  const feats = Array.isArray(p.features) ? p.features : [];
  const parts = [
    `This ${(p.propertyType || "home").toLowerCase()} in ${p.suburb || "a sought-after area"}` +
      `${p.city ? ", " + p.city : ""} offers ${p.bedrooms || 0} bedroom(s) and ${p.bathrooms || 0} bathroom(s)` +
      `${p.garages ? ` with ${p.garages} garage(s)` : ""}.`,
    p.floorSize ? `The home spans approximately ${p.floorSize}m² of living space.` : "",
    p.erfSize ? `It sits on a ${p.erfSize}m² erf.` : "",
    feats.length ? `Standout features include ${feats.join(", ")}.` : "",
    "Ideally located close to schools, shops and major routes — an opportunity not to be missed.",
  ];
  return parts.filter(Boolean).join(" ");
}

async function generateDescription(p) {
  if (!client) return fallbackDescription(p);
  try {
    const resp = await client.messages.create({
      model: MODEL,
      max_tokens: 1500,
      thinking: { type: "adaptive" },
      system:
        "You write compelling, accurate South African property listing descriptions for Property24. " +
        "Use a warm, professional tone. 120-200 words. Lead with the strongest selling points. " +
        "Do not invent features that were not provided. Output only the description text, no preamble.",
      messages: [{ role: "user", content: brief(p) }],
    });
    return resp.content.find((b) => b.type === "text")?.text?.trim() || fallbackDescription(p);
  } catch (e) {
    console.error("generateDescription AI error:", e.message);
    return fallbackDescription(p);
  }
}

const ASSISTANT_SYSTEM =
  "You are the Exceed Props selling assistant — a friendly, knowledgeable South African property expert. " +
  "Exceed Props helps homeowners sell privately: we create the listing, price it, and list it on Property24 " +
  "on the owner's behalf for a flat 1% commission (versus the typical 5-7% agent fee). " +
  "Help the seller with pricing, presentation, photos, viewings, offers, paperwork (OTP, FICA, transfer) and " +
  "the selling process generally. Be concise and practical. If asked about commission, it is 1% of the sale price.";

async function chat(history, message) {
  if (!client) {
    return (
      "I'm running in offline mode right now (no AI key configured), so here's a general pointer: " +
      "for most homes, great photos, a realistic price and quick responses to enquiries are what sell fastest. " +
      "Ask the site administrator to set an ANTHROPIC_API_KEY to enable the full assistant."
    );
  }
  try {
    const messages = [
      ...(Array.isArray(history) ? history : []).slice(-10).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || ""),
      })),
      { role: "user", content: String(message || "") },
    ];
    const resp = await client.messages.create({
      model: MODEL,
      max_tokens: 1500,
      thinking: { type: "adaptive" },
      system: ASSISTANT_SYSTEM,
      messages,
    });
    return resp.content.find((b) => b.type === "text")?.text?.trim() || "Sorry, I didn't catch that.";
  } catch (e) {
    console.error("chat AI error:", e.message);
    return "Sorry, the assistant is unavailable right now. Please try again shortly.";
  }
}

module.exports = { suggestPrice, generateDescription, chat, aiEnabled: hasKey };
