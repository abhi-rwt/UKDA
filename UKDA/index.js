/* =========================================================
   UKDA — clothing store server
   Express + (MongoDB ya file store, db.js dekho)
   ========================================================= */
require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const db = require("./db");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

/* ---------------- config ---------------- */
const FREE_SHIP_ABOVE = 999;
const SHIPPING_FEE = 79;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "ukda-admin";

const adminTokens = new Set();

/* ---------------- helpers ---------------- */
function requireAdmin(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.replace("Bearer ", "").trim();
  if (!token || !adminTokens.has(token)) {
    return res.status(401).json({ ok: false, error: "Admin login required" });
  }
  next();
}

const money = (n) => Math.round(Number(n) || 0);

/* ---------------- public API ---------------- */
app.get("/api/health", (req, res) => res.json({ ok: true, store: "UKDA" }));

app.get("/api/config", (req, res) => {
  res.json({
    freeShipAbove: FREE_SHIP_ABOVE,
    shippingFee: SHIPPING_FEE,
    razorpayKey: process.env.RAZORPAY_KEY_ID || null,
    whatsapp: (process.env.WHATSAPP_NUMBER || "").replace(/\D/g, "")
  });
});

/* ---------------- coupons ---------------- */
const COUPONS = {
  FIRST10: { type: "percent", value: 10, max: 200, minOrder: 499, label: "10% off (up to ₹200)" },
  UKDA50:  { type: "flat", value: 50, max: 50, minOrder: 299, label: "₹50 off" }
};

function couponDiscount(code, subtotal) {
  const c = COUPONS[String(code || "").toUpperCase().trim()];
  if (!c) return { ok: false, error: "Invalid coupon code" };
  if (subtotal < c.minOrder) return { ok: false, error: `Coupon needs a minimum order of ₹${c.minOrder}` };
  const off = c.type === "percent"
    ? Math.min(c.max, Math.round(subtotal * c.value / 100))
    : Math.min(c.max, c.value);
  return { ok: true, code: String(code).toUpperCase().trim(), discount: off, label: c.label };
}

app.post("/api/coupon", (req, res) => {
  const subtotal = Math.round(Number((req.body || {}).subtotal) || 0);
  const r = couponDiscount((req.body || {}).code, subtotal);
  if (!r.ok) return res.json({ ok: false, error: r.error });
  res.json({ ok: true, code: r.code, discount: r.discount, label: r.label });
});

/* ---------------- auth (sign in) ---------------- */
const AUTH_SECRET = process.env.AUTH_SECRET || "ukda-dev-secret-change-me";

function makeToken(userId) {
  const payload = Buffer.from(String(userId)).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  return payload + "." + sig;
}

function userIdFromToken(token) {
  try {
    const [payload, sig] = String(token || "").split(".");
    if (!payload || !sig) return null;
    const expected = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
    if (sig !== expected) return null;
    return Buffer.from(payload, "base64url").toString("utf8");
  } catch (e) {
    return null;
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString("hex");
}

app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, email, phone, password } = req.body || {};
    const n = String(name || "").trim();
    const e = String(email || "").toLowerCase().trim();
    const ph = String(phone || "").trim();
    const pw = String(password || "");

    if (n.length < 2) return res.json({ ok: false, error: "Please enter your name" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return res.json({ ok: false, error: "Enter a valid email" });
    if (ph && !/^[6-9]\d{9}$/.test(ph)) return res.json({ ok: false, error: "Enter a valid 10-digit mobile number" });
    if (pw.length < 6) return res.json({ ok: false, error: "Password must be at least 6 characters" });

    const existing = await db.findUserByEmail(e);
    if (existing) return res.json({ ok: false, error: "This email is already registered. Please sign in." });

    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(pw, salt);
    const user = await db.createUser({ name: n, email: e, phone: ph, passwordHash, salt });

    res.json({ ok: true, token: makeToken(user.id), user });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ ok: false, error: "Could not create the account" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const e = String(email || "").toLowerCase().trim();
    const pw = String(password || "");
    const u = await db.findUserByEmail(e);
    if (!u) return res.json({ ok: false, error: "No account found with this email" });

    const check = hashPassword(pw, u.salt);
    if (check !== u.passwordHash) return res.json({ ok: false, error: "Wrong password" });

    res.json({ ok: true, token: makeToken(u.id), user: { id: String(u.id || u._id), name: u.name, email: u.email, phone: u.phone } });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ ok: false, error: "Could not sign in" });
  }
});

app.get("/api/auth/me", async (req, res) => {
  try {
    const token = (req.headers.authorization || "").replace("Bearer ", "").trim();
    const uid = userIdFromToken(token);
    if (!uid) return res.status(401).json({ ok: false, error: "Not signed in" });
    const user = await db.getUserById(uid);
    if (!user) return res.status(401).json({ ok: false, error: "Account not found" });
    res.json({ ok: true, user });
  } catch (err) {
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

/* ---------------- online payment (Razorpay, optional) ---------------- */
app.post("/api/payment/create-order", async (req, res) => {
  try {
    const key = process.env.RAZORPAY_KEY_ID;
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key || !secret) return res.json({ ok: false, error: "Online payment is not configured" });

    const amount = Math.round(Number((req.body || {}).amount) || 0);
    if (amount < 1) return res.json({ ok: false, error: "Invalid amount" });

    const auth = Buffer.from(key + ":" + secret).toString("base64");
    const r = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Basic " + auth },
      body: JSON.stringify({ amount: amount * 100, currency: "INR", receipt: "ukda_" + Date.now() })
    });
    const data = await r.json();
    if (!r.ok) return res.json({ ok: false, error: data.error?.description || "Could not start payment" });

    res.json({ ok: true, key, orderId: data.id, amount: data.amount });
  } catch (err) {
    console.error("Payment order error:", err);
    res.status(500).json({ ok: false, error: "Could not start payment" });
  }
});

app.post("/api/payment/verify", (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) return res.json({ ok: false, error: "Online payment is not configured" });

    const expected = crypto.createHmac("sha256", secret)
      .update(String(razorpay_order_id) + "|" + String(razorpay_payment_id))
      .digest("hex");

    if (expected !== razorpay_signature) return res.json({ ok: false, error: "Payment verification failed" });
    res.json({ ok: true, paymentId: razorpay_payment_id });
  } catch (err) {
    res.status(500).json({ ok: false, error: "Verification error" });
  }
});

app.get("/api/categories", async (req, res) => {
  try {
    res.json({ ok: true, categories: await db.categories() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.get("/api/tree", async (req, res) => {
  try {
    res.json({ ok: true, tree: await db.tree() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.get("/api/products", async (req, res) => {
  try {
    const products = await db.listProducts({
      category: req.query.category,
      session: req.query.session,
      gender: req.query.gender,
      age: req.query.age,
      wear: req.query.wear,
      type: req.query.type,
      q: req.query.q,
      sort: req.query.sort
    });
    res.json({ ok: true, products });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.get("/api/products/:slug", async (req, res) => {
  try {
    const product = await db.getProduct(req.params.slug);
    if (!product) return res.status(404).json({ ok: false, error: "Product not found" });
    res.json({ ok: true, product });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

/* ---------------- orders ---------------- */
app.post("/api/orders", async (req, res) => {
  try {
    const { customer = {}, items = [], payment, coupon } = req.body || {};

    const name = String(customer.name || "").trim();
    const phone = String(customer.phone || "").trim();
    const address = String(customer.address || "").trim();
    const city = String(customer.city || "").trim();
    const state = String(customer.state || "").trim();
    const pincode = String(customer.pincode || "").trim();

    if (!name) return res.json({ ok: false, error: "Please enter your name" });
    if (!/^[6-9]\d{9}$/.test(phone)) return res.json({ ok: false, error: "Enter a valid 10-digit mobile number" });
    if (address.length < 10) return res.json({ ok: false, error: "Please enter your full address" });
    if (!city) return res.json({ ok: false, error: "Please enter your city" });
    if (!state) return res.json({ ok: false, error: "Please enter your state" });
    if (!/^\d{6}$/.test(pincode)) return res.json({ ok: false, error: "Enter a valid 6-digit pincode" });
    if (!Array.isArray(items) || items.length === 0) return res.json({ ok: false, error: "Your bag is empty" });
    if (!["COD", "UPI", "ONLINE"].includes(payment)) return res.json({ ok: false, error: "Choose a payment method" });

    // Price server se aate hain — client ke bheje price pe bharosa nahi
    const priced = [];
    for (const it of items) {
      const p = await db.getProduct(it.slug);
      if (!p || p.active === false) return res.json({ ok: false, error: `"${it.name || it.slug}" is no longer available` });
      if (p.stock <= 0) return res.json({ ok: false, error: `"${p.name}" is out of stock` });

      const qty = Math.max(1, Math.min(10, Number(it.qty) || 1));
      const size = String(it.size || (p.sizes && p.sizes[0]) || "Free Size");

      priced.push({ slug: p.slug, name: p.name, size, qty, price: p.price });
    }

    const subtotal = priced.reduce((s, i) => s + i.price * i.qty, 0);

    // coupon (server pe hi check hota hai)
    let discount = 0, couponCode = "";
    if (coupon) {
      const r = couponDiscount(coupon, subtotal);
      if (!r.ok) return res.json({ ok: false, error: r.error });
      discount = r.discount;
      couponCode = r.code;
    }

    const payable = subtotal - discount;
    const shipping = payable >= FREE_SHIP_ABOVE ? 0 : SHIPPING_FEE;
    const total = payable + shipping;

    const order = await db.createOrder({
      customer: { name, phone, address, city, state, pincode },
      items: priced,
      payment,
      subtotal,
      discount,
      coupon: couponCode,
      shipping,
      total
    });

    res.json({ ok: true, orderId: order.orderId, total, subtotal, shipping, discount });

  } catch (err) {
    console.error("Order error:", err);
    res.status(500).json({ ok: false, error: "Could not place the order, please try again" });
  }
});

/* ---------------- order tracking (public) ---------------- */
app.get("/api/orders/track/:orderId", async (req, res) => {
  try {
    const code = String(req.params.orderId || "").trim().toUpperCase();
    const phone = String(req.query.phone || "").replace(/\D/g, "").slice(-10);

    if (!code) return res.json({ ok: false, error: "Enter your order ID" });

    const orders = await db.listOrders();
    const o = orders.find(x => String(x.orderId || "").toUpperCase() === code);
    if (!o) return res.status(404).json({ ok: false, error: "No order found with this ID" });

    if (phone && !String((o.customer || {}).phone || "").endsWith(phone)) {
      return res.status(403).json({ ok: false, error: "Phone number does not match this order" });
    }

    res.json({
      ok: true,
      order: {
        orderId: o.orderId,
        status: o.status || "New",
        createdAt: o.createdAt,
        total: o.total,
        payment: o.payment,
        items: (o.items || []).map(i => ({ name: i.name, size: i.size, qty: i.qty, price: i.price }))
      }
    });
  } catch (err) {
    console.error("Track error:", err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

/* ---------------- admin ---------------- */
app.post("/api/admin/login", (req, res) => {
  const password = String((req.body || {}).password || "");
  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ ok: false, error: "Wrong password" });
  }
  const token = crypto.randomBytes(24).toString("hex");
  adminTokens.add(token);
  res.json({ ok: true, token });
});

app.get("/api/admin/orders", requireAdmin, async (req, res) => {
  try {
    res.json({ ok: true, orders: await db.listOrders() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.patch("/api/admin/orders/:id", requireAdmin, async (req, res) => {
  try {
    const status = String((req.body || {}).status || "");
    const allowed = ["New", "Confirmed", "Packed", "Shipped", "Delivered", "Cancelled"];
    if (!allowed.includes(status)) return res.json({ ok: false, error: "Invalid status" });

    const done = await db.updateOrderStatus(req.params.id, status);
    if (!done) return res.status(404).json({ ok: false, error: "Order not found" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.get("/api/admin/products", requireAdmin, async (req, res) => {
  try {
    const products = await db.listProducts({});
    res.json({ ok: true, products });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.patch("/api/admin/products/:id", requireAdmin, async (req, res) => {
  try {
    const patch = req.body || {};
    if (patch.price !== undefined) patch.price = money(patch.price);
    if (patch.mrp !== undefined) patch.mrp = money(patch.mrp);
    if (patch.stock !== undefined) patch.stock = Math.max(0, money(patch.stock));

    const done = await db.updateProduct(req.params.id, patch);
    if (!done) return res.status(404).json({ ok: false, error: "Product not found" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.post("/api/admin/products", requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.name || !body.price) return res.json({ ok: false, error: "Name and price are required" });
    const product = await db.createProduct(body);
    res.json({ ok: true, product });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

app.delete("/api/admin/products/:id", requireAdmin, async (req, res) => {
  try {
    const done = await db.deleteProduct(req.params.id);
    if (!done) return res.status(404).json({ ok: false, error: "Product not found" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: "Server error" });
  }
});

/* ---------------- start ---------------- */
const PORT = process.env.PORT || 3000;

db.init()
  .then(() => {
    console.log(`🟢 Store data ready (${db.useMongo ? "MongoDB" : "file store"})`);
  })
  .catch((err) => {
    console.error("🔴 Data store connection failed:", err.message);
    console.error("   Store chalu rahega, par products/orders kaam nahi karenge.");
  });

app.listen(PORT, () => {
  console.log(`🛍️  UKDA running on http://localhost:${PORT}`);
});
