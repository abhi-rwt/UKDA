/* =========================================================
   UKDA — data layer
   MONGO_URI ho to MongoDB (mongoose), warna data/db.json file.
   Isse local pe bina Atlas ke bhi store chal jaata hai.
   ========================================================= */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "data");
const FILE_DB = path.join(DATA_DIR, "db.json");
const SEED = path.join(DATA_DIR, "products.json");

const useMongo = !!process.env.MONGO_URI;

/* ---------------- file store ---------------- */
function readFileDb() {
  try {
    return JSON.parse(fs.readFileSync(FILE_DB, "utf8"));
  } catch (e) {
    return null;
  }
}

function writeFileDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE_DB, JSON.stringify(db, null, 2));
}

function ensureFileDb() {
  let db = readFileDb();
  if (!db) db = { products: [], orders: [] };
  if (!db.products || db.products.length === 0) {
    const seed = JSON.parse(fs.readFileSync(SEED, "utf8"));
    db.products = seed.map((p, i) => ({
      ...p,
      id: p.id || "p" + (i + 1),
      createdAt: p.createdAt || new Date().toISOString()
    }));
  }
  if (!db.orders) db.orders = [];
  if (!db.users) db.users = [];
  writeFileDb(db);
  return db;
}

/* ---------------- mongo store ---------------- */
let Product, Order, User;
if (useMongo) {
  const mongoose = require("mongoose");

  const productSchema = new mongoose.Schema({
    slug: { type: String, unique: true, required: true },
    name: String,
    session: String,
    gender: String,
    age: String,
    wear: String,
    type: String,
    category: String,
    price: Number,
    mrp: Number,
    sizes: [String],
    rating: Number,
    reviews: Number,
    badge: String,
    description: String,
    image: String,
    stock: { type: Number, default: 10 },
    active: { type: Boolean, default: true }
  }, { timestamps: true });

  const orderSchema = new mongoose.Schema({
    orderId: { type: String, unique: true },
    customer: { name: String, phone: String, address: String, city: String, state: String, pincode: String },
    items: [{ slug: String, name: String, size: String, qty: Number, price: Number }],
    subtotal: Number,
    shipping: Number,
    total: Number,
    payment: String,
    status: { type: String, default: "New" }
  }, { timestamps: true });

  const userSchema = new mongoose.Schema({
    name: String,
    email: { type: String, unique: true, lowercase: true },
    phone: String,
    passwordHash: String,
    salt: String,
    createdAt: { type: Date, default: Date.now }
  }, { timestamps: true });

  Product = mongoose.model("Product", productSchema);
  Order = mongoose.model("Order", orderSchema);
  User = mongoose.model("User", userSchema);
}

/* ---------------- helpers ---------------- */
const publicProduct = (p) => ({
  id: String(p.id || p._id),
  slug: p.slug,
  name: p.name,
  session: p.session || (p.age === "Kids" ? "Kids" : (p.gender === "Women" ? "Ladies" : "Men")),
  gender: p.gender || "",
  age: p.age || "",
  wear: p.wear || "",
  type: p.type || p.category || "",
  category: p.category || p.type || "",
  price: p.price,
  mrp: p.mrp,
  sizes: p.sizes,
  badge: p.badge || "",
  description: p.description || "",
  image: p.image,
  stock: p.stock,
  rating: p.rating || 0,
  reviews: p.reviews || 0,
  active: p.active !== false
});

/* ---------------- init ---------------- */
async function init() {
  if (!useMongo) {
    ensureFileDb();
    return;
  }
  const mongoose = require("mongoose");
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 });
  const count = await Product.countDocuments();
  if (count === 0) {
    const seed = JSON.parse(fs.readFileSync(SEED, "utf8"));
    await Product.insertMany(seed);
    console.log("Seeded", seed.length, "products");
  }
}

/* ---------------- products ---------------- */
async function listProducts({ category, session, gender, age, wear, type, q, sort } = {}) {
  let rows;
  if (useMongo) {
    rows = await Product.find({ active: true }).lean();
  } else {
    const db = ensureFileDb();
    rows = db.products.filter(p => p.active !== false);
  }

  if (session && session !== "All") {
    rows = rows.filter(p => (p.session || (p.age === "Kids" ? "Kids" : (p.gender === "Women" ? "Ladies" : "Men"))) === session);
  }
  if (gender && gender !== "All") rows = rows.filter(p => p.gender === gender);
  if (age && age !== "All") rows = rows.filter(p => p.age === age);
  if (wear && wear !== "All") rows = rows.filter(p => p.wear === wear);
  if (type && type !== "All") rows = rows.filter(p => (p.type || p.category) === type);

  if (category && category !== "All") {
    rows = rows.filter(p => p.category === category);
  }
  if (q) {
    const term = String(q).toLowerCase();
    rows = rows.filter(p =>
      [p.name, p.category, p.type, p.gender, p.age, p.wear, p.description]
        .some(v => String(v || "").toLowerCase().includes(term))
    );
  }
  if (sort === "price-low") rows.sort((a, b) => a.price - b.price);
  else if (sort === "price-high") rows.sort((a, b) => b.price - a.price);
  else if (sort === "new") rows.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  else rows.sort((a, b) => (a.mrp - a.price) - (b.mrp - b.price));

  return rows.map(publicProduct);
}

async function getProduct(slug) {
  if (useMongo) {
    const p = await Product.findOne({ slug }).lean();
    return p ? publicProduct(p) : null;
  }
  const db = ensureFileDb();
  const p = db.products.find(x => x.slug === slug);
  return p ? publicProduct(p) : null;
}

async function categories() {
  const rows = await listProducts();
  const set = [...new Set(rows.map(r => r.type || r.category))];
  return set;
}

// Full category tree for the collections page
async function tree() {
  const rows = await listProducts();
  const out = {};
  for (const p of rows) {
    const g = p.session || "Other";
    const w = p.wear || "Other";
    const t = p.type || p.category || "Other";
    out[g] = out[g] || {};
    out[g][w] = out[g][w] || {};
    out[g][w][t] = (out[g][w][t] || 0) + 1;
  }
  return out;
}

/* ---------------- orders ---------------- */
function newOrderId() {
  return "UKDA-" + crypto.randomBytes(2).toString("hex").toUpperCase() + Date.now().toString().slice(-4);
}

async function createOrder({ customer, items, payment, subtotal, shipping, total }) {
  const doc = {
    orderId: newOrderId(),
    customer,
    items,
    subtotal,
    shipping,
    total,
    payment,
    status: "New",
    createdAt: new Date().toISOString()
  };

  if (useMongo) {
    const created = await Order.create(doc);
    doc.id = String(created._id);
    return doc;
  }

  const db = ensureFileDb();
  doc.id = crypto.randomUUID();
  db.orders.unshift(doc);
  writeFileDb(db);
  return doc;
}

async function listOrders() {
  if (useMongo) {
    const rows = await Order.find().sort({ createdAt: -1 }).lean();
    return rows.map(o => ({ ...o, id: String(o._id) }));
  }
  return ensureFileDb().orders;
}

async function updateOrderStatus(id, status) {
  if (useMongo) {
    await Order.findByIdAndUpdate(id, { status });
    return true;
  }
  const db = ensureFileDb();
  const o = db.orders.find(x => x.id === id);
  if (!o) return false;
  o.status = status;
  writeFileDb(db);
  return true;
}

/* ---------------- admin product edits ---------------- */
async function updateProduct(id, patch) {
  const allowed = ["name", "category", "session", "gender", "age", "wear", "type", "price", "mrp", "stock", "badge", "description", "image", "active", "sizes"];
  const clean = {};
  for (const k of allowed) if (patch[k] !== undefined) clean[k] = patch[k];

  if (useMongo) {
    await Product.findByIdAndUpdate(id, clean);
    return true;
  }
  const db = ensureFileDb();
  const p = db.products.find(x => x.id === id);
  if (!p) return false;
  Object.assign(p, clean);
  writeFileDb(db);
  return true;
}

async function createProduct(data) {
  const base = {
    slug: data.slug || String(data.name || "product").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    name: data.name,
    category: data.category || data.type || "T-Shirts",
    session: data.session || "Ladies",
    gender: data.gender || "Women",
    age: data.age || "Adults",
    wear: data.wear || "Upper",
    type: data.type || data.category || "T-Shirts",
    price: Number(data.price) || 0,
    mrp: Number(data.mrp) || Number(data.price) || 0,
    sizes: Array.isArray(data.sizes) ? data.sizes : String(data.sizes || "S,M,L,XL").split(",").map(s => s.trim()),
    badge: data.badge || "",
    description: data.description || "",
    image: data.image || "img/oversized-cotton-tee.svg",
    stock: Number(data.stock) || 10,
    active: true
  };

  if (useMongo) {
    const created = await Product.create(base);
    return publicProduct(created.toObject());
  }
  const db = ensureFileDb();
  base.id = "p" + Date.now();
  base.createdAt = new Date().toISOString();
  db.products.push(base);
  writeFileDb(db);
  return publicProduct(base);
}

async function deleteProduct(id) {
  if (useMongo) {
    await Product.findByIdAndDelete(id);
    return true;
  }
  const db = ensureFileDb();
  const i = db.products.findIndex(x => x.id === id);
  if (i === -1) return false;
  db.products.splice(i, 1);
  writeFileDb(db);
  return true;
}

/* ---------------- users (sign in) ---------------- */
const publicUser = (u) => ({
  id: String(u.id || u._id),
  name: u.name || "",
  email: u.email || "",
  phone: u.phone || ""
});

async function findUserByEmail(email) {
  const e = String(email || "").toLowerCase().trim();
  if (useMongo) return User.findOne({ email: e }).lean();
  return ensureFileDb().users.find(u => u.email === e) || null;
}

async function createUser({ name, email, phone, passwordHash, salt }) {
  const doc = { name, email: String(email).toLowerCase().trim(), phone: phone || "", passwordHash, salt, createdAt: new Date().toISOString() };
  if (useMongo) {
    const created = await User.create(doc);
    return publicUser(created);
  }
  const db = ensureFileDb();
  doc.id = crypto.randomUUID();
  db.users.push(doc);
  writeFileDb(db);
  return publicUser(doc);
}

async function getUserById(id) {
  if (useMongo) {
    const u = await User.findById(id).lean();
    return u ? publicUser(u) : null;
  }
  const u = ensureFileDb().users.find(x => x.id === id);
  return u ? publicUser(u) : null;
}

module.exports = {
  useMongo,
  init,
  listProducts,
  getProduct,
  categories,
  tree,
  createOrder,
  listOrders,
  updateOrderStatus,
  updateProduct,
  createProduct,
  deleteProduct,
  findUserByEmail,
  createUser,
  getUserById
};
