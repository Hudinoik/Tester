// Property24 syndication layer.
//
// Property24 ingests agency listings via a structured listing-import feed. Live
// syndication requires a registered-agency feed agreement and credentials, set
// through these env vars:
//   P24_FEED_ENDPOINT  - the listing-import URL P24 gives the agency
//   P24_API_KEY        - bearer token / feed key
//   P24_AGENCY_ID      - the agency (branch) id on Property24
//   P24_AGENCY_NAME    - display name (default "Exceed Props")
//
// When those are absent the module runs in SANDBOX mode: it still builds the
// exact payload that would be sent and returns a simulated reference, so the
// whole flow is exercisable end-to-end without a live P24 account.

const AGENCY_ID = process.env.P24_AGENCY_ID || "EXCEED";
const AGENCY_NAME = process.env.P24_AGENCY_NAME || "Exceed Props";
const ENDPOINT = process.env.P24_FEED_ENDPOINT || "";
const API_KEY = process.env.P24_API_KEY || "";
const LIVE = !!(ENDPOINT && API_KEY);

const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Build a Property24-compatible listing feed (XML) for one property.
function buildFeed(p) {
  const features = (() => {
    try {
      return JSON.parse(p.features || "[]");
    } catch {
      return [];
    }
  })();
  const images = (() => {
    try {
      return JSON.parse(p.images || "[]");
    } catch {
      return [];
    }
  })();
  const ref = p.p24Reference || `${AGENCY_ID}-${p.id}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<Property24Feed agencyId="${esc(AGENCY_ID)}" agencyName="${esc(AGENCY_NAME)}">
  <Listing reference="${esc(ref)}" action="${p.status === "withdrawn" ? "delete" : "publish"}">
    <ListingType>ForSale</ListingType>
    <PropertyType>${esc(p.propertyType)}</PropertyType>
    <Title>${esc(p.title)}</Title>
    <Description>${esc(p.description)}</Description>
    <Price currency="ZAR">${Math.round(Number(p.price) || 0)}</Price>
    <Location>
      <StreetAddress>${esc(p.address)}</StreetAddress>
      <Suburb>${esc(p.suburb)}</Suburb>
      <City>${esc(p.city)}</City>
      <Province>${esc(p.province)}</Province>
      <PostalCode>${esc(p.postalCode)}</PostalCode>
    </Location>
    <Details>
      <Bedrooms>${Number(p.bedrooms) || 0}</Bedrooms>
      <Bathrooms>${Number(p.bathrooms) || 0}</Bathrooms>
      <Garages>${Number(p.garages) || 0}</Garages>
      <ErfSize unit="sqm">${Number(p.erfSize) || 0}</ErfSize>
      <FloorSize unit="sqm">${Number(p.floorSize) || 0}</FloorSize>
    </Details>
    <Features>
${features.map((f) => `      <Feature>${esc(f)}</Feature>`).join("\n")}
    </Features>
    <Images>
${images.map((u, i) => `      <Image order="${i + 1}" url="${esc(u)}" />`).join("\n")}
    </Images>
  </Listing>
</Property24Feed>`;
}

// Submit the feed to Property24. Returns { live, reference, url, status }.
async function submit(p) {
  const feed = buildFeed(p);
  const reference = p.p24Reference || `${AGENCY_ID}-${p.id}`;

  if (!LIVE) {
    // Sandbox: pretend P24 accepted it and queued it for publication.
    return {
      live: false,
      reference,
      url: `https://www.property24.com/for-sale/${(p.suburb || "listing")
        .toLowerCase()
        .replace(/\s+/g, "-")}/${reference}`,
      status: "submitted",
      feed,
    };
  }

  // Live submission to the agency feed endpoint.
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/xml",
      Authorization: `Bearer ${API_KEY}`,
    },
    body: feed,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Property24 rejected the listing (${res.status}): ${body.slice(0, 300)}`);
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* feed APIs sometimes return plain text */
  }
  return {
    live: true,
    reference: data.reference || reference,
    url: data.url || "",
    status: "submitted",
    feed,
  };
}

module.exports = { buildFeed, submit, LIVE, AGENCY_NAME };
