const $ = id => document.getElementById(id);
const money = n => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n) || 0);
let products = [];
let cart = [];

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Permintaan gagal");
  return data;
}
function showMessage(id, text) { $(id).textContent = text; }
function totalCart() { return cart.reduce((sum, item) => sum + item.price * item.qty, 0); }
function renderCart() {
  $("cartBody").innerHTML = cart.map((item, i) => `<tr><td>${escapeHtml(item.name)}</td><td>${money(item.price)}</td><td>${item.qty} ${escapeHtml(item.unit)}</td><td>${money(item.price * item.qty)}</td><td><button data-remove="${i}">Hapus</button></td></tr>`).join("");
  $("cartTotal").textContent = money(totalCart());
  $("change").textContent = money(Math.max(0, Number($("paid").value || 0) - totalCart()));
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
async function loadDashboard() {
  const d = await api("/api/dashboard");
  $("revenue").textContent = money(d.revenue); $("todayCount").textContent = d.count;
  $("productCount").textContent = d.products; $("lowStock").textContent = d.lowStock;
}
async function loadProducts() {
  products = await api("/api/products?q=" + encodeURIComponent($("productSearch").value || ""));
  $("productsBody").innerHTML = products.map(p => `<tr><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.category)}</td><td>${money(p.selling_price)}</td><td class="${p.stock <= p.min_stock ? "low" : ""}">${p.stock} ${escapeHtml(p.unit)}</td><td><button data-delete="${p.id}">Hapus</button></td></tr>`).join("");
  $("productPicker").innerHTML = '<option value="">Pilih produk</option>' + products.map(p => `<option value="${p.id}">${escapeHtml(p.name)} — ${money(p.selling_price)} (stok ${p.stock})</option>`).join("");
}
async function loadHistory() {
  const sales = await api("/api/sales");
  $("salesBody").innerHTML = sales.map(s => `<tr><td>${escapeHtml(s.invoice)}</td><td>${new Date(s.created_at + "Z").toLocaleString("id-ID")}</td><td>${money(s.total)}</td><td>${money(s.paid)}</td><td>${money(s.change_amount)}</td></tr>`).join("");
  const reports = await api("/api/reports/daily");
  $("reportList").innerHTML = reports.map(r => `<p>${r.day}: ${r.transactions} transaksi — <b>${money(r.revenue)}</b></p>`).join("") || "<p>Belum ada transaksi.</p>";
}
$("addCart").addEventListener("click", () => {
  const p = products.find(x => x.id === Number($("productPicker").value));
  const qty = Number($("qty").value);
  if (!p || qty <= 0) return showMessage("cashierMessage", "Pilih produk dan jumlah yang benar.");
  const existing = cart.find(x => x.product_id === p.id);
  if (existing) existing.qty += qty; else cart.push({ product_id: p.id, name: p.name, price: p.selling_price, unit: p.unit, qty });
  renderCart(); showMessage("cashierMessage", "");
});
$("cartBody").addEventListener("click", e => {
  if (e.target.dataset.remove !== undefined) { cart.splice(Number(e.target.dataset.remove), 1); renderCart(); }
});

$("paid").addEventListener("input", renderCart);
$("checkout").addEventListener("click", async () => {
  try {
    if (!cart.length) throw new Error("Keranjang masih kosong.");
    const result = await api("/api/sales", { method: "POST", body: JSON.stringify({ items: cart.map(x => ({ product_id: x.product_id, qty: x.qty })), paid: Number($("paid").value) }) });
    showMessage("cashierMessage", `Transaksi ${result.invoice} berhasil. Kembalian ${money(result.change)}.`);
    cart = []; $("paid").value = ""; renderCart(); await Promise.all([loadProducts(), loadDashboard(), loadHistory()]);
  } catch (e) { showMessage("cashierMessage", e.message); }
});

$("productForm").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    const body = Object.fromEntries(new FormData(e.target).entries());
    ["purchase_price", "selling_price", "stock", "min_stock"].forEach(k => body[k] = Number(body[k]));
    await api("/api/products", { method: "POST", body: JSON.stringify(body) });
    e.target.reset(); e.target.elements.unit.value = "pcs"; e.target.elements.min_stock.value = 5;
    showMessage("productMessage", "Produk berhasil disimpan.");
    await Promise.all([loadProducts(), loadDashboard()]);
  } catch (err) { showMessage("productMessage", err.message); }
});

$("productsBody").addEventListener("click", async e => {
  if (e.target.dataset.delete) {
    if (!confirm("Hapus produk ini?")) return;
    try { await api("/api/products/" + e.target.dataset.delete, { method: "DELETE" }); await loadProducts(); await loadDashboard(); }
    catch (err) { alert(err.message); }
  }
});

$("productSearch").addEventListener("input", loadProducts);
document.querySelectorAll(".tab").forEach(btn => btn.addEventListener("click", async () => {
  document.querySelectorAll(".tab,.page").forEach(x => x.classList.remove("active"));
  btn.classList.add("active"); $(btn.dataset.page).classList.add("active");
  if (btn.dataset.page === "history") await loadHistory();
}));

function tick() { $("clock").textContent = new Date().toLocaleString("id-ID"); }
tick(); setInterval(tick, 1000);
Promise.all([loadDashboard(), loadProducts(), loadHistory()]).catch(e => alert(e.message));



/* =====================================
   BARCODE SCANNER
===================================== */

const video = $("barcodeVideo");
const startButton = $("startScan");
const stopButton = $("stopScan");
const scanStatus = $("scanStatus");
const barcodeInput = $("barcodeInput");

let scannerControls = null;
let lastBarcode = "";
let lastScanTime = 0;
let scannerReader = null;

async function startBarcodeScanner() {
    try {
        if (scannerControls) return;

        scanStatus.textContent = "Memuat scanner...";

        // Import dinamis karena app.js bukan module
        const { BrowserMultiFormatReader } =
            await import("https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm");

        scannerReader = new BrowserMultiFormatReader();

        scannerControls = await scannerReader.decodeFromVideoDevice(
            undefined,
            video,
            async (result, error) => {
                if (!result) return;

                const barcode = result.getText();
                const now = Date.now();

                if (
                    barcode === lastBarcode &&
                    now - lastScanTime < 2000
                ) return;

                lastBarcode = barcode;
                lastScanTime = now;

                barcodeInput.value = barcode;

                await cariProdukBarcode(barcode);
            }
        );

        scanStatus.textContent = "Kamera aktif. Arahkan ke barcode.";

    } catch (error) {
        console.error("Scanner error:", error);

        scanStatus.textContent =
            "Gagal membuka kamera: " + error.message;

        if (scannerControls) {
            scannerControls.stop();
            scannerControls = null;
        }
    }
}

function stopBarcodeScanner() {
    if (scannerControls) {
        scannerControls.stop();
        scannerControls = null;
    }

    scanStatus.textContent = "Kamera dihentikan.";
}

async function cariProdukBarcode(barcode) {
    try {
        const product = await api(
            "/api/products/barcode/" + encodeURIComponent(barcode)
        );

        if (product.stock <= 0) {
            scanStatus.textContent =
                product.name + " - Stok habis.";

            return;
        }

        const existing = cart.find(
            item => item.product_id === product.id
        );

        if (existing) {
            existing.qty += 1;
        } else {
            cart.push({
                product_id: product.id,
                name: product.name,
                price: product.selling_price ?? product.price,
                unit: product.unit,
                qty: 1
            });
        }

        renderCart();

        scanStatus.textContent =
            "Berhasil ditambahkan: " + product.name;

    } catch (error) {
        scanStatus.textContent = error.message;
    }
}

if (startButton && stopButton) {
    startButton.addEventListener(
        "click",
        startBarcodeScanner
    );

    stopButton.addEventListener(
        "click",
        stopBarcodeScanner
    );
}
