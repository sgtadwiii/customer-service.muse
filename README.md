# Muse Chat Room

Chat room real-time ala WhatsApp dalam 1 web, untuk publik dan kebanyakan
pengguna HP. Layar awal berupa daftar menu/percakapan, lalu masuk ke layar
chat penuh dengan tombol kembali. **Mode gelap adalah bawaan**, bisa diganti
terang lewat tombol ☀️/🌙 dan pilihan tersimpan.

Route lama `/room` tetap bekerja dan menampilkan halaman yang sama, jadi
link room yang sudah dibagikan tidak rusak. Halaman admin AI di `/admin`
sengaja **tidak ditautkan** dari tampilan publik; buka langsung lewat URL.

## Fitur

- Masuk room dengan nama bebas dan kode room (ketik sendiri atau **Acak**).
  Room terakhir tampil di daftar awal, ketuk untuk masuk lagi. Link room
  bisa disalin dari menu ⋮ di layar chat.
- **Kunci room**: buat room baru sambil mengisi kata sandi, atau kunci dari
  menu ⋮ di dalam room. Pengguna lain wajib memasukkan kata sandi itu.
  Yang disimpan hanya hash SHA-256 + salt dan verifikasi berjalan di
  server Supabase; kata sandi mentah tidak disimpan dan hash tidak bisa
  dibaca dari frontend. Batas jujur: ini penghalang masuk lewat aplikasi,
  bukan enkripsi end-to-end, dan kata sandi tetap bisa ditebak lewat
  percobaan berulang, jadi pakai yang tidak gampang ditebak.
- **Share foto**: tombol 📎 di kotak ketik mengirim foto (dikompres JPEG
  maks 1280px di browser, teks yang sedang diketik jadi keterangan).
  Ada pilihan **Foto biasa** (tersimpan di chat, bisa diklik membesar)
  atau **👁 Sekali lihat**: penerima mengetuk untuk membuka, setelah itu
  data foto dihapus dari database agar hemat penyimpanan. Batas jujur:
  penerima tetap bisa tangkapan layar saat foto tampil. Foto biasa
  disimpan sebagai data URL terbatas di baris pesan dan ikut terunduh
  saat Backup.
- **Mode Supabase Realtime** (env Supabase terisi): chat real-time antar
  perangkat/browser lewat tabel `cs_rooms` + `cs_room_messages`. Status
  online tampil di header chat, daftarnya di menu ⋮.
- **Mode demo lokal** (env Supabase kosong): dua panel Akun 1 dan Akun 2
  berdampingan di browser yang sama, pesan tersimpan di `localStorage`
  dan sinkron antar-tab.
- **AI diam-diam**: tidak ditampilkan di UI publik, tapi tetap bisa
  dipanggil dengan menulis `@ai ...` di pesan bila sudah diatur di
  `/admin`. Bila belum diatur, jawabannya singkat bahwa AI belum tersedia.
- Tampilan ala WhatsApp: daftar percakapan, header chat dengan
  foto/nama/status, bubble pesan, kotak ketik pill dengan emoji 📎
  lampiran foto, tombol bulat mic/kirim, animasi pesan, pembatas
  tanggal, centang ✓ dan ✓✓ biru + waktu dibaca, indikator mengetik,
  dan reaksi emoji. Ikon aksi pesan tidak tampil terus di samping
  bubble: tahan lama bubble-nya (HP) atau klik kanan (laptop) untuk
  membuka menu reaksi emoji, info terkirim/dibaca, serta tarik/hapus
  pesan bila diizinkan.
- **Profil akun sederhana**: username unik (@username), nama tampilan,
  dan foto profil (dikecilkan otomatis) tampil di room biasa dan chat
  pribadi. Ini klaim username tanpa kata sandi, bukan login aman.
- **Bubble kanan-kiri**: pesan kita di kanan, pesan lawan di kiri, di
  room, anonymous, dan chat pribadi. Penentunya identitas sesi
  pengirim (`sender_session`), bukan nama, karena di anonymous kedua
  pihak sama-sama "Orang Asing". Header chat hanya menampilkan status
  online/offline atau jumlah yang online.
- **Lawan keluar**: di anonymous, bila pasangan keluar/offline muncul
  popup; bawaan aturan admin, pengguna bisa tetap di room untuk
  membaca ulang chat (kotak ketik terkunci) atau cari pasangan baru
  dari dalam room tanpa keluar halaman. Admin bisa mengubah aturan
  ini jadi wajib memilih. Di chat pribadi, popup muncul bila lawan
  keluar dan kotak ketik terkunci sampai dia online lagi. Room grup
  berbeda: tetap bisa mengirim pesan walaupun tidak ada pengguna
  lain yang aktif, tanpa popup lawan keluar. Deteksi memakai
  presence dengan jeda 3,5 detik agar kedip koneksi sesaat tidak
  dianggap keluar.
- **Chat anonymous acak**: menu anonymous menampilkan berapa browser
  yang online sekarang (unik per browser, yang sedang membuka halaman
  awal/mencari pasangan). Tombol cari pasangan memasangkanmu acak
  dengan pengguna lain yang online, bisa lewati/ganti pasangan dan
  berhenti, dan cari pasangan lagi dari dalam room anonymous tanpa
  keluar halaman. Nama dan foto profil tidak ditampilkan, hanya
  bendera negara. "Pasangan ditemukan" dan info lintas negara tampil
  sebagai pesan sistem di tengah chat dan hilang setelah percakapan
  lebih dari 4 pesan. Riwayat anonymous tidak lagi menu terpisah di
  halaman awal: percakapan sebelumnya tampil di dalam room anonymous
  yang sama, di atas percakapan sekarang, dipisah penanda "Pengguna
  telah meninggalkan Anda • tanggal jam". Itu hanya untuk pengguna
  yang sudah membuat profil dan selama pesan belum kedaluwarsa;
  tamu tanpa akun, keluar = chat hilang.
  Di anonymous juga ada **hapus pesan** dan **tarik pesan** sendiri,
  bisa dimatikan admin.
  Negara terdeteksi dari zona waktu/bahasa browser (hanya negara,
  bukan lokasi presisi) dan bisa diganti manual di profil.
- **Chat pribadi @username**: dari anonymous bagikan @username kamu
  atau klik @username pasangan, atau isi @username teman di halaman
  utama, lalu lanjut chat berdua.
- **Pesan suara**: rekam dari mikrofon browser (maks 60 detik),
  tersimpan sebagai data audio terbatas ukuran di baris pesan dan
  ikut dibersihkan setelah 12 jam.
- **Pesan berdurasi diatur admin**: bawaan 12 jam, admin bisa mengubah
  berapa jam pesan disimpan sebelum dibersihkan dari sisi klien setiap
  ada pengguna membuka room, agar database tidak penuh. Tombol **Backup** mengunduh riwayat chat sebagai file
  JSON sebelum hilang. Pembersihan server sesungguhnya butuh pg_cron
  di Supabase, contoh perintahnya ada di `supabase/schema.sql`.
- **Admin login + aturan web + AI**: halaman `/admin` wajib login akun
  admin. Akun admin pertama dibuat dari halaman itu (segera buat agar
  tidak diambil orang lain), akun berikutnya hanya oleh admin yang
  login. Admin mengatur aturan web untuk semua pengguna, tersimpan di
  tabel `cs_settings`: lama pesan disimpan, hapus/tarik pesan
  anonymous, perilaku pasangan keluar, riwayat anonymous, foto sekali
  lihat, kirim foto, pesan suara, buka/tutup anonymous, dan
  pengumuman halaman awal. Di halaman yang sama ada multi akun
  AI/provider, ganti akun aktif, dan pemakaian token per akun.

## Diskusi Bersama Admin, centang biru, kendali data, enkripsi

- **Diskusi Bersama Admin**: room bawaan di halaman awal, ketuk langsung
  masuk tanpa kode (kode internal `DISKUSI-ADMIN`). Untuk pengguna yang
  baru pertama kali datang dan belum tahu kode room.
- **Centang biru admin**: di `/admin` bagian Aturan web, isi
  "Username admin terverifikasi" (pisahkan koma). Username itu tampil
  dengan centang biru di chat dan daftar online. Username profilnya
  harus sama persis.
- **Hapus/tarik pesan di room grup**: tahan lama bubble sendiri, sama
  seperti anonymous. Admin bisa mematikan lewat aturan web.
- **Kendali data admin**: di `/admin` ada tabel pengguna aktif dan list
  username, daftar room, antrean anonymous, dan statistik. Admin bisa
  menghapus pengguna, room, riwayat anonymous (per pengguna atau
  semua), dan membersihkan pesan lama, semuanya dengan konfirmasi.
- **Enkripsi end-to-end yang jujur**: chat pribadi `@username`
  terenkripsi di browser peserta (ECDH P-256 + AES-GCM). Kunci privat
  hanya di browser masing-masing, kunci publik di profil. Server dan
  admin hanya melihat ciphertext, jadi **admin tidak bisa membaca chat
  pribadi terenkripsi**. Room grup (termasuk Diskusi Bersama Admin) dan
  chat anonymous **tidak** terenkripsi end-to-end agar admin bisa
  memoderasi; keterangan ini ditampilkan di aplikasi. Metadata (siapa
  dengan siapa, jam, tanda dibaca) tetap terlihat server. Pindah
  browser/HP atau hapus data browser berarti pesan pribadi lama tidak
  bisa dibuka lagi. Bila lawan belum punya kunci enkripsi, pesan
  pribadi tidak dikirim sama sekali, tidak jatuh ke teks biasa.

## Cara pakai

1. Buka webnya. Baru pertama kali? Ketuk **Diskusi Bersama Admin**,
   langsung masuk tanpa kode. Room lain: ketuk **Room chat**, isi nama
   dan kode room (misalnya `KELAS12`), lalu **Masuk room**. Untuk
   mengunci room baru, sekalian isi kata sandi room.
2. Pengguna lain membuka web yang sama dan masuk dengan kode yang sama
   (plus kata sandi bila room terkunci).
3. Layar chat terbuka penuh; tombol ← kembali ke daftar. Kirim teks,
   emoji, foto (📎), atau suara (🎤).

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

5. Jalankan ulang `npm run dev`. Chat antar perangkat langsung aktif.

Tabel yang dipakai aplikasi sekarang: `cs_rooms`, `cs_room_messages`
(termasuk kolom username, jenis pesan/suara/foto, reaksi, tanda dibaca,
dan kunci room),
`cs_profiles` (username + foto profil), `cs_anon_queue` (antrean
pencocokan anonymous), `cs_settings` (aturan web dari admin), serta
`cs_admins` + `cs_admin_sessions` (login admin, hanya lewat fungsi
server, kata sandi dan token tersimpan ter-hash). **Penting: jalankan ulang `supabase/schema.sql`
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

1. Buka **`/admin`** langsung lewat URL dan **login akun admin** (buat
   akun admin pertama bila belum ada). Halaman ini sengaja tidak
   ditautkan dari tampilan publik. Aturan web diatur di bagian
   **Aturan web** halaman yang sama.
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
5. Kembali ke chat room, masuk room, tulis `@ai halo`.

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

Bila API key belum diisi, panggilan `@ai` dijawab singkat bahwa AI belum
tersedia, tanpa menyebut halaman admin ke publik. Tidak ada jawaban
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
