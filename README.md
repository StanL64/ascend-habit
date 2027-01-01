# ASCEND — Habit System

Aplikasi habit tracker bergaya RPG, dibuat sebagai Progressive Web App (PWA) yang bisa dipasang di layar utama HP.

## Isi aplikasi

- **Home:** profil, total XP, rank, jadwal 24 jam, checklist habit, progres goal angka, dan preview to-do besok.
- **Habit:** tambah/edit/hapus habit, pilih ikon dan warna, pilih hari, jam pengingat, lokasi, keterangan, goal checklist/angka, satuan, dan reward XP.
- **To-do:** tambah/edit/hapus pengingat dengan judul, keterangan, tanggal, dan jam; status selesai bisa dicentang.
- **Progress:** streak, waktu sejak habit dibuat, jumlah penyelesaian, missed days, konsistensi, serta heatmap 30/90/365 hari.
- **XP & rank:** XP diberikan saat goal habit tercapai. Terdapat 60 jenjang rank.
- **Penyimpanan lokal:** IndexedDB dengan fallback localStorage. Data tetap ada ketika halaman ditutup atau perangkat direstart, selama data situs/browser tidak dihapus.
- **Backup/restore:** ekspor dan impor file JSON dari menu Pengaturan.
- **Offline:** service worker menyimpan app shell setelah aplikasi pertama kali dibuka melalui HTTPS/localhost.

## Menjalankan di komputer

Cara paling gampang adalah menjalankan server lokal dari folder ini:

```bash
python -m http.server 8000
```

Buka `http://localhost:8000` di browser. Service worker aktif di localhost.

## Membuatnya bisa dipasang di HP dan dibuka offline

PWA perlu disajikan melalui **HTTPS** (atau localhost untuk pengembangan). Jangan membuka `index.html` langsung dari file manager bila ingin fitur instalasi/offline PWA.

Pilihan hosting gratis:

1. Buat repository GitHub baru.
2. Upload semua file di folder ini ke root repository.
3. Buka **Settings → Pages**.
4. Pilih deploy dari branch utama dan folder `/ (root)`, lalu simpan.
5. Buka URL HTTPS GitHub Pages yang diberikan dari HP dan tunggu sampai halaman pertama selesai dimuat.

Di Android (Chrome): buka URL → menu ⋮ → **Install app** atau **Add to Home screen**.

Di iPhone (Safari): buka URL → tombol Share → **Add to Home Screen**.

Setelah itu ASCEND muncul seperti aplikasi biasa. Buka sekali saat online supaya aset tersimpan untuk pemakaian offline.

## Catatan penting tentang data dan pengingat

- Data disimpan secara lokal di browser/perangkat ini. Data **tidak otomatis tersinkron ke perangkat lain**.
- Data situs bisa hilang bila pengguna menghapus data browser/site storage, menghapus profil browser, atau melakukan reset perangkat. Karena itu, gunakan **Export Backup** secara berkala dan simpan file JSON di tempat aman.
- Pengingat notifikasi web yang tersedia di versi ini hanya diperiksa saat aplikasi sedang terbuka. Browser/OS tidak menjamin notifikasi tepat waktu ketika aplikasi benar-benar ditutup. Untuk alarm latar belakang yang konsisten dibutuhkan layanan push/backend atau aplikasi native.
- Jika aplikasi di-host pada subfolder, pertahankan semua file dalam folder yang sama agar path relatif tetap benar.
