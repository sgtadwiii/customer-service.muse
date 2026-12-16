# Muse Chat Room

Chat room dalam 1 web. **Akun 1** dan **Akun 2** bisa ngobrol real-time di
room yang sama, dan ada peserta **AI agent bernama Muse AI** yang bisa
dipanggil kapan saja dengan menulis `@ai ...` atau tombol **Tanya AI**.

Halaman utama `/` adalah halaman chat room penuh. Route lama `/room` tetap
bekerja dan menampilkan halaman yang sama, jadi link room yang sudah
dibagikan tidak rusak.

## Fitur

- Masuk room dengan nama akun bebas (mis. Akun 1 / Akun 2) dan kode room
  (ketik sendiri atau klik **Acak**). Kode bisa dibagikan lewat link
  `?room=KODE`, ada tombol **Salin link room**.
- **Mode Supabase Realtime** (env Supabase terisi): chat real-time antar
  perangkat/browser lewat tabel `cs_rooms` + `cs_room_messages`, lengkap
  dengan daftar akun online (presence) di sidebar.
- **Mode demo lokal** (env Supabase kosong): dua panel Akun 1 dan Akun 2
  berdampingan di browser yang sama, pesan tersimpan di `localStorage`
  dan sinkron antar-tab.
- **AI agent Muse AI** ikut sebagai peserta room: panggil dengan `@ai`
  di pesan atau tombol **Tanya AI**. Jawabannya masuk ke room sebagai
  pesan dari Muse AI, lengkap dengan indikator sedang mengetik.
- Tampilan aplikasi chat modern gaya Telegram: sidebar room + daftar
  online, animasi pesan masuk, pembatas tanggal, centang terkirim ✓ dan
  dibaca ✓✓ biru lengkap dengan tanggal/waktu dibaca, indikator
  "sedang mengetik", emoji picker, dan reaksi emoji pada pesan.
- **Profil akun sederhana**: username unik (@username), nama tampilan,
  dan foto profil (dikecilkan otomatis) tampil di room biasa dan chat
  pribadi. Ini klaim username tanpa kata sandi, bukan login aman.
- **Chat anonymous acak**: tombol cari pasangan memasangkanmu acak
  dengan pengguna lain yang online, bisa lewati/ganti pasangan dan
  berhenti. Nama dan foto profil tidak ditampilkan, hanya bendera
  negara. Pasangan lintas negara memicu animasi bendera + banner.
  Negara terdeteksi dari zona waktu/bahasa browser (hanya negara,
  bukan lokasi presisi) dan bisa diganti manual di profil.
- **Chat pribadi @username**: dari anonymous bagikan @username kamu
  atau klik @username pasangan, atau isi @username teman di halaman
  utama, lalu lanjut chat berdua.
- **Pesan suara**: rekam dari mikrofon browser (maks 60 detik),
  tersimpan sebagai data audio terbatas ukuran di baris pesan dan
  ikut dibersihkan setelah 12 jam.
- **Pesan berdurasi 12 jam**: pesan lebih tua dari 12 jam dibersihkan
  dari sisi klien setiap ada pengguna membuka room, agar database
  tidak penuh. Tombol **Backup** mengunduh riwayat chat sebagai file
  JSON sebelum hilang. Pembersihan server sesungguhnya butuh pg_cron
  di Supabase, contoh perintahnya ada di `supabase/schema.sql`.
- **Admin multi akun AI + token**: halaman `/admin` menyimpan beberapa
  akun AI/provider, bisa ganti akun aktif, dan menampilkan pemakaian
  token per akun dari respons API. Hanya terlihat di halaman admin.

## Cara pakai

1. Akun 1 buka webnya, isi nama dan kode room (misalnya `MUSE01`),
   klik **Buat / masuk room**.
2. Akun 2 buka web yang sama, isi nama Akun 2 dan kode room yang sama
   persis, lalu masuk.
3. Keduanya langsung bisa saling kirim pesan. Untuk bertanya ke AI,
   tulis `@ai jelaskan apa itu fotosintesis` lalu Kirim, atau tulis
   pertanyaan lalu klik **Tanya AI**.

## Jalan lokal

```bash
npm install
npm run dev
```

Buka http://localhost:3000

Build produksi:

```bash
npm run build
npm run start
```

## Konfigurasi Supabase (chat antar perangkat)

Supabase bersifat opsional. Tanpa konfigurasi, aplikasi berjalan dalam
mode demo lokal dua panel akun.

1. Buat project di [Supabase](https://supabase.com).
2. Buka **SQL Editor**, lalu jalankan isi file
   [`supabase/schema.sql`](supabase/schema.sql). Skrip ini aman dijalankan
   ulang. Untuk reset total (hapus semua tabel `cs_*` lalu buat ulang),
   pakai [`supabase/reset.sql`](supabase/reset.sql).
3. Buka **Project Settings > API**, salin **Project URL** dan
   **publishable/anon key**.
4. Buat file `.env.local` dari `.env.example`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

5. Jalankan ulang `npm run dev`. Badge di header akan menunjukkan
   **Supabase Realtime**.

Tabel yang dipakai aplikasi sekarang: `cs_rooms`, `cs_room_messages`
(termasuk kolom username, jenis pesan/suara, reaksi, dan tanda dibaca),
`cs_profiles` (username + foto profil), dan `cs_anon_queue` (antrean
pencocokan anonymous). **Penting: jalankan ulang `supabase/schema.sql`
di SQL Editor** setelah memperbarui aplikasi, agar tabel/kolom baru
terbentuk dan tidak muncul error permission denied. Tabel `cs_leaderboard`, `cs_sessions`, dan
`cs_conversations` adalah peninggalan simulasi customer service lama,
sudah tidak dipakai, dan dibiarkan di schema agar data lama tidak hilang.

> Catatan keamanan: skema contoh memakai kebijakan RLS publik sederhana
> agar demo langsung jalan. Untuk produksi, tambahkan Supabase Auth dan
> persempit kebijakan per pengguna. Jangan pernah memakai `service_role`
> key di frontend.

## AI Agent (Muse AI)

Ada dua cara mengaktifkan AI. Jalur utama sesuai permintaan pengguna
adalah halaman admin di browser; env server adalah cadangan.

### Cara utama: halaman Admin AI (/admin)

1. Buka **`/admin`** (atau klik tombol **Admin AI** di header chat room).
2. Tambah akun AI sebanyak yang kamu mau (**+ Tambah akun AI**), pilih
   penyedia, isi label akun, **nama AI** (mis. Muse AI), **API key**
   dari akunmu sendiri, lalu base URL dan model terisi otomatis dari
   preset (boleh diubah manual).
3. Klik **Simpan akun ini di browser**, lalu **Tes koneksi AI**.
   Akun yang dipakai room adalah akun berlabel **Aktif di room**;
   ganti lewat tombol **Jadikan aktif**.
4. Pemakaian token tiap akun (prompt + jawaban + total, jumlah
   panggilan, terakhir dipakai) tampil di kartu akun, hanya di
   halaman admin ini. Angka berasal dari field `usage` respons
   penyedia; bila penyedia tidak mengembalikannya, panggilan dihitung
   tanpa token.
5. Kembali ke chat room, masuk room, tulis `@ai halo` atau klik
   **Tanya AI**.

Konfigurasi itu disimpan di **localStorage browser perangkat admin** dan
API dipanggil **langsung dari browser** dengan format chat completions
yang kompatibel OpenAI (`POST {baseUrl}/chat/completions`).

> **Peringatan keamanan:** API key tersimpan di browser perangkat ini dan
> bisa dilihat siapa pun yang bisa membuka browser ini, termasuk lewat
> DevTools. Hanya untuk pemakaian pribadi/demo di perangkat sendiri.
> Jangan dipakai di komputer bersama, jangan bagikan key, dan gunakan
> tombol **Hapus semua API key** di halaman /admin bila perangkat akan dipakai
> orang lain. Konfigurasi hanya berlaku di browser itu; perangkat lain
> perlu mengisi halaman admin sendiri. Sebagian penyedia juga bisa
> memblokir panggilan langsung dari browser (CORS); bila itu terjadi,
> UI akan mengatakannya dan jalur env server di bawah bisa jadi cadangan.

Bila API key belum diisi, AI di room menyampaikan bahwa ia belum
dikonfigurasi dan mengarahkan ke halaman /admin. Tidak ada jawaban
pura-pura.

### Opsi penyedia AI gratis / freemium

Preset di halaman /admin (dan format yang sama untuk env server):

| Penyedia | Base URL | Contoh model | Catatan |
| --- | --- | --- | --- |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | Ada tier gratis dengan batas rate harian. |
| Google AI Studio (Gemini) | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.0-flash` | Ada tier gratis untuk model Gemini tertentu. |
| OpenRouter | `https://openrouter.ai/api/v1` | model berakhiran `:free` | Beberapa model gratis dengan batas pemakaian. |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | Berbayar, tidak ada tier gratis reguler. |

Batas gratis, daftar model, dan syarat tiap penyedia **bisa berubah
sewaktu-waktu** — cek halaman harga/dokumentasi resmi penyedia sebelum
memakai, dan buat API key dari akunmu sendiri.

### Cara cadangan: env server (AI_API_KEY di Vercel)

Bila API key di browser kosong, aplikasi mencoba route server
[`app/api/ai/route.ts`](app/api/ai/route.ts) yang membaca env:

| Env | Wajib | Keterangan |
| --- | --- | --- |
| `AI_API_KEY` | Ya | API key penyedia AI. **Jangan** beri awalan `NEXT_PUBLIC_`. |
| `AI_MODEL` | Tidak | Nama model. Default `gpt-4o-mini`. |
| `AI_BASE_URL` | Tidak | Base URL API kompatibel OpenAI. Default `https://api.openai.com/v1`. |

Di Vercel, isi env ini di **Settings > Environment Variables**, lalu
**redeploy**. Jalur ini lebih aman untuk pemakaian publik karena key
tidak pernah sampai ke browser, dan tidak kena batasan CORS penyedia.

## Deploy ke Vercel

Aplikasi ini **tidak lagi memakai static export**, karena cadangan AI
agent memakai route handler server (`/api/ai`). Deploy yang didukung
adalah Vercel (atau server Node lain):

1. Import repo ini ke Vercel, framework terdeteksi Next.js otomatis.
2. Isi Environment Variables: `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, dan bila memakai AI:
   `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`.
3. Deploy. Setiap push ke branch utama akan deploy ulang otomatis.

Workflow GitHub Pages lama sudah dihapus: hosting statis murni seperti
GitHub Pages tidak bisa menjalankan `/api/ai`, sehingga cadangan env
server tidak tersedia di sana. Jalur utama halaman /admin tetap bisa
bekerja di hosting statis selama penyedia AI mengizinkan panggilan dari
browser (CORS).

## Struktur proyek

```text
app/
  globals.css            Desain aplikasi chat room
  layout.tsx             Metadata dan layout dasar
  page.tsx               Halaman utama = chat room
  room/page.tsx          Route lama /room, komponen yang sama
  components/RoomChat.tsx  UI + logika chat room dan pemanggilan AI
  admin/page.tsx         Halaman admin: multi akun AI + token di browser
  api/ai/route.ts        Route server AI agent (cadangan env AI_API_KEY)
lib/
  supabase.ts            Klien Supabase opsional + deteksi konfigurasi
  ai-config.ts           Multi akun AI + statistik token localStorage
  profile.ts             Profil username/foto + deteksi negara
supabase/
  schema.sql             Skema database (room, pesan, profil, anonymous)
  reset.sql              Reset total lalu buat ulang skema
.env.example             Contoh konfigurasi environment
```

## Teknologi

- Next.js App Router
- TypeScript
- React
- Supabase JS + Realtime (opsional)
- API AI kompatibel OpenAI (opsional, dari browser via /admin atau route server)
- CSS murni, tanpa library UI berat
