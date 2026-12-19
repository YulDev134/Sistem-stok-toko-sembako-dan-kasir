
const $ = id => document.getElementById(id);

const money = n =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(Number(n) || 0);

const today = () => new Date().toLocaleDateString("en-CA");

let products = [];
let cart = [];
let scannerControls = null;
let lastBarcode = "";
let lastScanTime = 0;


// ==================================================
// 1. FUNGSI DASAR API DAN UTILITAS
// ==================================================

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

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function message(id, text) {
  if ($(id)) {
    $(id).textContent = text;
  }
}

function totalCart() {
  return cart.reduce((sum, item) => {
    return sum + item.price * item.qty;
  }, 0);
}


// ==================================================
// 2. NAVIGASI HALAMAN
// ==================================================

function navigateTo(page) {
  document.querySelectorAll(".tab, .page").forEach(element => {
    element.classList.remove("active");
  });

  const button = document.querySelector(
    `.tab[data-page="${page}"]`
  );

  const section = $(page);

  if (button) button.classList.add("active");
  if (section) section.classList.add("active");

  const names = {
    dashboard: "Dashboard",
    cashier: "Pembayaran / Kasir",
    products: "Input Barang",
    stock: "Cek Stok",
    history: "Riwayat Transaksi",
    reports: "Laporan"
  };

  $("pageTitle").textContent = names[page] || "Toko Kasir";

  if (page === "history") loadHistory();
  if (page === "stock") renderStock();
  if (page === "reports") runReport();
}

function initNavigation() {
  document.querySelectorAll(".tab").forEach(button => {
    button.addEventListener("click", () => {
      navigateTo(button.dataset.page);
    });
  });
}

function updateClock() {
  $("clock").textContent = new Date().toLocaleString("id-ID");
}


// ==================================================
// 3. DASHBOARD
// ==================================================

async function loadDashboard() {
  const dashboard = await api("/api/dashboard");

  $("revenue").textContent = money(dashboard.revenue);
  $("todayCount").textContent = dashboard.count;
  $("productCount").textContent = dashboard.products;
  $("lowStock").textContent = dashboard.lowStock;

  const sales = await api("/api/sales");

  $("dashboardRecent").innerHTML = sales.slice(0, 5).length
    ? `
      <table class="table">
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Total</th>
            <th>Tanggal</th>
          </tr>
        </thead>

        <tbody>
          ${sales.slice(0, 5).map(sale => `
            <tr>
              <td>${esc(sale.invoice)}</td>
              <td>${money(sale.total)}</td>
              <td>
                ${new Date(sale.created_at + "Z").toLocaleString("id-ID")}
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `
    : '<p class="text-muted">Belum ada transaksi.</p>';
}


// ==================================================
// 4. MANAJEMEN PRODUK
// ==================================================

async function loadProducts() {
  products = await api(
    "/api/products?q=" +
    encodeURIComponent($("productSearch")?.value || "")
  );

  renderProducts();
  renderPicker();
  renderStock();
}

function renderProducts() {
  $("productsBody").innerHTML = products.map(product => {
    const code = product.barcode || product.product_code;

    return `
      <tr>
        <td>
          <div class="d-flex align-items-center gap-3">

            <div>
              <b>${esc(product.name)}</b>
              <div class="text-muted small">
                ${esc(product.product_code || "-")}
              </div>
            </div>

            <div class="product-barcode">
              ${
                code
                  ? `
                    <svg
                      class="product-barcode-svg"
                      data-barcode="${esc(code)}">
                    </svg>
                    <small>${esc(code)}</small>
                  `
                  : '<small class="text-muted">Belum ada barcode</small>'
              }
            </div>

          </div>
        </td>

        <td>${esc(product.barcode || "-")}</td>
        <td>${esc(product.category)}</td>
        <td>${money(product.selling_price)}</td>

        <td class="${product.stock <= product.min_stock ? "low-stock" : ""}">
          ${product.stock} ${esc(product.unit)}
        </td>

        <td>
          <button class="btn btn-sm btn-outline-primary me-1"
            data-edit="${product.id}">
            Edit
          </button>

          <button class="btn btn-sm btn-outline-secondary me-1"
            data-label="${product.id}">
            Label
          </button>

          <button class="btn btn-sm btn-outline-danger"
            data-delete="${product.id}">
            Hapus
          </button>
        </td>
      </tr>
    `;
  }).join("") || `
    <tr>
      <td colspan="6" class="text-center text-muted">
        Belum ada produk.
      </td>
    </tr>
  `;

  // Generate barcode setiap produk
  document.querySelectorAll(".product-barcode-svg").forEach(svg => {
    JsBarcode(svg, svg.dataset.barcode, {
      format: "CODE128",
      width: 1,
      height: 30,
      displayValue: false,
      margin: 2
    });
  });
}

function renderPicker() {
  $("productPicker").innerHTML = `
    <option value="">Pilih produk</option>
    ${
      products
        .filter(product => product.stock > 0)
        .map(product => `
          <option value="${product.id}">
            ${esc(product.name)} — ${money(product.selling_price)}
            (stok ${product.stock})
          </option>
        `).join("")
    }
  `;
}


function renderStock() {
  if (!$("stockBody")) return;

  const query = ($("stockSearch")?.value || "").toLowerCase();

  const rows = products.filter(product =>
    product.name.toLowerCase().includes(query)
  );

  $("stockBody").innerHTML = rows.map(product => {
    let status = "";
    let statusClass = "";

    if (product.stock <= 0) {
      status = "Habis";
      statusClass = "text-bg-danger";
    } else if (product.stock <= product.min_stock) {
      status = "Menipis";
      statusClass = "text-bg-warning";
    } else {
      status = "Aman";
      statusClass = "text-bg-success";
    }

    return `
      <tr>
        <td>
          <b>${esc(product.name)}</b>
          <div class="small text-muted">
            ${esc(product.category || "Lainnya")}
          </div>
        </td>

        <td>
          <b>${product.stock}</b> ${esc(product.unit)}
        </td>

        <td>${product.min_stock} ${esc(product.unit)}</td>

        <td>
          <span class="badge ${statusClass}">
            ${status}
          </span>
        </td>

        <td>
          <button
            class="btn btn-sm btn-outline-primary"
            data-stock="${product.id}">
            Atur Stok
          </button>
        </td>
      </tr>
    `;
  }).join("") || `
    <tr>
      <td colspan="5" class="text-center text-muted">
        Produk tidak ditemukan.
      </td>
    </tr>
  `;
}



// ==================================================
// 5. SIMPAN DAN EDIT PRODUK
// ==================================================

async function saveProduct(event) {
  event.preventDefault();

  try {
    const body = Object.fromEntries(
      new FormData(event.target).entries()
    );

    // Rapikan kode barang dan barcode
    body.product_code = (body.product_code || "").trim();
    body.barcode = (body.barcode || "").trim();

    // Jika barcode pabrik kosong, gunakan kode barang sebagai barcode
    if (!body.barcode) {
      body.barcode = body.product_code;
    }

    // Minimal harus ada kode barang atau barcode
    if (!body.product_code && !body.barcode) {
      throw new Error(
        "Masukkan kode barang atau barcode terlebih dahulu."
      );
    }

    // Konversi harga dan stok menjadi angka
    [
      "purchase_price",
      "selling_price",
      "stock",
      "min_stock"
    ].forEach(key => {
      body[key] = Number(body[key]) || 0;
    });

    await api("/api/products", {
      method: "POST",
      body: JSON.stringify(body)
    });

    event.target.reset();

    event.target.elements.purchase_price.value = 0;
    event.target.elements.stock.value = 0;
    event.target.elements.min_stock.value = 5;

    // Bersihkan preview barcode
    generateProductBarcode();

    message("productMessage", "Produk berhasil disimpan.");

    await loadProducts();
    await loadDashboard();

  } catch (error) {
    message("productMessage", error.message);
  }
}

   

async function editProduct(id) {
  const product = products.find(item => item.id === Number(id));

  if (!product) return;

  const name = prompt("Nama barang:", product.name);
  if (name === null) return;

  const price = prompt("Harga jual:", product.selling_price);
  if (price === null) return;

  const stock = prompt("Stok saat ini:", product.stock);
  if (stock === null) return;

  try {
    await api("/api/products/" + id, {
      method: "PUT",
      body: JSON.stringify({
        ...product,
        name,
        selling_price: Number(price),
        stock: Number(stock)
      })
    });

    await loadProducts();
    await loadDashboard();

  } catch (error) {
    alert(error.message);
  }
}


// ==================================================
// 6. CETAK LABEL BARCODE
// ==================================================


function printBarcodeLabel(id) {
  const product = products.find(
    item => item.id === Number(id)
  );

  if (!product) {
    alert("Produk tidak ditemukan.");
    return;
  }

  if (typeof JsBarcode === "undefined") {
    alert("Library barcode belum berhasil dimuat.");
    return;
  }

  const code = product.barcode || product.product_code;

  if (!code) {
    alert("Produk belum memiliki barcode atau kode barang.");
    return;
  }

  $("labelProductName").textContent = product.name;
  $("labelBarcodeText").textContent = code;

  JsBarcode("#labelBarcode", code, {
    format: "CODE128",
    width: 1.5,
    height: 38,
    displayValue: false,
    margin: 2
  });

  window.print();
}


// ==================================================
// 7. HAPUS PRODUK DAN ATUR STOK
// ==================================================

async function deleteProduct(id) {
  if (!confirm("Hapus produk ini?")) return;

  try {
    await api("/api/products/" + id, {
      method: "DELETE"
    });

    await loadProducts();
    await loadDashboard();

  } catch (error) {
    alert(error.message);
  }
}


async function adjustStock(id) {
  const product = products.find(
    item => item.id === Number(id)
  );

  if (!product) return;

  const stockValue = prompt(
    `Stok saat ini untuk ${product.name}:`,
    product.stock
  );

  if (stockValue === null) return;

  const minValue = prompt(
    `Minimum stok untuk ${product.name}:`,
    product.min_stock
  );

  if (minValue === null) return;

  const stock = Number(stockValue);
  const min_stock = Number(minValue);

  if (
    !Number.isFinite(stock) ||
    !Number.isFinite(min_stock) ||
    stock < 0 ||
    min_stock < 0
  ) {
    alert("Jumlah stok tidak valid.");
    return;
  }

  try {
    await api("/api/products/" + id, {
      method: "PUT",
      body: JSON.stringify({
        ...product,
        stock,
        min_stock
      })
    });

    await loadProducts();
    await loadDashboard();

  } catch (error) {
    alert(error.message);
  }
}



// ==================================================
// 8. KERANJANG KASIR
// ==================================================

function renderCart() {
  $("cartBody").innerHTML = cart.map((item, index) => `
    <tr>
      <td>
        <b>${esc(item.name)}</b>
      </td>

      <td>${money(item.price)}</td>

      <td>
        <input
          class="form-control form-control-sm cart-qty"
          data-qty="${index}"
          type="number"
          min="0.01"
          step="any"
          value="${item.qty}"
          style="width: 78px"
        >
      </td>

      <td>${money(item.price * item.qty)}</td>

      <td>
        <button
          class="btn btn-sm btn-outline-danger"
          data-remove="${index}">
          ×
        </button>
      </td>
    </tr>
  `).join("") || `
    <tr>
      <td colspan="5" class="text-center text-muted py-4">
        Keranjang masih kosong.
      </td>
    </tr>
  `;

  $("cartTotal").textContent = money(totalCart());
  $("paymentTotal").textContent = money(totalCart());
  $("cartCount").textContent = cart.length + " produk";

  $("change").textContent = money(
    Math.max(0, Number($("paid").value || 0) - totalCart())
  );
}

function addToCart(product, qty = 1) {
  if (!product || qty <= 0) {
    throw new Error("Produk atau jumlah tidak valid.");
  }

  const oldItem = cart.find(
    item => item.product_id === product.id
  );

  const currentQty = oldItem ? oldItem.qty : 0;

  if (currentQty + qty > product.stock) {
    throw new Error(
      `Stok ${product.name} tidak cukup. Tersedia ${product.stock}.`
    );
  }

  if (oldItem) {
    oldItem.qty += qty;
  } else {
    cart.push({
      product_id: product.id,
      name: product.name,
      price: Number(product.selling_price),
      unit: product.unit,
      qty
    });
  }

  renderCart();
}

function addSelected() {
  try {
    const product = products.find(
      item => item.id === Number($("productPicker").value)
    );

    if (!product) {
      throw new Error("Pilih produk terlebih dahulu.");
    }

    addToCart(product, Number($("qty").value));

    message("cashierMessage", "");

  } catch (error) {
    message("cashierMessage", error.message);
  }
}


// ==================================================
// 9. SCAN DAN PENCARIAN BARCODE
// ==================================================

async function lookupBarcode(code) {
  if (!code) return;

  try {
    const product = await api(
      "/api/products/barcode/" + encodeURIComponent(code.trim())
    );

    addToCart(product, 1);

    message(
      "scanStatus",
      "Berhasil ditambahkan: " + product.name
    );

    message("cashierMessage", "");

  } catch (error) {
    message("scanStatus", error.message);
  }

  $("barcodeInput").value = "";
  $("barcodeInput").focus();
}


// ==================================================
// 10. CHECKOUT / PEMBAYARAN
// ==================================================

async function checkout() {
  try {
    if (!cart.length) {
      throw new Error("Keranjang masih kosong.");
    }

    const paid = Number($("paid").value);
    const total = totalCart();

    if (!Number.isFinite(paid) || paid < total) {
      throw new Error("Uang pembayaran tidak mencukupi.");
    }

    const result = await api("/api/sales", {
      method: "POST",

      body: JSON.stringify({
        items: cart.map(item => ({
          product_id: item.product_id,
          qty: item.qty
        })),

        paid
      })
    });

    const sale = await api("/api/sales/" + result.id);

    cart = [];

    $("paid").value = "";

    renderCart();
    showReceipt(sale, true);

    message(
      "cashierMessage",
      `Transaksi ${result.invoice} berhasil. Kembalian ${money(result.change)}.`
    );

    await loadProducts();
    await loadDashboard();
    await loadHistory();

  } catch (error) {
    message("cashierMessage", error.message);
  }
}


// ==================================================
// 11. CETAK NOTA TRANSAKSI
// ==================================================

function showReceipt(sale, print = false) {
  const date = new Date(
    sale.created_at + "Z"
  ).toLocaleString("id-ID");

  $("receiptArea").innerHTML = `
    <h2>NAMA TOKO ANDA</h2>

    <div class="center">
      Alamat toko / nomor telepon
    </div>

    <hr>

    <div>No: ${esc(sale.invoice)}</div>
    <div>${esc(date)}</div>

    <hr>

    <table>
      ${sale.items.map(item => `
        <tr>
          <td colspan="2">
            ${esc(item.product_name)}
          </td>
        </tr>

        <tr>
          <td>
            ${item.qty} x ${money(item.price)}
          </td>

          <td class="right">
            ${money(item.subtotal)}
          </td>
        </tr>
      `).join("")}
    </table>

    <hr>

    <table>
      <tr>
        <td><b>Total</b></td>
        <td class="right">
          <b>${money(sale.total)}</b>
        </td>
      </tr>

      <tr>
        <td>Bayar</td>
        <td class="right">
          ${money(sale.paid)}
        </td>
      </tr>

      <tr>
        <td>Kembali</td>
        <td class="right">
          ${money(sale.change_amount)}
        </td>
      </tr>
    </table>

    <hr>

    <div class="center">
      Terima kasih telah berbelanja
    </div>
  `;

  if (print) {
    window.print();
  }
}


// ==================================================
// 12. RIWAYAT TRANSAKSI
// ==================================================

async function loadHistory() {
  const sales = await api("/api/sales");

  $("salesBody").innerHTML = sales.map(sale => `
    <tr>
      <td>
        <b>${esc(sale.invoice)}</b>
      </td>

      <td>
        ${new Date(sale.created_at + "Z").toLocaleString("id-ID")}
      </td>

      <td>${money(sale.total)}</td>
      <td>${money(sale.paid)}</td>
      <td>${money(sale.change_amount)}</td>

      <td>
        <button
          class="btn btn-sm btn-outline-primary"
          data-receipt="${sale.id}">
          Cetak Nota
        </button>
      </td>
    </tr>
  `).join("") || `
    <tr>
      <td colspan="6" class="text-center text-muted">
        Belum ada transaksi.
      </td>
    </tr>
  `;
}

async function printSale(id) {
  try {
    const sale = await api("/api/sales/" + id);

    showReceipt(sale, true);

  } catch (error) {
    alert(error.message);
  }
}


// ==================================================
// 13. LAPORAN PENJUALAN
// ==================================================

async function runReport() {
  const from = $("reportFrom").value || today();
  const to = $("reportTo").value || from;

  try {
    const report = await api(
      `/api/reports/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    );

    $("reportRevenue").textContent = money(report.revenue);

    $("reportTransactions").textContent = report.transactions;

    $("reportItems").innerHTML = report.items.map(item => `
      <tr>
        <td>${esc(item.product_name)}</td>
        <td>${item.qty}</td>
        <td>${money(item.revenue)}</td>
      </tr>
    `).join("") || `
      <tr>
        <td colspan="3" class="text-muted text-center">
          Tidak ada penjualan pada periode ini.
        </td>
      </tr>
    `;

  } catch (error) {
    alert(error.message);
  }
}


// ==================================================
// 14. SCANNER BARCODE MENGGUNAKAN KAMERA
// ==================================================

async function startCamera() {
  try {
    const { BrowserMultiFormatReader } = await import(
      "https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm"
    );

    const reader = new BrowserMultiFormatReader();

    $("barcodeVideo").classList.add("active");

    scannerControls = await reader.decodeFromVideoDevice(
      undefined,
      $("barcodeVideo"),

      async result => {
        if (!result) return;

        const code = result.getText();
        const now = Date.now();

        if (
          code === lastBarcode &&
          now - lastScanTime < 1800
        ) {
          return;
        }

        lastBarcode = code;
        lastScanTime = now;

        $("barcodeInput").value = code;

        await lookupBarcode(code);
      }
    );

    message(
      "scanStatus",
      "Kamera aktif. Arahkan ke barcode."
    );

  } catch (error) {
    message(
      "scanStatus",
      "Kamera gagal dibuka: " +
      error.message +
      " (gunakan localhost atau HTTPS)."
    );
  }
}

function stopCamera() {
  if (scannerControls) {
    scannerControls.stop();
    scannerControls = null;
  }

  $("barcodeVideo").classList.remove("active");

  message("scanStatus", "Kamera dihentikan.");
}


// ==================================================
// 15. EVENT LISTENER
// ==================================================

function initEvents() {


$("productCode").addEventListener(
  "input",
  generateProductBarcode
);

$("productBarcode").addEventListener(
  "input",
  generateProductBarcode
);

  // Form produk
  $("productForm").addEventListener(
    "submit",
    saveProduct
  );

  // Kasir
  $("addCart").addEventListener(
    "click",
    addSelected
  );

  $("paid").addEventListener(
    "input",
    renderCart
  );

  $("checkout").addEventListener(
    "click",
    checkout
  );

  // Input barcode
  $("barcodeLookup").addEventListener(
    "click",
    () => lookupBarcode($("barcodeInput").value)
  );

  $("barcodeInput").addEventListener(
    "keydown",
    event => {
      if (event.key === "Enter") {
        event.preventDefault();

        lookupBarcode(event.target.value);
      }
    }
  );

  // Kamera scanner
  $("startScan").addEventListener(
    "click",
    startCamera
  );

  $("stopScan").addEventListener(
    "click",
    stopCamera
  );

  // Tombol produk: edit, label, hapus
 // Tombol produk: edit, label, hapus
// Tombol produk: edit, label, hapus
$("productsBody").addEventListener("click", event => {

  const deleteButton = event.target.closest("[data-delete]");
  const editButton = event.target.closest("[data-edit]");
  const labelButton = event.target.closest("[data-label]");

  if (deleteButton) {
    deleteProduct(deleteButton.dataset.delete);
    return;
  }

  if (editButton) {
    editProduct(editButton.dataset.edit);
    return;
  }

  if (labelButton) {
    printBarcodeLabel(labelButton.dataset.label);
    return;
  }

});

  // Hapus produk dari keranjang
  $("cartBody").addEventListener(
    "click",
    event => {
      if (event.target.dataset.remove !== undefined) {
        cart.splice(
          Number(event.target.dataset.remove),
          1
        );

        renderCart();
      }
    }
  );

  // Ubah jumlah produk dalam keranjang
  $("cartBody").addEventListener(
    "change",
    event => {
      if (event.target.dataset.qty !== undefined) {
        const index = Number(event.target.dataset.qty);
        const qty = Number(event.target.value);

        const product = products.find(
          item => item.id === cart[index].product_id
        );

        if (
          !qty ||
          qty < 0 ||
          qty > product.stock
        ) {
          alert("Jumlah tidak valid atau melebihi stok.");

          renderCart();
          return;
        }

        cart[index].qty = qty;

        renderCart();
      }
    }
  );

  // Pencarian produk dan stok
  $("productSearch").addEventListener(
    "input",
    loadProducts
  );

  $("stockSearch").addEventListener(
    "input",
    renderStock
  );

  // Atur stok
  $("stockBody").addEventListener(
    "click",
    event => {
      if (event.target.dataset.stock) {
        adjustStock(event.target.dataset.stock);
      }
    }
  );

  // Cetak nota dari riwayat
  $("salesBody").addEventListener(
    "click",
    event => {
      if (event.target.dataset.receipt) {
        printSale(event.target.dataset.receipt);
      }
    }
  );

  // Jalankan laporan
  $("runReport").addEventListener(
    "click",
    runReport
  );
}


// ==================================================
// 16. INISIALISASI APLIKASI
// ==================================================

async function init() {
  initNavigation();
  initEvents();

  updateClock();

  setInterval(updateClock, 1000);

  $("reportFrom").value = today();
  $("reportTo").value = today();

  renderCart();

  try {
    await Promise.all([
      loadDashboard(),
      loadProducts(),
      loadHistory()
    ]);

  } catch (error) {
    alert(
      "Gagal memuat aplikasi: " + error.message
    );
  }
}



function generateProductBarcode() {
  const productCode = $("productCode").value.trim();
  const productBarcode = $("productBarcode").value.trim();

  const barcodePreview = $("productBarcodePreview");
  const barcodeText = $("productBarcodeText");

  // Prioritaskan barcode pabrik jika diisi.
  // Jika kosong, gunakan kode barang/SKU.
  const code = productBarcode || productCode;

  if (!code) {
    barcodePreview.innerHTML = "";
    barcodeText.textContent = "";
    return;
  }

  try {
    JsBarcode("#productBarcodePreview", code, {
      format: "CODE128",
      width: 2,
      height: 60,
      displayValue: false,
      margin: 5
    });

    barcodeText.textContent = code;

  } catch (error) {
    barcodePreview.innerHTML = "";
    barcodeText.textContent = "Kode barcode tidak valid.";
  }
}


// ==================================================
// 17. JALANKAN APLIKASI
// ==================================================

init();
