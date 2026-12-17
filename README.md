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
- **AI diam-diam, bisa banyak aktif bersamaan**: tidak ditampilkan di
  UI publik, tapi bisa dipanggil dengan men-tag di pesan bila sudah
  diatur admin. Setiap akun AI punya **username sendiri** (diatur di
  `/admin`, mis. `@groq`, `@gemini`) dan menjawab tag-nya masing-masing;
  **AI utama** menjawab `@muse` dan `@ai`. API key tersimpan di
  Supabase, dipanggil server, tidak pernah sampai ke browser pengguna.
- **Reply chat**: tahan lama bubble, pilih **Balas pesan**, kutipan
  pesan asal tampil di bubble balasan dan bisa diketuk untuk melompat
  ke pesan asal.
- **Tag @username**: ketik `@` di kotak ketik, daftar username yang
  ada di room ini muncul (termasuk @muse/@ai/@play), pilih untuk
  men-tag. Tag tampil menonjol, yang ditag dapat notifikasi.
- **Notifikasi webapp/PWA**: aplikasi bisa dipasang sebagai webapp
  (manifest + ikon + service worker). Aktifkan notifikasi dari menu
  halaman awal; pesan masuk saat aplikasi terbuka/terpasang akan
  muncul sebagai notifikasi dan berbunyi, terutama bila kamu ditag.
  Batas jujur: notifikasi saat aplikasi tertutup total butuh push
  server (Web Push + VAPID), belum termasuk.
- **Popup pemberitahuan**: semua pemberitahuan (berhasil masuk room,
  backup, profil tersimpan, dll) muncul sebagai popup melayang di
  tengah, hilang sendiri atau ditutup tombol Oke.
- **Export chat**: menu ⋮ ada **Backup chat (JSON)** dan
  **Export chat (TXT)** berstruktur rapi (judul room, tanggal, baris
  waktu/pengirim/isi, penanda foto/voice/terenkripsi).
- **Fondasi bot musik**: perintah `.play judul` atau `@play judul`
  dikenali di room, Muse Bot mencatat antrean dan membalas statusnya.
  Lagu **belum diputar**; integrasi berikutnya memakai pemutar resmi
  YouTube (iframe embed) sesuai aturan YouTube, bukan mengambil audio
  saja. Antrean saat ini per browser/room sesi.
- Tampilan ala WhatsApp: daftar percakapan, header chat dengan
  foto/nama/status, bubble pesan, kotak ketik pill dengan emoji 📎
  lampiran foto, tombol bulat mic/kirim, animasi pesan, pembatas
  tanggal, centang ✓ dan ✓✓ biru + waktu dibaca, indikator mengetik,
  dan reaksi emoji. Ikon aksi pesan tidak tampil terus di samping
  bubble: tahan lama bubble-nya (HP) atau klik kanan (laptop) untuk
  membuka menu reaksi emoji, info terkirim/dibaca, serta tarik/hapus
  pesan bila diizinkan.
- **Profil akun + kata sandi opsional**: username unik (@username),
  nama tampilan, dan foto profil (dikecilkan otomatis) tampil di room
  biasa dan chat pribadi. Pengguna bisa **mengatur kata sandi akun**
  di panel Profil; yang disimpan hanya hash SHA-256 + salt di database
  lewat fungsi server, hash tidak bisa dibaca pengguna biasa. Dengan
  kata sandi, @username bisa dipakai lagi di browser/HP lain dan tidak
  bisa diklaim orang lain; admin bisa mereset kata sandi user dari
  `/admin`. **Batas jujur**: ini bukan Supabase Auth — belum ada sesi
  login server, verifikasi email, atau batas percobaan kata sandi, dan
  akun yang belum punya kata sandi bisa dipasangi kata sandi pertama
  oleh orang yang tahu usernamenya. Untuk produksi gunakan Supabase
  Auth. Bubble pesan hanya menampilkan nama + lencana; **@username
  tidak tampil di bubble** — tahan lama/klik kanan pesan (atau klik
  nama/foto pengirim) untuk info pengguna dan tombol chat pribadi.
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
- **Lencana kustom pengguna**: di `/admin` bagian Aturan web (tampil
  grid 2 kolom agar ringkas), pilih username dari **daftar pengguna
  terdaftar** lalu tetapkan logonya: centang biru terverifikasi, AI,
  Admin, Moderator, Developer, Bintang/VIP, atau Bot. Lencana tampil
  di chat, daftar online, profil, dan tabel admin, berlaku realtime.
  AI yang aktif otomatis berlencana AI.
- **Hapus/tarik pesan di room grup**: tahan lama bubble sendiri, sama
  seperti anonymous. Admin bisa mematikan lewat aturan web.
- **Kendali data admin**: di `/admin` ada **tabel daftar user
  terdaftar** (status aktif, ada/tidaknya kata sandi, jumlah pesan),
  daftar room, antrean anonymous, dan statistik. Admin bisa **mengedit
  username user** (pesan, tag, lencana, dan room chat pribadi ikut
  pindah; chat pribadi lama terenkripsi mungkin tidak bisa dibuka lagi
  karena kunci privat terikat username di browser pengguna), **mereset
  atau menghapus kata sandi user**, menghapus pengguna, room, riwayat
  anonymous (per pengguna atau semua), dan membersihkan pesan lama,
  semuanya dengan konfirmasi.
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
   pakai [`supabase/reset.sql`](supabase/reset.sql). Bila database sudah
   jalan dan hanya mau update 2026-12-17 (kata sandi user, edit
   username, multi AI aktif + username AI, lencana kustom) tanpa
   menghapus data, jalankan
   [`supabase/update-2026-12-17.sql`](supabase/update-2026-12-17.sql)
   saja; hasil cek di bawahnya harus `true` semua.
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

## AI Agent (tag @muse / @ai)

Catatan jujur: **Muse/Meta AI tidak menyediakan API key publik** untuk
ditempel ke web ini. Yang bekerja adalah API key penyedia AI yang
kompatibel OpenAI (Groq, Gemini, OpenRouter, OpenAI, dll). Nama AI
bebas diatur admin, misalnya **Muse**, lalu pengguna men-tag
`@muse pertanyaan` atau `@ai pertanyaan` di room dan AI menjawab di
room itu. AI tidak dipakai di chat pribadi terenkripsi agar isi chat
tidak keluar ke penyedia AI.

### Konfigurasi langkah demi langkah

1. Jalankan ulang `supabase/schema.sql` di Supabase SQL Editor
   (atau `supabase/ai-fix.sql` saja untuk perbaikan AI).
2. Di Vercel: Settings, Environment Variables, tambahkan
   `SUPABASE_SERVICE_ROLE_KEY` berisi kunci **sb_secret_...** dari
   Supabase Dashboard, Project Settings, API Keys (atau service_role
   legacy). Jangan pakai sb_publishable_... di env ini, dan
   **jangan** beri awalan `NEXT_PUBLIC_`. Lalu redeploy. Tanpa env
   ini server tidak bisa membaca API key AI dari Supabase.
3. Buka `/admin` langsung lewat URL, login akun admin.
4. Bagian **Akun AI di Supabase**: pilih preset penyedia
   (Groq/Gemini/OpenRouter/OpenAI/custom), isi label, nama AI
   (mis. Muse AI), API key, base URL, model. Klik **Simpan akun ini
   ke Supabase**. Akun satu-satunya, atau bila akun aktif lama API
   key-nya kosong, otomatis jadi aktif; selain itu klik **Jadikan
   aktif**. Panel **Status AI server** di bagian itu harus berbunyi
   AI siap dipakai, lalu klik **Tes koneksi AI**.
5. Di room, tulis `@muse halo` atau `@ai halo`. AI menjawab sebagai
   peserta room. Statistik token per akun tampil di /admin, dicatat
   server dari respons penyedia.

API key tersimpan di tabel `cs_ai_accounts` Supabase, tertutup untuk
pengguna biasa. Admin mengelolanya lewat RPC sesi admin; server
membaca akun aktif memakai service role key. Konfigurasi lama di
localStorage browser admin dimigrasikan otomatis ke Supabase saat
admin login, lalu dihapus dari browser. Cadangan env server
`AI_API_KEY`/`AI_MODEL`/`AI_BASE_URL`/`AI_NAME` tetap didukung bila
akun Supabase kosong.

### Opsi penyedia AI gratis / freemium

| Penyedia | Base URL | Model contoh | Catatan |
| --- | --- | --- | --- |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | Ada tier gratis, batas bisa berubah. |
| Google AI Studio (Gemini) | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.0-flash` | Ada tier gratis model tertentu. |
| OpenRouter | `https://openrouter.ai/api/v1` | `meta-llama/llama-3.3-70b-instruct:free` | Model `:free` bisa berubah. |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | Berbayar. |

## Tabel admin: pesan dan foto

Di `/admin` ada navigasi bagian yang rapi dan responsif: Aturan web,
Kendali data, **Tabel pesan**, **Tabel foto**, Akun AI, Admin lain.
Tabel pesan menampilkan riwayat `cs_room_messages` dan bisa difilter
per kategori (room grup/anonymous/chat pribadi) dan per kode room.
Tabel foto menampilkan foto grup dan anonymous dengan pratinjau, asal
room, pengirim, waktu, dan tombol hapus. Foto sekali lihat yang sudah
dilihat datanya sudah terhapus, statusnya tampil apa adanya. Chat
pribadi terenkripsi tampil sebagai ciphertext, admin tidak bisa
membacanya.

## Kantor AI 3D (/kantor)

Menu **🏢 Kantor AI 3D** di layar awal membuka halaman `/kantor`:
simulasi kantor AI agent 3D interaktif sungguhan memakai **Three.js**
(bukan gambar statis, bukan ilustrasi 2D, bukan dasbor datar) —
dunia mini perusahaan virtual yang selalu hidup. Kamera isometrik
tiga perempat dari atas (ortografik), gedung cutaway tanpa atap,
dinding, lantai, perabot, meja komputer, kursi, dan dekorasi
terlihat; interior warna-warni profesional, cahaya lembut, bayangan
kontak, gaya low-poly kartun 3D, latar biru gelap, seluruh gedung
terlihat di layar. Seret untuk memutar kamera, roda/pinch untuk
zoom, Shift+seret untuk geser, klik NPC untuk memeriksa, jeda dan
kecepatan simulasi di dasbor atas.

Sepuluh area terhubung koridor dan jalur terbuka, semua bisa
dimasuki NPC: **CEO / Manajemen, Developer, Creative Design,
Research, Data Analysis, Marketing, Meeting Room, Server / IT,
Relaxation & Coffee Area, Main Reception**, masing-masing dengan
identitas visual dan perabotnya sendiri (rak server berkedip, meja
rapat + layar presentasi, konter resepsionis, mesin kopi, whiteboard,
rak buku, sofa, tanaman). Nama area mengikuti divisi admin bila
cocok (mis. Teknik, Kreatif, Layanan Pengguna, Direksi).

**NPC adalah wujud AI agent itu sendiri**, bukan karakter terpisah.
Sebagian NPC dikendalikan AI agent asli dari admin, sebagian lain
NPC simulasi dengan perilaku otomatis. Admin memilih di `/admin`
bagian **Kendali NPC kantor** NPC peran mana yang dikendalikan AI
dan agent mana yang mengendalikannya (atau Simulasi saja, atau
Otomatis). Bawaan awal: AI utama menjadi CEO, AI aktif lain
mengikuti divisi penempatannya, peran sisanya simulasi. Dua belas
peran NPC: CEO, Project Manager, Research, Developer, Frontend
Developer, Backend Developer, Designer, Content Creator, Marketing,
Data Analyst, Security, Writer. NPC berkendali AI memakai nama,
username, peran, divisi, tugas, dan status agent aslinya, bisa
ditag dan diinstruksikan, dan tindakannya mengikuti pekerjaan AI
itu; NPC simulasi ditandai jujur "simulasi" di label, sidebar, dan
panel info. Menambah AI agent di admin menambah NPC, menonaktifkan
AI menghilangkan NPC-nya, mengubah username/peran/divisi/tugas
mengubah NPC-nya, semua realtime. Satu AI bisa merangkap 2 divisi.

NPC berperilaku hidup: berjalan antar ruangan dengan navigasi
waypoint (tidak menembus dinding/perabot), duduk di kursi, mengetik,
melihat monitor, berdiri berpikir, berbicara dengan NPC lain, ikut
meeting, berjalan ke area kopi, lalu kembali ke meja, mengikuti
rutinitas harian dan jam simulasi (mis. makan siang). Status kerja
realtime tiap NPC: `IDLE`, `WORKING`, `THINKING`, `RESEARCHING`,
`CODING`, `ANALYZING`, `COMMUNICATING`, `COMPLETED`, `ERROR`, dengan
indikator di label nama, balon bicara, sidebar, dan panel info
(tugas, departemen, riwayat aktivitas, jalan men-tag/menginstruksi).

Overlay antarmuka bersih dan tidak menutupi kantor: sidebar kiri
logo, nama kantor, dan daftar semua AI agent (avatar, nama, peran,
status, tugas sekarang, tanda AI asli/simulasi); dasbor atas total
agent, agent aktif, tugas selesai, tugas berjalan, dan waktu
simulasi; panel bawah log aktivitas terbaru, riwayat komunikasi
agent, dan notifikasi tugas, plus tab instruksi CEO, diskusi,
meeting, dan pelayanan.

**Instruksi pemilik ke CEO**: pemilik memberi instruksi di tab
👑 Instruksi ke CEO; CEO Agent membagikan pekerjaan ke NPC tim
sesuai peran (memakai AI asli bila CEO dikendalikan AI, simulasi
pembagian berbasis kata kunci yang dinyatakan jujur bila belum).
NPC berkendali AI asli yang menerima tugas benar-benar mengerjakan
dan melaporkan hasilnya di diskusi kantor; NPC simulasi
mengerjakannya sebagai simulasi di kantor. Instruksi dan rencana
pembagian tercatat di room diskusi kantor.

**Diskusi via chat room**: panel Diskusi Kantor AI memakai room chat
biasa berkode `KANTOR-AI` yang dibuat otomatis, pesannya sama persis
dengan room chat utama. Tag `@muse`/`@ai`/`@username` memanggil AI
agent asli itu; NPC-nya berstatus berkomunikasi lalu selesai/error.

**Meeting**: peserta AI berjalan berkumpul ke Meeting Room,
menanggapi topik bergiliran lewat `/api/ai`, diskusinya di room
Diskusi Kantor AI, kesimpulan dibuat AI notulis, diposting ke room,
disimpan ke `cs_office_meeting_notes` (bila SQL sudah dijalankan)
dan salinan lokal, bisa diunduh TXT; selesai meeting peserta
kembali ke meja masing-masing.

**Kantor pelayanan**: permintaan masuk Main Reception (lobi) dulu,
diklasifikasi kata kunci aturan admin, diteruskan ke divisi terkait,
ditangani NPC AI agent divisi itu (termasuk yang merangkap), dengan
balon bicara dan status mengikuti tahapnya.

**Customer service chat room tanpa tag**: menu **🛎️ Layanan
Pelanggan AI** di layar awal chat room langsung menghubungkan
pelanggan ke AI lobi/AI pertama tanpa men-tag @muse/@ai. AI lobi
menyambut dan bertanya kebutuhan lebih dulu; jawaban pelanggan
dikenali divisinya dari aturan pengarahan admin, AI lobi mengumumkan
penerusannya, lalu AI agent divisi terkait menjawab dengan nama dan
username-nya sendiri. Pertanyaan yang berubah divisi diteruskan
lagi; kebutuhan yang belum jelas ditanya klarifikasi. Tag tetap
jalan di room biasa; chat pribadi tetap terenkripsi dan tanpa AI.

Admin mengatur semuanya dari `/admin` bagian **Kantor 3D**: judul,
divisi, gedung, ruangan, penempatan AI (utama + merangkap) dan
jabatannya, **kendali NPC (AI asli vs simulasi per peran)**, tugas
tiap AI, peserta + topik meeting bawaan, aturan pengarahan
pelayanan, dan customer service chat room. Tersimpan sebagai satu
dokumen JSON di Supabase tabel `cs_office` lewat RPC sesi admin,
berubah realtime; publik hanya bisa membaca. Jalankan
`supabase/update-2026-12-17-kantor-cs.sql` sekali di SQL Editor bila
belum (aman diulang, tidak menghapus data, tidak menimpa pengaturan
admin; kumulatif termasuk catatan meeting dan room KANTOR-AI).
Revisi dunia 3D ini tidak butuh SQL baru. Kode kantor + Three.js
dimuat dinamis hanya saat `/kantor` dibuka, halaman utama tetap
ringan; di HP sidebar menjadi daftar geser dan panel bertumpuk.

Batas jujur: karakter dan perabot low-poly orisinal dari primitif
Three.js, bukan model 3D bertekstur dan bukan aset gambar referensi;
simulasi NPC berjalan di browser pengunjung (bukan proses latar di
server, posisi NPC bisa sedikit berbeda antar pengunjung); meeting
berjalan di browser yang memulainya; klasifikasi pelayanan dan
pembagian tugas cadangan berdasarkan kata kunci aturan admin, bukan
pemahaman bahasa penuh; NPC simulasi tidak menjawab chat, hanya NPC
berkendali AI asli yang bisa ditag dan mengerjakan instruksi lewat
API AI.

## Rencana bot musik YouTube

Fondasi perintah `.play`/`@play` sudah ada: bot mencatat antrean dan
membalas status di room. Langkah berikutnya: panel pemutar memakai
YouTube IFrame Player resmi, pencarian video lewat YouTube Data API
(butuh API key Google), antrean bersama per room di Supabase, dan
kontrol .skip/.stop/.queue. Pemutaran harus lewat pemutar resmi
YouTube agar sesuai aturan layanan; mengambil audio saja tidak
dilakukan.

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
  kantor/page.tsx        Route /kantor, memuat kantor 3D secara dinamis
  components/Office3D.tsx  Overlay Kantor AI 3D: sidebar agent, dasbor, log, instruksi CEO, diskusi, meeting, pelayanan
  components/office3d/    Dunia 3D Three.js: model area/peran/NPC, simulasi waypoint+tugas, adegan gedung, figur NPC, kamera
  admin/page.tsx         Halaman admin: aturan, tabel pesan/foto, AI Supabase
  admin/OfficeAdmin.tsx  Editor gedung/divisi/ruangan/penempatan AI
  api/ai/route.ts        Route server AI agent (cadangan env AI_API_KEY)
lib/
  office.ts              Tata letak Kantor 3D, divisi, penempatan/merangkap AI, tugas, status, meeting, pengarahan + customer service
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
- Three.js untuk Kantor AI 3D (/kantor, dimuat dinamis)
