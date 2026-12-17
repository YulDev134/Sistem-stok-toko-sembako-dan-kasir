const express = require("express");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const dataDir = path.join(__dirname, "data");
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "toko.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'Lainnya',
  unit TEXT DEFAULT 'pcs',
  purchase_price REAL NOT NULL DEFAULT 0,
  selling_price REAL NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice TEXT NOT NULL UNIQUE,
  total REAL NOT NULL,
  paid REAL NOT NULL,
  change_amount REAL NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL,
  product_id INTEGER,
  product_name TEXT NOT NULL,
  qty REAL NOT NULL,
  price REAL NOT NULL,
  subtotal REAL NOT NULL,
  FOREIGN KEY (sale_id) REFERENCES sales(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);
`);

// Migrasi aman: menambahkan kolom baru tanpa menghapus data lama.
const columns = db.prepare("PRAGMA table_info(products)").all().map(c => c.name);
if (!columns.includes("barcode")) db.exec("ALTER TABLE products ADD COLUMN barcode TEXT");
if (!columns.includes("product_code")) db.exec("ALTER TABLE products ADD COLUMN product_code TEXT");
db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode) WHERE barcode IS NOT NULL AND barcode <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_code ON products(product_code) WHERE product_code IS NOT NULL AND product_code <> '';
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);
`);

const count = db.prepare("SELECT COUNT(*) AS n FROM products").get().n;
if (count === 0) {
  const insert = db.prepare(`INSERT INTO products
    (name, category, unit, purchase_price, selling_price, stock, min_stock, product_code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const seed = db.transaction(() => {
    [
      ["Beras Premium 5kg","Sembako","sak",65000,72000,20,5,"BRG0001"],
      ["Minyak Goreng 1L","Sembako","botol",15000,18000,30,8,"BRG0002"],
      ["Gula Pasir 1kg","Sembako","kg",14000,17000,25,5,"BRG0003"],
      ["Mie Instan","Makanan","pcs",2500,3000,100,20,"BRG0004"],
      ["Air Mineral 600ml","Minuman","botol",2500,3500,48,12,"BRG0005"]
    ].forEach(p => insert.run(...p));
  });
  seed();
}

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function fail(res, status, message) {
  return res.status(status).json({ error: message });
}
function makeInvoice() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `INV-${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${Math.floor(Math.random()*900+100)}`;
}

app.get("/api/dashboard", (req, res) => {
  const revenue = db.prepare(`SELECT COALESCE(SUM(total),0) revenue, COUNT(*) count
    FROM sales WHERE date(created_at,'localtime') = date('now','localtime')`).get();
  const products = db.prepare("SELECT COUNT(*) products FROM products").get().products;
  const lowStock = db.prepare("SELECT COUNT(*) n FROM products WHERE stock <= min_stock").get().n;
  res.json({ revenue: revenue.revenue, count: revenue.count, products, lowStock });
});

app.get("/api/products", (req, res) => {
  const q = `%${String(req.query.q || "").trim()}%`;
  const rows = db.prepare(`SELECT * FROM products
    WHERE name LIKE ? OR category LIKE ? OR barcode LIKE ? OR product_code LIKE ?
    ORDER BY name COLLATE NOCASE`).all(q,q,q,q);
  res.json(rows);
});

app.get("/api/products/barcode/:barcode", (req, res) => {
  const code = String(req.params.barcode).trim();
  const product = db.prepare("SELECT * FROM products WHERE barcode = ? OR product_code = ?").get(code, code);
  if (!product) return fail(res, 404, "Barcode/kode barang tidak ditemukan.");
  res.json(product);
});

app.post("/api/products", (req, res) => {
  const p = req.body || {};
  const name = String(p.name || "").trim();
  let product_code = String(p.product_code || "").trim();
  if (!product_code) product_code = "BRG" + Date.now().toString().slice(-9);
  let barcode = String(p.barcode || "").trim();
  if (!barcode) barcode = product_code;
  const category = String(p.category || "Lainnya").trim();
  const unit = String(p.unit || "pcs").trim();
  const purchase = Number(p.purchase_price || 0), selling = Number(p.selling_price);
  const stock = Number(p.stock), min = Number(p.min_stock || 0);
  if (!name) return fail(res, 400, "Nama produk wajib diisi.");
  if (![purchase,selling,stock,min].every(Number.isFinite) || purchase < 0 || selling < 0 || stock < 0 || min < 0)
    return fail(res, 400, "Harga dan stok harus berupa angka nol atau lebih.");
  try {
    const info = db.prepare(`INSERT INTO products
      (name,category,unit,purchase_price,selling_price,stock,min_stock,barcode,product_code)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(name,category,unit,purchase,selling,stock,min,barcode,product_code);
    res.status(201).json(db.prepare("SELECT * FROM products WHERE id=?").get(info.lastInsertRowid));
  } catch (e) {
    if (String(e.message).includes("UNIQUE")) return fail(res, 409, "Barcode atau kode barang sudah digunakan produk lain.");
    return fail(res, 500, e.message);
  }
});

app.put("/api/products/:id", (req, res) => {
  const id = Number(req.params.id), p = req.body || {};
  const current = db.prepare("SELECT * FROM products WHERE id=?").get(id);
  if (!current) return fail(res,404,"Produk tidak ditemukan.");
  const fields = {
    name: String(p.name ?? current.name).trim(),
    category: String(p.category ?? current.category).trim(),
    unit: String(p.unit ?? current.unit).trim(),
    purchase_price: Number(p.purchase_price ?? current.purchase_price),
    selling_price: Number(p.selling_price ?? current.selling_price),
    stock: Number(p.stock ?? current.stock),
    min_stock: Number(p.min_stock ?? current.min_stock),
    barcode: String(p.barcode ?? current.barcode ?? "").trim() || null,
    product_code: String(p.product_code ?? current.product_code ?? "").trim() || null
  };
  if (!fields.name || ![fields.purchase_price,fields.selling_price,fields.stock,fields.min_stock].every(Number.isFinite) ||
      [fields.purchase_price,fields.selling_price,fields.stock,fields.min_stock].some(n=>n<0))
    return fail(res,400,"Data produk tidak valid.");
  try {
    db.prepare(`UPDATE products SET name=?,category=?,unit=?,purchase_price=?,selling_price=?,stock=?,min_stock=?,barcode=?,product_code=? WHERE id=?`)
      .run(fields.name,fields.category,fields.unit,fields.purchase_price,fields.selling_price,fields.stock,fields.min_stock,fields.barcode,fields.product_code,id);
    res.json(db.prepare("SELECT * FROM products WHERE id=?").get(id));
  } catch(e) {
    if (String(e.message).includes("UNIQUE")) return fail(res,409,"Barcode atau kode barang sudah digunakan produk lain.");
    return fail(res,500,e.message);
  }
});

app.delete("/api/products/:id", (req, res) => {
  const id = Number(req.params.id);
  const used = db.prepare("SELECT COUNT(*) n FROM sale_items WHERE product_id=?").get(id).n;
  if (used) return fail(res,409,"Produk sudah pernah ditransaksikan. Ubah stok menjadi 0 atau nonaktifkan secara manual; produk tidak dihapus agar riwayat tetap aman.");
  const info = db.prepare("DELETE FROM products WHERE id=?").run(id);
  if (!info.changes) return fail(res,404,"Produk tidak ditemukan.");
  res.json({ success:true });
});

const createSale = db.transaction(({items,paid}) => {
  if (!Array.isArray(items) || !items.length) throw new Error("Keranjang masih kosong.");
  const prepared = [];
  let total = 0;
  for (const row of items) {
    const id = Number(row.product_id), qty = Number(row.qty);
    if (!Number.isInteger(id) || !Number.isFinite(qty) || qty <= 0) throw new Error("Produk atau jumlah tidak valid.");
    const p = db.prepare("SELECT * FROM products WHERE id=?").get(id);
    if (!p) throw new Error("Ada produk yang tidak ditemukan.");
    if (qty > p.stock) throw new Error(`Stok ${p.name} tidak mencukupi. Stok tersedia: ${p.stock}.`);
    const subtotal = p.selling_price * qty;
    total += subtotal;
    prepared.push({p,qty,subtotal});
  }
  if (!Number.isFinite(paid) || paid < total) throw new Error("Pembayaran kurang dari total belanja.");
  const invoice = makeInvoice();
  const sale = db.prepare("INSERT INTO sales (invoice,total,paid,change_amount) VALUES (?,?,?,?)")
    .run(invoice,total,paid,paid-total);
  const addItem = db.prepare(`INSERT INTO sale_items (sale_id,product_id,product_name,qty,price,subtotal)
    VALUES (?,?,?,?,?,?)`);
  const reduce = db.prepare("UPDATE products SET stock=stock-? WHERE id=?");
  for (const item of prepared) {
    addItem.run(sale.lastInsertRowid,item.p.id,item.p.name,item.qty,item.p.selling_price,item.subtotal);
    reduce.run(item.qty,item.p.id);
  }
  return { id:Number(sale.lastInsertRowid), invoice,total,paid,change:paid-total };
});

app.post("/api/sales", (req,res) => {
  try {
    const paid = Number(req.body?.paid);
    const result = createSale({items:req.body?.items,paid});
    res.status(201).json(result);
  } catch(e) {
    res.status(400).json({error:e.message});
  }
});

app.get("/api/sales", (req,res) => {
  const rows = db.prepare("SELECT * FROM sales ORDER BY id DESC LIMIT 500").all();
  res.json(rows);
});

app.get("/api/sales/:id", (req,res) => {
  const sale = db.prepare("SELECT * FROM sales WHERE id=?").get(Number(req.params.id));
  if (!sale) return fail(res,404,"Transaksi tidak ditemukan.");
  const items = db.prepare("SELECT * FROM sale_items WHERE sale_id=? ORDER BY id").all(sale.id);
  res.json({...sale,items});
});

app.get("/api/reports/summary", (req,res) => {
  const from = String(req.query.from || new Date().toISOString().slice(0,10));
  const to = String(req.query.to || from);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to);
  if (!valid) return fail(res,400,"Format tanggal harus YYYY-MM-DD.");
  const summary = db.prepare(`SELECT COUNT(*) transactions, COALESCE(SUM(total),0) revenue
    FROM sales WHERE date(created_at,'localtime') BETWEEN ? AND ?`).get(from,to);
  const items = db.prepare(`SELECT si.product_name, SUM(si.qty) qty, SUM(si.subtotal) revenue
    FROM sale_items si JOIN sales s ON s.id=si.sale_id
    WHERE date(s.created_at,'localtime') BETWEEN ? AND ?
    GROUP BY si.product_name ORDER BY revenue DESC`).all(from,to);
  res.json({from,to,...summary,items});
});

app.get("/api/reports/daily", (req,res) => {
  const rows = db.prepare(`SELECT date(created_at,'localtime') day, COUNT(*) transactions, SUM(total) revenue
    FROM sales GROUP BY date(created_at,'localtime') ORDER BY day DESC LIMIT 14`).all();
  res.json(rows);
});

app.get("*", (req,res) => res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT, () => console.log(`Kasir berjalan di http://localhost:${PORT}`));
