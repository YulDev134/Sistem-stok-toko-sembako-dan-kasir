# Sistem Toko Sembako & Kasir — Node.js

## Fitur starter
- Dashboard omzet dan transaksi hari ini
- Master produk, kategori, harga beli/jual, stok minimum
- Kasir dengan keranjang, pembayaran, dan kembalian
- Stok otomatis berkurang setelah transaksi
- Riwayat transaksi
- Ringkasan penjualan 7 hari

## Persyaratan
Node.js LTS dan npm.

## Menjalankan
```bash
npm install
npm run dev
```
Buka http://localhost:3000

Database SQLite dibuat otomatis di `data/toko.db`. Produk contoh ditambahkan saat database masih kosong.

## Catatan penting
Ini adalah starter lokal untuk belajar, belum siap dipakai sebagai sistem kasir produksi. Belum ada login/role kasir-admin, pencetakan struk, backup terjadwal, audit log, retur, pembelian/restock, pajak, dan sinkronisasi multi-perangkat. Lindungi server sebelum dibuka ke jaringan/internet. Jangan menghapus `data/toko.db` jika ingin mempertahankan data lokal.
