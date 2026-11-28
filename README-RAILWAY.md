# Bincang Bisnis: deploy ke Railway

1. Unggah isi folder ini ke repo GitHub (`node_modules` dan `.env` sudah di-ignore).
2. Railway: New Project > Deploy from GitHub repo > pilih repo itu.
3. Di project yang sama: New > Database > Add PostgreSQL.
4. Buka service web > Variables, tambahkan:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `JWT_SECRET` = string acak (buat dengan `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `NODE_ENV` = `production`
   - `MOD_EMAILS` = email moderator, pisahkan dengan koma jika lebih dari satu (lihat bagian Moderator)
5. Settings > Networking > Generate Domain. Settings > Healthcheck Path = `/healthz`.
6. Tabel dibuat otomatis saat server pertama berjalan. Buka domain, daftar akun, selesai.

Jalan lokal (PowerShell): `npm install`, lalu
```
$env:NODE_ENV="development"; $env:DATABASE_URL="postgres://user:pass@localhost:5432/bincang"; npm start
```
dan buka http://localhost:3000. Tanpa `NODE_ENV=development`, server menganggap dirinya produksi: `JWT_SECRET` wajib diisi (32+ karakter) dan cookie hanya dikirim lewat HTTPS.

## Endpoint
POST /api/register, /api/login, /api/logout · GET/PATCH /api/me · GET/POST /api/threads · POST /api/threads/:id/replies · POST /api/threads/:id/vote · DELETE /api/threads/:id, /api/replies/:id (milik sendiri, atau milik siapa pun untuk moderator) · POST /api/reports
Moderator: GET /api/mod · POST /api/threads/:id/pin, /api/threads/:id/lock · POST /api/mod/reports/:id/dismiss · POST /api/mod/ban

## Keamanan yang sudah ada
Kata sandi di-hash bcrypt, sesi JWT di cookie httpOnly (SameSite=Lax, Secure di produksi), validasi input, query berparameter, rate limit login dan penulisan, helmet + CSP.

## Belum ada
Verifikasi email, reset kata sandi, tombol "jawaban terbaik", halaman per-thread yang bisa dibaca tanpa login, paginasi (saat ini 200 thread terbaru).

## Moderator
Moderator ditentukan oleh variabel `MOD_EMAILS`, bukan oleh kolom "bidang usaha" yang bebas diisi anggota. Cara mengaktifkan:
1. Daftar akun seperti biasa **lebih dulu** dengan email yang akan jadi moderator.
2. Isi `MOD_EMAILS` (di `.env` lokal atau Railway > Variables), lalu restart server.
3. Masuk ke akun itu. Muncul lencana "Moderator", menu "Moderasi", dan tombol aksi di thread.

Kemampuan moderator: hapus thread/balasan siapa pun (dengan alasan), sematkan dan kunci thread, blokir dan buka blokir anggota (anggota diblokir tidak bisa menulis atau memberi dukungan), meninjau laporan, dan melihat catatan tindakan. Anggota biasa bisa melaporkan konten lewat tombol "Laporkan". Kata "Moderator" dan "Admin" di kolom bidang usaha dicadangkan.

## Struktur kode
```
server.js            API Express + migrasi database + penyaji file statis
public/
├── index.html       Kerangka halaman (markup + pemanggilan CSS/JS)
├── css/             Urutan muat penting (sama dengan urutan di index.html)
│   base · hero · categories · forum · landing · components · glass
│   auth-profile · responsive · guest · pages
└── js/              Skrip biasa (bukan modul), dimuat berurutan
    data      kategori dan ikon
    state     filter, urutan, pengguna aktif (ME), daftar thread (T)
    utils     $, esc, toast, slug
    api       pemanggil API dan pemuatan thread
    forum     render kategori, daftar thread, halaman thread
    auth      masuk, daftar, requireAuth
    profile   profil anggota dan edit profil
    router    router berbasis hash
    events    klik, pencarian, dialog thread baru
    main      titik masuk (boot)
```
Menambah fitur: tambah endpoint di `server.js`, fungsi pemanggilnya di `js/api.js`, tampilannya di file `js/` yang sesuai. Jika menambah file JS atau CSS baru, daftarkan di `index.html` pada urutan yang benar.
