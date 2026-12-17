
const express = require("express");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;

// Membuat folder database otomatis
const dataDir = path.join(__dirname, "data");

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Membuat atau membuka database SQLite
const dbPath = path.join(dataDir, "toko.db");
const db = new Database(dbPath);


app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Lainnya',
  unit TEXT NOT NULL DEFAULT 'pcs',
  purchase_price INTEGER NOT NULL DEFAULT 0,
  selling_price INTEGER NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice TEXT NOT NULL UNIQUE,
  total INTEGER NOT NULL,
  paid INTEGER NOT NULL,
  change_amount INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  qty REAL NOT NULL,
  price INTEGER NOT NULL,
  subtotal INTEGER NOT NULL
);
`);

const count = db.prepare("SELECT COUNT(*) AS n FROM products").get().n;
if (!count) {
  const insert = db.prepare(`INSERT INTO products
    (name, category, unit, purchase_price, selling_price, stock, min_stock)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  [
    ["Beras Ramos", "Beras", "kg", 13000, 15000, 50, 5],
    ["Minyak Goreng", "Minyak", "liter", 16000, 18000, 30, 5],
    ["Gula Pasir", "Gula", "kg", 14500, 17000, 25, 5],
    ["Telur Ayam", "Telur", "kg", 26000, 29000, 20, 3],
    ["Mi Instan", "Makanan", "pcs", 2500, 3000, 100, 10]
  ].forEach(p => insert.run(...p));
}

const rupiah = n => Math.round(Number(n) || 0);

app.get("/api/dashboard", (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const salesToday = db.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS revenue FROM sales WHERE date(created_at)=?").get(today);
  const products = db.prepare("SELECT COUNT(*) AS count FROM products").get().count;
  const lowStock = db.prepare("SELECT COUNT(*) AS count FROM products WHERE stock <= min_stock").get().count;
  res.json({ ...salesToday, products, lowStock });
});

app.get("/api/products", (req, res) => {
  const q = `%${String(req.query.q || "").trim()}%`;
  res.json(db.prepare("SELECT * FROM products WHERE name LIKE ? OR category LIKE ? ORDER BY name").all(q, q));
});

app.post("/api/products", (req, res) => {
  const { name, category, unit, purchase_price, selling_price, stock, min_stock } = req.body;
  if (!String(name || "").trim()) return res.status(400).json({ error: "Nama produk wajib diisi." });
  if (rupiah(selling_price) < 0 || Number(stock) < 0) return res.status(400).json({ error: "Harga dan stok tidak boleh negatif." });
  const result = db.prepare(`INSERT INTO products
    (name,category,unit,purchase_price,selling_price,stock,min_stock)
    VALUES (?,?,?,?,?,?,?)`).run(
      name.trim(), category || "Lainnya", unit || "pcs",
      rupiah(purchase_price), rupiah(selling_price),
      Number(stock) || 0, Number(min_stock) || 0
    );
  res.status(201).json(db.prepare("SELECT * FROM products WHERE id=?").get(result.lastInsertRowid));
});

app.put("/api/products/:id", (req, res) => {
  const { name, category, unit, purchase_price, selling_price, stock, min_stock } = req.body;
  const result = db.prepare(`UPDATE products SET name=?,category=?,unit=?,purchase_price=?,
    selling_price=?,stock=?,min_stock=? WHERE id=?`).run(
      String(name || "").trim(), category || "Lainnya", unit || "pcs",
      rupiah(purchase_price), rupiah(selling_price), Number(stock) || 0,
      Number(min_stock) || 0, Number(req.params.id)
    );
  if (!result.changes) return res.status(404).json({ error: "Produk tidak ditemukan." });
  res.json({ success: true });
});

app.delete("/api/products/:id", (req, res) => {
  try {
    const result = db.prepare("DELETE FROM products WHERE id=?").run(Number(req.params.id));
    if (!result.changes) return res.status(404).json({ error: "Produk tidak ditemukan." });
    res.json({ success: true });
  } catch {
    res.status(409).json({ error: "Produk sudah pernah digunakan dalam transaksi dan tidak dapat dihapus." });
  }
});

app.post("/api/sales", (req, res) => {
  const items = req.body.items;
  const paid = rupiah(req.body.paid);
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Keranjang masih kosong." });

  const getProduct = db.prepare("SELECT * FROM products WHERE id=?");
  const insertSale = db.prepare("INSERT INTO sales(invoice,total,paid,change_amount) VALUES (?,?,?,?)");
  const insertItem = db.prepare(`INSERT INTO sale_items(sale_id,product_id,product_name,qty,price,subtotal)
    VALUES (?,?,?,?,?,?)`);
  const reduceStock = db.prepare("UPDATE products SET stock=stock-? WHERE id=?");

  try {
    const result = db.transaction(() => {
      let total = 0;
      const normalized = items.map(item => {
        const product = getProduct.get(Number(item.product_id));
        const qty = Number(item.qty);
        if (!product || !Number.isFinite(qty) || qty <= 0) throw new Error("Produk atau jumlah tidak valid.");
        if (product.stock < qty) throw new Error(`Stok ${product.name} tidak mencukupi.`);
        const subtotal = Math.round(product.selling_price * qty);
        total += subtotal;
        return { product, qty, subtotal };
      });
      if (paid < total) throw new Error("Uang pembayaran kurang.");
      const invoice = `TRX-${Date.now()}`;
      const sale = insertSale.run(invoice, total, paid, paid - total);
      normalized.forEach(x => {
        insertItem.run(sale.lastInsertRowid, x.product.id, x.product.name, x.qty, x.product.selling_price, x.subtotal);
        reduceStock.run(x.qty, x.product.id);
      });
      return { id: sale.lastInsertRowid, invoice, total, paid, change: paid-total, items: normalized.map(x => ({ name:x.product.name, qty:x.qty, subtotal:x.subtotal })) };
    })();
    res.status(201).json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get("/api/sales", (req, res) => {
  res.json(db.prepare("SELECT * FROM sales ORDER BY id DESC LIMIT 100").all());
});

app.get("/api/reports/daily", (req, res) => {
  const rows = db.prepare(`SELECT date(created_at) AS day, COUNT(*) AS transactions,
    COALESCE(SUM(total),0) AS revenue FROM sales
    WHERE date(created_at) >= date('now','-6 days')
    GROUP BY date(created_at) ORDER BY day DESC`).all();
  res.json(rows);
});

app.listen(PORT, () => console.log(`Sistem Toko berjalan di http://localhost:${PORT}`));



app.get("/api/products/barcode/:barcode", (req, res) => {
    try {
        const barcode = req.params.barcode;

        // Sesuaikan kolom harga dengan database
        const columns = db.prepare(
            "PRAGMA table_info(products)"
        ).all().map(column => column.name);

        const priceColumn = columns.includes("selling_price")
            ? "selling_price"
            : columns.includes("price")
                ? "price"
                : null;

        if (!priceColumn) {
            return res.status(500).json({
                message: "Kolom harga produk tidak ditemukan"
            });
        }

        const product = db.prepare(`
            SELECT
                id,
                name,
                barcode,
                ${priceColumn} AS price,
                stock,
                unit
            FROM products
            WHERE barcode = ?
        `).get(barcode);

        if (!product) {
            return res.status(404).json({
                message: "Produk tidak ditemukan"
            });
        }

        res.json(product);

    } catch (error) {
        console.error(error);

        res.status(500).json({
            message: "Terjadi kesalahan pada server"
        });
    }
});
