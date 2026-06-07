// Exceed Props — a 1% selling agent that lists your home on Property24.
const express = require("express");
const cors = require("cors");
const path = require("path");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const dbmod = require("./db");
const { run, get, all } = dbmod;
const ai = require("./ai");
const p24 = require("./property24");

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.SECRET || "change_me_in_production";
const COMMISSION_RATE = Number(process.env.COMMISSION_RATE || 1.0); // percent

app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "../frontend")));

// ---------- helpers ----------
function sign(user) {
  return jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: "7d" });
}
function auth(req, res, next) {
  const t = req.headers.authorization?.split(" ")[1];
  if (!t) return res.status(401).json({ error: "Not signed in" });
  jwt.verify(t, SECRET, (e, u) => {
    if (e) return res.status(403).json({ error: "Session expired" });
    req.user = u;
    next();
  });
}
function adminOnly(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Admins only" });
  next();
}
const PROP_FIELDS = [
  "title", "propertyType", "address", "suburb", "city", "province", "postalCode",
  "bedrooms", "bathrooms", "garages", "erfSize", "floorSize", "price", "description",
];
function shapeProperty(row) {
  if (!row) return row;
  const out = { ...row };
  try { out.features = JSON.parse(row.features || "[]"); } catch { out.features = []; }
  try { out.images = JSON.parse(row.images || "[]"); } catch { out.images = []; }
  out.commissionDue = row.salePrice ? Math.round((row.salePrice * (row.commissionRate || COMMISSION_RATE)) / 100) : 0;
  delete out.p24Feed; // large; fetched separately
  return out;
}
async function ownedProperty(req, res) {
  const row = await get("SELECT * FROM properties WHERE id=?", [req.params.id]);
  if (!row) { res.status(404).json({ error: "Property not found" }); return null; }
  if (req.user.role !== "admin" && row.userId !== req.user.id) {
    res.status(403).json({ error: "Not your property" }); return null;
  }
  return row;
}

// ---------- public config ----------
app.get("/api/config", (req, res) =>
  res.json({
    aiEnabled: ai.aiEnabled,
    p24Live: p24.LIVE,
    agencyName: p24.AGENCY_NAME,
    commissionRate: COMMISSION_RATE,
  })
);

// ---------- auth ----------
app.post("/api/signup", async (req, res) => {
  const { email, password, name, phone } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Email and password required" });
  const exists = await get("SELECT id FROM users WHERE email=?", [email.toLowerCase()]);
  if (exists) return res.status(400).json({ error: "That email is already registered" });
  const hash = await bcrypt.hash(password, 10);
  const r = await run(
    "INSERT INTO users(email,password,name,phone,role) VALUES(?,?,?,?,'seller')",
    [email.toLowerCase(), hash, name || "", phone || ""]
  );
  const user = await get("SELECT id,email,name,phone,role FROM users WHERE id=?", [r.id]);
  res.json({ token: sign(user), user });
});

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body || {};
  const u = await get("SELECT * FROM users WHERE email=?", [(email || "").toLowerCase()]);
  if (!u) return res.status(400).json({ error: "No account with that email" });
  if (!(await bcrypt.compare(password || "", u.password)))
    return res.status(400).json({ error: "Incorrect password" });
  res.json({ token: sign(u), user: { id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role } });
});

app.get("/api/me", auth, async (req, res) => {
  const u = await get("SELECT id,email,name,phone,role FROM users WHERE id=?", [req.user.id]);
  res.json(u);
});

// ---------- properties ----------
app.get("/api/properties", auth, async (req, res) => {
  const rows = req.user.role === "admin"
    ? await all("SELECT * FROM properties ORDER BY updatedAt DESC")
    : await all("SELECT * FROM properties WHERE userId=? ORDER BY updatedAt DESC", [req.user.id]);
  res.json(rows.map(shapeProperty));
});

app.post("/api/properties", auth, async (req, res) => {
  const b = req.body || {};
  const r = await run(
    `INSERT INTO properties(userId,title,propertyType,address,suburb,city,province,postalCode,
      bedrooms,bathrooms,garages,erfSize,floorSize,price,description,features,images,commissionRate)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      req.user.id, b.title || "", b.propertyType || "House", b.address || "", b.suburb || "",
      b.city || "", b.province || "", b.postalCode || "",
      +b.bedrooms || 0, +b.bathrooms || 0, +b.garages || 0, +b.erfSize || 0, +b.floorSize || 0,
      +b.price || 0, b.description || "",
      JSON.stringify(Array.isArray(b.features) ? b.features : []),
      JSON.stringify(Array.isArray(b.images) ? b.images : []),
      COMMISSION_RATE,
    ]
  );
  const row = await get("SELECT * FROM properties WHERE id=?", [r.id]);
  res.json(shapeProperty(row));
});

app.get("/api/properties/:id", auth, async (req, res) => {
  const row = await ownedProperty(req, res);
  if (row) res.json(shapeProperty(row));
});

app.put("/api/properties/:id", auth, async (req, res) => {
  const row = await ownedProperty(req, res);
  if (!row) return;
  const b = req.body || {};
  const sets = [], params = [];
  for (const f of PROP_FIELDS) {
    if (f in b) { sets.push(`${f}=?`); params.push(b[f]); }
  }
  if ("features" in b) { sets.push("features=?"); params.push(JSON.stringify(b.features || [])); }
  if ("images" in b) { sets.push("images=?"); params.push(JSON.stringify(b.images || [])); }
  sets.push("updatedAt=datetime('now')");
  params.push(req.params.id);
  await run(`UPDATE properties SET ${sets.join(", ")} WHERE id=?`, params);
  res.json(shapeProperty(await get("SELECT * FROM properties WHERE id=?", [req.params.id])));
});

app.delete("/api/properties/:id", auth, async (req, res) => {
  const row = await ownedProperty(req, res);
  if (!row) return;
  await run("DELETE FROM properties WHERE id=?", [req.params.id]);
  await run("DELETE FROM inquiries WHERE propertyId=?", [req.params.id]);
  res.json({ ok: true });
});

// ---------- AI ----------
app.post("/api/ai/price", auth, async (req, res) => {
  res.json(await ai.suggestPrice(req.body || {}));
});
app.post("/api/ai/describe", auth, async (req, res) => {
  res.json({ description: await ai.generateDescription(req.body || {}) });
});
app.post("/api/ai/chat", auth, async (req, res) => {
  const { history, message } = req.body || {};
  res.json({ reply: await ai.chat(history, message) });
});

// ---------- mandate + Property24 submission ----------
app.post("/api/properties/:id/mandate", auth, async (req, res) => {
  const row = await ownedProperty(req, res);
  if (!row) return;
  const signer = (req.body?.signer || "").trim();
  if (!signer) return res.status(400).json({ error: "Please type your full name to accept the mandate" });
  await run(
    "UPDATE properties SET mandateAcceptedAt=datetime('now'), mandateSigner=?, updatedAt=datetime('now') WHERE id=?",
    [signer, row.id]
  );
  res.json(shapeProperty(await get("SELECT * FROM properties WHERE id=?", [row.id])));
});

app.post("/api/properties/:id/submit", auth, async (req, res) => {
  const row = await ownedProperty(req, res);
  if (!row) return;
  if (!row.mandateAcceptedAt) return res.status(400).json({ error: "Accept the 1% mandate before listing" });
  if (!row.price || row.price <= 0) return res.status(400).json({ error: "Set an asking price first" });
  if (!row.title || !row.suburb) return res.status(400).json({ error: "A title and suburb are required" });
  try {
    const result = await p24.submit(row);
    const status = result.live ? "submitted" : "live"; // sandbox auto-publishes for demo visibility
    await run(
      "UPDATE properties SET status=?, p24Reference=?, p24Url=?, p24Feed=?, updatedAt=datetime('now') WHERE id=?",
      [status, result.reference, result.url, result.feed, row.id]
    );
    res.json({
      ok: true,
      live: result.live,
      property: shapeProperty(await get("SELECT * FROM properties WHERE id=?", [row.id])),
    });
  } catch (e) {
    console.error("submit error:", e.message);
    res.status(502).json({ error: e.message });
  }
});

app.get("/api/properties/:id/feed.xml", auth, async (req, res) => {
  const row = await ownedProperty(req, res);
  if (!row) return;
  res.setHeader("Content-Type", "application/xml");
  res.send(row.p24Feed || p24.buildFeed(row));
});

// ---------- inquiries ----------
// Public: a buyer (or a Property24 lead webhook) submits an enquiry.
app.post("/api/properties/:id/inquiries", async (req, res) => {
  const row = await get("SELECT id FROM properties WHERE id=?", [req.params.id]);
  if (!row) return res.status(404).json({ error: "Property not found" });
  const b = req.body || {};
  if (!b.name && !b.email && !b.phone) return res.status(400).json({ error: "Leave a name and a way to reach you" });
  await run(
    "INSERT INTO inquiries(propertyId,name,email,phone,message,source) VALUES(?,?,?,?,?,?)",
    [row.id, b.name || "", b.email || "", b.phone || "", b.message || "", b.source || "website"]
  );
  res.json({ ok: true });
});

app.get("/api/properties/:id/inquiries", auth, async (req, res) => {
  const row = await ownedProperty(req, res);
  if (!row) return;
  res.json(await all("SELECT * FROM inquiries WHERE propertyId=? ORDER BY createdAt DESC", [row.id]));
});

// ---------- admin ----------
app.get("/api/admin/properties", auth, adminOnly, async (req, res) => {
  const rows = await all(
    `SELECT p.*, u.email AS ownerEmail, u.name AS ownerName, u.phone AS ownerPhone
     FROM properties p JOIN users u ON u.id=p.userId ORDER BY p.updatedAt DESC`
  );
  res.json(rows.map(shapeProperty));
});

app.put("/api/admin/properties/:id/status", auth, adminOnly, async (req, res) => {
  const row = await get("SELECT * FROM properties WHERE id=?", [req.params.id]);
  if (!row) return res.status(404).json({ error: "Property not found" });
  const b = req.body || {};
  const valid = ["draft", "submitted", "live", "sold", "withdrawn"];
  const sets = [], params = [];
  if (b.status && valid.includes(b.status)) { sets.push("status=?"); params.push(b.status); }
  if ("p24Reference" in b) { sets.push("p24Reference=?"); params.push(b.p24Reference); }
  if ("p24Url" in b) { sets.push("p24Url=?"); params.push(b.p24Url); }
  if ("salePrice" in b) { sets.push("salePrice=?"); params.push(+b.salePrice || 0); }
  if (!sets.length) return res.status(400).json({ error: "Nothing to update" });
  sets.push("updatedAt=datetime('now')");
  params.push(req.params.id);
  await run(`UPDATE properties SET ${sets.join(", ")} WHERE id=?`, params);
  res.json(shapeProperty(await get("SELECT * FROM properties WHERE id=?", [req.params.id])));
});

app.get("/api/admin/stats", auth, adminOnly, async (req, res) => {
  const counts = await all("SELECT status, COUNT(*) c FROM properties GROUP BY status");
  const sold = await get(
    "SELECT COUNT(*) n, COALESCE(SUM(salePrice),0) gross, COALESCE(SUM(salePrice*commissionRate/100),0) commission FROM properties WHERE status='sold'"
  );
  const sellers = await get("SELECT COUNT(*) n FROM users WHERE role='seller'");
  res.json({
    byStatus: counts.reduce((a, r) => ((a[r.status] = r.c), a), {}),
    soldCount: sold.n,
    grossSold: sold.gross,
    commissionEarned: Math.round(sold.commission),
    sellers: sellers.n,
  });
});

app.get("/api/admin/inquiries", auth, adminOnly, async (req, res) => {
  res.json(await all(
    `SELECT i.*, p.title AS propertyTitle FROM inquiries i
     JOIN properties p ON p.id=i.propertyId ORDER BY i.createdAt DESC`
  ));
});

// SPA-ish fallthrough to the landing page.
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "../frontend/index.html")));

dbmod.init().then(async () => {
  // Seed an admin if env credentials are provided and none exists yet.
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    const existing = await get("SELECT id FROM users WHERE email=?", [ADMIN_EMAIL.toLowerCase()]);
    if (!existing) {
      const hash = await bcrypt.hash(ADMIN_PASSWORD, 10);
      await run("INSERT INTO users(email,password,name,role) VALUES(?,?,?,'admin')",
        [ADMIN_EMAIL.toLowerCase(), hash, "Administrator"]);
      console.log("Seeded admin:", ADMIN_EMAIL);
    }
  }
  app.listen(PORT, () =>
    console.log(`Exceed Props running on :${PORT}  (AI: ${ai.aiEnabled ? "on" : "off"}, P24: ${p24.LIVE ? "live" : "sandbox"})`)
  );
});
