
/* ============================================
   SISTEM TOKO DAN KASIR
   JavaScript Frontend
============================================ */


/* ============================================
   1. HELPER DAN KONFIGURASI
============================================ */

const $ = (id) => document.getElementById(id);

const money = (n) =>
    new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0
    }).format(Number(n) || 0);

let products = [];
let cart = [];

/* ============================================
   2. API REQUEST
============================================ */

async function api(url, options = {}) {
    const response = await fetch(url, {
        headers: {
            "Content-Type": "application/json"
        },
        ...options
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Permintaan gagal.");
    }

    return data;
}


/* ============================================
   3. HELPER TAMBAHAN
============================================ */

function showMessage(id, text) {
    const element = $(id);

    if (element) {
        element.textContent = text;
    }
}


function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[char]));
}


function totalCart() {
    return cart.reduce(
        (sum, item) => sum + item.price * item.qty,
        0
    );
}


/* ============================================
   4. DASHBOARD
============================================ */

async function loadDashboard() {
    const data = await api("/api/dashboard");

    $("revenue").textContent = money(data.revenue);
    $("todayCount").textContent = data.count;
    $("productCount").textContent = data.products;
    $("lowStock").textContent = data.lowStock;
}


/* ============================================
   5. MANAJEMEN PRODUK
============================================ */

async function loadProducts() {
    products = await api(
        "/api/products?q=" +
        encodeURIComponent($("productSearch").value || "")
    );

    renderProducts();
    renderProductPicker();
}


function renderProducts() {
    $("productsBody").innerHTML = products.map((product) => `
        <tr>
            <td>${escapeHtml(product.name)}</td>

            <td>${escapeHtml(product.category)}</td>

            <td>${money(product.selling_price)}</td>

            <td class="${product.stock <= product.min_stock ? "low" : ""}">
                ${product.stock} ${escapeHtml(product.unit)}
            </td>

            <td>
                <button data-delete="${product.id}">
                    Hapus
                </button>
            </td>
        </tr>
    `).join("");
}


function renderProductPicker() {
    $("productPicker").innerHTML =
        '<option value="">Pilih produk</option>' +

        products.map((product) => `
            <option value="${product.id}">
                ${escapeHtml(product.name)}
                — ${money(product.selling_price)}
                (stok ${product.stock})
            </option>
        `).join("");
}


async function saveProduct(event) {
    event.preventDefault();

    try {
        const body = Object.fromEntries(
            new FormData(event.target).entries()
        );

        [
            "purchase_price",
            "selling_price",
            "stock",
            "min_stock"
        ].forEach((key) => {
            body[key] = Number(body[key]);
        });

        await api("/api/products", {
            method: "POST",
            body: JSON.stringify(body)
        });

        event.target.reset();

        event.target.elements.unit.value = "pcs";
        event.target.elements.min_stock.value = 5;

        showMessage(
            "productMessage",
            "Produk berhasil disimpan."
        );

        await Promise.all([
            loadProducts(),
            loadDashboard()
        ]);

    } catch (error) {
        showMessage("productMessage", error.message);
    }
}


async function deleteProduct(id) {
    if (!confirm("Hapus produk ini?")) return;

    try {
        await api("/api/products/" + id, {
            method: "DELETE"
        });

        await Promise.all([
            loadProducts(),
            loadDashboard()
        ]);

    } catch (error) {
        alert(error.message);
    }
}


/* ============================================
   6. KERANJANG BELANJA
============================================ */

function renderCart() {
    $("cartBody").innerHTML = cart.map((item, index) => `
        <tr>
            <td>${escapeHtml(item.name)}</td>

            <td>${money(item.price)}</td>

            <td>
                ${item.qty} ${escapeHtml(item.unit)}
            </td>

            <td>
                ${money(item.price * item.qty)}
            </td>

            <td>
                <button data-remove="${index}">
                    Hapus
                </button>
            </td>
        </tr>
    `).join("");

    $("cartTotal").textContent = money(totalCart());

    const paid = Number($("paid").value || 0);

    const change = Math.max(
        0,
        paid - totalCart()
    );

    $("change").textContent = money(change);
}


function addProductToCart(product, qty = 1) {
    if (!product || qty <= 0) {
        throw new Error("Produk atau jumlah tidak valid.");
    }

    const existing = cart.find(
        (item) => item.product_id === product.id
    );

    const currentQty = existing ? existing.qty : 0;

    if (currentQty + qty > product.stock) {
        throw new Error("Jumlah melebihi stok produk.");
    }

    if (existing) {
        existing.qty += qty;
    } else {
        cart.push({
            product_id: product.id,
            name: product.name,
            price: Number(
                product.selling_price ?? product.price
            ),
            unit: product.unit,
            qty
        });
    }

    renderCart();
}


function addSelectedProduct() {
    const productId = Number($("productPicker").value);
    const qty = Number($("qty").value);

    const product = products.find(
        (item) => item.id === productId
    );

    try {
        if (!product || qty <= 0) {
            throw new Error(
                "Pilih produk dan jumlah yang benar."
            );
        }

        addProductToCart(product, qty);

        showMessage("cashierMessage", "");

    } catch (error) {
        showMessage("cashierMessage", error.message);
    }
}


function removeCartItem(index) {
    cart.splice(index, 1);
    renderCart();
}


/* ============================================
   7. CHECKOUT DAN TRANSAKSI
============================================ */

async function checkout() {
    try {
        if (!cart.length) {
            throw new Error("Keranjang masih kosong.");
        }

        const total = totalCart();
        const paid = Number($("paid").value);

        if (!Number.isFinite(paid) || paid < total) {
            throw new Error("Uang pembayaran tidak mencukupi.");
        }

        const result = await api("/api/sales", {
            method: "POST",

            body: JSON.stringify({
                items: cart.map((item) => ({
                    product_id: item.product_id,
                    qty: item.qty
                })),

                paid
            })
        });

        showMessage(
            "cashierMessage",
            `Transaksi ${result.invoice} berhasil. ` +
            `Kembalian ${money(result.change)}.`
        );

        cart = [];

        $("paid").value = "";

        renderCart();

        await Promise.all([
            loadProducts(),
            loadDashboard(),
            loadHistory()
        ]);

    } catch (error) {
        showMessage("cashierMessage", error.message);
    }
}


/* ============================================
   8. RIWAYAT DAN LAPORAN
============================================ */

async function loadHistory() {
    const sales = await api("/api/sales");

    $("salesBody").innerHTML = sales.map((sale) => `
        <tr>
            <td>${escapeHtml(sale.invoice)}</td>

            <td>
                ${new Date(
                    sale.created_at + "Z"
                ).toLocaleString("id-ID")}
            </td>

            <td>${money(sale.total)}</td>

            <td>${money(sale.paid)}</td>

            <td>${money(sale.change_amount)}</td>
        </tr>
    `).join("");

    const reports = await api("/api/reports/daily");

    $("reportList").innerHTML = reports.map((report) => `
        <p>
            ${escapeHtml(report.day)}:
            ${report.transactions} transaksi —
            <b>${money(report.revenue)}</b>
        </p>
    `).join("") || "<p>Belum ada transaksi.</p>";
}


/* ============================================
   9. NAVIGASI TAB
============================================ */

function initializeTabs() {
    document.querySelectorAll(".tab").forEach((button) => {

        button.addEventListener("click", async () => {

            document
                .querySelectorAll(".tab, .page")
                .forEach((element) => {
                    element.classList.remove("active");
                });

            button.classList.add("active");

            $(button.dataset.page).classList.add("active");

            if (button.dataset.page === "history") {
                try {
                    await loadHistory();
                } catch (error) {
                    alert(error.message);
                }
            }

        });

    });
}


/* ============================================
   10. JAM DIGITAL
============================================ */

function tick() {
    $("clock").textContent =
        new Date().toLocaleString("id-ID");
}


/* ============================================
   11. BARCODE SCANNER
============================================ */

const video = $("barcodeVideo");
const startButton = $("startScan");
const stopButton = $("stopScan");
const scanStatus = $("scanStatus");
const barcodeInput = $("barcodeInput");

let scannerControls = null;
let scannerReader = null;

let lastBarcode = "";
let lastScanTime = 0;


async function startBarcodeScanner() {

    try {

        if (scannerControls) return;

        scanStatus.textContent = "Memuat scanner...";

        // Import library ZXing
        const {
            BrowserMultiFormatReader
        } = await import(
            "https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm"
        );

        scannerReader = new BrowserMultiFormatReader();

        scannerControls =
            await scannerReader.decodeFromVideoDevice(
                undefined,
                video,

                async (result, error) => {

                    if (!result) return;

                    const barcode = result.getText();
                    const now = Date.now();

                    // Mencegah barcode terbaca berulang
                    if (
                        barcode === lastBarcode &&
                        now - lastScanTime < 2000
                    ) {
                        return;
                    }

                    lastBarcode = barcode;
                    lastScanTime = now;

                    barcodeInput.value = barcode;

                    await cariProdukBarcode(barcode);

                }
            );

        scanStatus.textContent =
            "Kamera aktif. Arahkan ke barcode.";

    } catch (error) {

        console.error("Scanner error:", error);

        scanStatus.textContent =
            "Gagal membuka kamera: " + error.message;

        stopBarcodeScanner();

    }

}


function stopBarcodeScanner() {

    if (scannerControls) {

        scannerControls.stop();
        scannerControls = null;

    }

    scanStatus.textContent = "Kamera dihentikan.";

}


/* ============================================
   12. PENCARIAN PRODUK DENGAN BARCODE
============================================ */

async function cariProdukBarcode(barcode) {

    try {

        const product = await api(
            "/api/products/barcode/" +
            encodeURIComponent(barcode)
        );

        if (product.stock <= 0) {

            scanStatus.textContent =
                product.name + " - Stok habis.";

            return;

        }

        addProductToCart(product, 1);

        scanStatus.textContent =
            "Berhasil ditambahkan: " + product.name;

    } catch (error) {

        scanStatus.textContent = error.message;

    }

}


/* ============================================
   13. EVENT LISTENERS
============================================ */

function initializeEvents() {

    // Tambah produk ke keranjang
    $("addCart").addEventListener(
        "click",
        addSelectedProduct
    );


    // Hapus produk dari keranjang
    $("cartBody").addEventListener("click", (event) => {

        const index = event.target.dataset.remove;

        if (index !== undefined) {
            removeCartItem(Number(index));
        }

    });


    // Input pembayaran
    $("paid").addEventListener(
        "input",
        renderCart
    );


    // Checkout
    $("checkout").addEventListener(
        "click",
        checkout
    );


    // Form tambah produk
    $("productForm").addEventListener(
        "submit",
        saveProduct
    );


    // Hapus produk
    $("productsBody").addEventListener(
        "click",
        (event) => {

            const id = event.target.dataset.delete;

            if (id) {
                deleteProduct(id);
            }

        }
    );


    // Pencarian produk
    $("productSearch").addEventListener(
        "input",
        loadProducts
    );


    // Barcode scanner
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

}
/* ============================================
   14. INISIALISASI APLIKASI
============================================ */

async function initializeApp() {

    initializeEvents();
    initializeTabs();

    tick();

    setInterval(tick, 1000);

    renderCart();

    try {

        await Promise.all([
            loadDashboard(),
            loadProducts(),
            loadHistory()
        ]);

    } catch (error) {

        alert(error.message);

    }

}

// Jalankan aplikasi
initializeApp();
