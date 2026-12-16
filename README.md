# Simulasi Customer Service Muse

Web chattingan simulasi customer service dengan misi strategis. Kamu berperan sebagai CS yang menangani keluhan pelanggan **Kos Bahagia** dan **Toko Online**: air mati, tetangga berisik, WiFi lemot, nunggak sewa, motor hilang, paket telat, barang rusak, salah kirim, refund, dan CS lambat.

Setiap pilihan balasan berpengaruh ke **kepuasan pelanggan**, **reputasi**, **kas**, dan **skor**. Kamu juga bisa mengetik balasan sendiri; sistem menilai kata kunci seperti empati, kecepatan tindakan, teknisi/pengecekan, refund, voucher, dan bahasa yang melempar tanggung jawab.

## Fitur

- Tampilan aplikasi chat CS profesional: sidebar percakapan, avatar inisial, status online, badge belum dibaca, prioritas keluhan, bubble chat, indikator mengetik.
- Panel kanan: profil pelanggan, meter kepuasan, reputasi, kas, skor, level/hari, dan misi hari ini.
- 10 skenario pelanggan, masing-masing 2 tahap keluhan berantai.
- Pilihan balasan strategis atau balasan bebas yang dinilai otomatis.
- Misi yang bisa diklaim hadiahnya.
- Pelanggan baru bisa didatangkan, hari berikutnya bisa dimulai, progres dasar tersimpan di browser.
- Supabase opsional untuk papan skor. Tanpa Supabase, aplikasi tetap jalan penuh dalam mode demo lokal.
- Static export Next.js, siap deploy ke GitHub Pages lewat GitHub Actions.
- Responsif untuk desktop dan HP.

## Jalan lokal

```bash
npm install
npm run dev
```

Buka http://localhost:3000

Build produksi:

```bash
npm run build
```

Hasil static export ada di folder `out/`.

## Konfigurasi Supabase

Supabase bersifat opsional. Tanpa konfigurasi, aplikasi berjalan dengan data lokal/demo dan skor tersimpan di browser.

1. Buat project di [Supabase](https://supabase.com).
2. Buka **SQL Editor**, lalu jalankan isi file [`supabase/schema.sql`](supabase/schema.sql).
3. Buka **Project Settings > API**, salin **Project URL** dan **anon public key**.
4. Buat file `.env.local` dari `.env.example`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

5. Jalankan ulang `npm run dev`. Panel kanan akan menunjukkan **Database: Supabase**, tombol **Simpan skor** akan menulis ke tabel `cs_leaderboard`, dan papan skor teratas akan ditampilkan.

> Catatan keamanan: skema contoh memakai kebijakan RLS publik sederhana agar game demo langsung jalan. Untuk produksi, tambahkan Supabase Auth dan persempit kebijakan insert/update per pengguna.

## Deploy ke GitHub Pages

Repo ini sudah dilengkapi workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

1. Push kode ke branch `main`.
2. Di GitHub, buka **Settings > Pages**.
3. Pada **Build and deployment > Source**, pilih **GitHub Actions**.
4. Workflow akan build static export dengan `NEXT_PUBLIC_BASE_PATH=/nama-repo` dan deploy otomatis.
5. URL hasilnya kira-kira `https://username.github.io/nama-repo/`.

Bila ingin Supabase aktif di GitHub Pages, tambahkan repository variables di **Settings > Secrets and variables > Actions > Variables**:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Anon key memang dirancang untuk dipakai di browser dan dilindungi Row Level Security. Jangan pernah memakai `service_role` key di frontend atau GitHub Pages.

## Deploy ke Vercel / Netlify

Aplikasi ini juga bisa diimpor langsung ke Vercel atau Netlify:

- Framework: Next.js
- Build command: `npm run build`
- Environment variables: `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` bila memakai Supabase
- Untuk domain root, kosongkan `NEXT_PUBLIC_BASE_PATH`

## Struktur proyek

```text
app/
  globals.css      Desain aplikasi chat CS
  layout.tsx       Metadata dan layout dasar
  page.tsx         UI dan gameplay simulasi CS
lib/
  scenarios.ts     Data pelanggan, keluhan, pilihan balasan, misi
  supabase.ts      Integrasi Supabase opsional + fallback demo
supabase/
  schema.sql       Skema database Supabase
.github/workflows/
  deploy.yml       Deploy otomatis ke GitHub Pages
.env.example       Contoh konfigurasi environment
```

## Teknologi

- Next.js App Router
- TypeScript
- React
- Supabase JS (opsional)
- CSS murni, tanpa library UI berat
