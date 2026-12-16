export type ReplyOption = {
  label: string;
  text: string;
  tone: string;
  satisfaction: number;
  reputation: number;
  cash: number;
  customerReply: string;
};

export type Stage = {
  customerMessage: string;
  options: ReplyOption[];
};

export type Scenario = {
  id: string;
  name: string;
  channel: "Kos Bahagia" | "Toko Online";
  topic: string;
  priority: "Tinggi" | "Sedang" | "Rendah";
  color: string;
  online: boolean;
  startSatisfaction: number;
  profile: string;
  stages: Stage[];
};

const opt = (
  label: string,
  text: string,
  tone: string,
  satisfaction: number,
  reputation: number,
  cash: number,
  customerReply: string,
): ReplyOption => ({ label, text, tone, satisfaction, reputation, cash, customerReply });

export const SCENARIOS: Scenario[] = [
  {
    id: "rina-air",
    name: "Rina Amelia",
    channel: "Kos Bahagia",
    topic: "Air mati sejak pagi",
    priority: "Tinggi",
    color: "#0ea5e9",
    online: true,
    startSatisfaction: 35,
    profile: "Penghuni kamar 204, sudah 8 bulan, bayar selalu lancar.",
    stages: [
      {
        customerMessage:
          "Kak, air di kamar 204 mati sejak pagi. Saya mau berangkat kerja, belum bisa mandi. Tolong dong, ini sudah kedua kalinya minggu ini.",
        options: [
          opt("Empati + teknisi sekarang", "Maaf banget ya Kak Rina, pasti nggak nyaman. Saya langsung panggil teknisi sekarang, estimasi 30 menit sampai. Sambil menunggu, Kakak boleh pakai kamar mandi bersama lantai 1, saya siapkan kuncinya.", "Empati & solusi cepat", 28, 4, -150000, "Makasih Kak, cepat banget responnya. Saya pakai kamar mandi bawah dulu ya."),
          opt("Minta tunggu besok", "Mohon ditunggu ya Kak, teknisinya baru bisa besok pagi. Nanti kami kabari lagi.", "Menunda", -18, -5, 0, "Besok? Saya kerja hari ini Kak. Kecewa banget, padahal bayar nggak pernah telat."),
          opt("Kasih kompensasi sewa", "Maaf ya Kak. Selain teknisi datang hari ini, sewa bulan ini saya potong Rp200 ribu sebagai kompensasi gangguan airnya.", "Kompensasi", 34, 6, -200000, "Wah terima kasih Kak, nggak nyangka dikasih kompensasi. Ditunggu teknisinya ya."),
        ],
      },
      {
        customerMessage: "Teknisinya sudah datang, airnya nyala lagi. Tapi saya khawatir mati lagi minggu depan.",
        options: [
          opt("Jadwalkan cek rutin", "Syukurlah Kak. Saya jadwalkan pengecekan pompa tiap Senin pagi dan saya kirim laporannya ke Kakak, biar nggak kejadian lagi.", "Pencegahan", 22, 5, -50000, "Bagus Kak, jadi tenang. Pelayanannya oke, saya kasih bintang lima."),
          opt("Janji manis saja", "Tenang Kak, nggak akan mati lagi kok. Percaya saja sama kami.", "Janji kosong", -6, -2, 0, "Hmm, kemarin juga dibilang begitu. Ya sudah, semoga beneran."),
          opt("Salahkan penghuni lain", "Kemarin itu karena ada penghuni yang boros air Kak, bukan salah kami.", "Menyalahkan", -20, -6, 0, "Kok malah nyalahin penghuni lain? Saya yang kena dampaknya Kak."),
        ],
      },
    ],
  },
  {
    id: "budi-paket",
    name: "Budi Santoso",
    channel: "Toko Online",
    topic: "Paket telat 5 hari",
    priority: "Tinggi",
    color: "#f59e0b",
    online: true,
    startSatisfaction: 30,
    profile: "Pembeli sepatu Rp850 ribu, pelanggan baru dari marketplace.",
    stages: [
      {
        customerMessage:
          "Min, paket saya sudah 5 hari nggak sampai-sampai. Statusnya stuck di gudang. Ini buat hadiah ulang tahun besok, gimana dong?",
        options: [
          opt("Lacak + kirim ulang ekspres", "Maaf ya Kak Budi. Saya lacak sekarang juga, dan karena ini buat hadiah besok, saya kirim ulang pakai ekspres hari ini tanpa biaya tambahan. Paket lama kalau sampai, boleh Kakak simpan.", "Solusi berani", 36, 7, -120000, "Serius Min? Makasih banyak, saya nggak nyangka dibantu segininya."),
          opt("Suruh tunggu kurir", "Ditunggu saja ya Kak, itu urusan kurirnya, bukan kami. Nanti juga sampai.", "Lempar tanggung jawab", -24, -7, 0, "Enak banget jawabnya. Saya belinya di toko ini, bukan di kurir. Kapok."),
          opt("Voucher 50 ribu", "Maaf Kak, sebagai permintaan maaf kami kasih voucher Rp50 ribu. Paketnya kami bantu pantau tiap hari dan kabari Kakak.", "Kompensasi ringan", 14, 2, -50000, "Ya lumayan lah ada voucher. Tapi hadiahnya tetap telat Min."),
        ],
      },
      {
        customerMessage: "Paket ekspresnya sudah sampai, pas banget sebelum ulang tahun. Makasih ya Min.",
        options: [
          opt("Minta ulasan baik", "Senang dengarnya Kak. Kalau berkenan, boleh bantu ulasan bintang limanya ya, itu sangat membantu toko kami.", "Minta testimoni", 12, 5, 0, "Siap Min, sudah saya kasih bintang lima dan cerita dibantu kirim ulang."),
          opt("Tawarkan produk lain", "Syukur Kak. Oh iya, ada promo kaos kaki beli 2 gratis 1, mau sekalian?", "Jualan agresif", -4, -1, 30000, "Baru juga selesai masalahnya Min, sudah jualan lagi."),
          opt("Tutup sopan", "Sama-sama Kak Budi, senang bisa membantu. Semoga hadiahnya berkesan ya.", "Penutup hangat", 16, 4, 0, "Amin, makasih Min. Next belanja di sini lagi deh."),
        ],
      },
    ],
  },
  {
    id: "sari-berisik",
    name: "Sari Dewi",
    channel: "Kos Bahagia",
    topic: "Tetangga kamar berisik",
    priority: "Sedang",
    color: "#ec4899",
    online: true,
    startSatisfaction: 42,
    profile: "Penghuni kamar 305, kerja shift malam, butuh tidur siang.",
    stages: [
      {
        customerMessage:
          "Kak, tetangga sebelah kamar saya tiap siang main musik kencang-kencang. Saya kerja shift malam, jadi nggak bisa tidur. Sudah saya tegur baik-baik tapi nggak berubah.",
        options: [
          opt("Tegur tetangga + mediasi", "Maaf ya Kak Sari, saya tegur langsung penghuni sebelah hari ini dan ingatkan aturan jam tenang. Kalau masih berisik, kabari saya, ada sanksi bertahap di peraturan kos.", "Tegas & adil", 26, 5, 0, "Makasih Kak, semoga beneran ditegur ya. Saya sudah capek kurang tidur."),
          opt("Suruh pindah kamar", "Kalau begitu Kakak pindah kamar saja ya, ada kamar kosong di lantai 1. Biaya pindahnya Kakak tanggung.", "Beban ke korban", -22, -6, 100000, "Lho, yang berisik dia, yang pindah saya? Nggak adil Kak."),
          opt("Kasih earplug gratis", "Sambil kami proses tegurannya, saya kirim earplug dan masker tidur gratis ke kamar Kakak hari ini ya.", "Bantuan praktis", 18, 3, -40000, "Wah perhatian banget. Makasih Kak, lumayan buat tidur siang ini."),
        ],
      },
      {
        customerMessage: "Siang ini sudah jauh lebih tenang Kak. Tetangga sebelah juga tadi minta maaf ke saya.",
        options: [
          opt("Pantau seminggu", "Senang dengarnya Kak. Saya pantau seminggu ini, kalau berisik lagi langsung saya tindak lebih tegas.", "Tindak lanjut", 18, 4, 0, "Siap Kak, makasih sudah dibantu. Kosnya jadi nyaman lagi."),
          opt("Cuek, anggap selesai", "Oke Kak, berarti selesai ya. Silakan hubungi lagi kalau ada apa-apa.", "Datar", 2, 0, 0, "Ya sudah deh Kak, makasih."),
          opt("Minta Sari maklum", "Namanya juga kos-kosan Kak, sesekali berisik wajar, dimaklumi saja ya.", "Meremehkan", -14, -4, 0, "Baru juga tenang, kok malah disuruh maklum. Hmm."),
        ],
      },
    ],
  },
  {
    id: "agus-rusak",
    name: "Agus Wijaya",
    channel: "Toko Online",
    topic: "Barang rusak saat diterima",
    priority: "Tinggi",
    color: "#8b5cf6",
    online: false,
    startSatisfaction: 28,
    profile: "Pembeli blender Rp620 ribu, sudah kirim foto kerusakan.",
    stages: [
      {
        customerMessage:
          "Min, blender yang saya terima retak di bagian gelasnya. Baru dibuka langsung begini. Saya mau ganti baru atau refund, jangan ribet ya.",
        options: [
          opt("Ganti baru, jemput gratis", "Maaf ya Kak Agus, itu kesalahan packing kami. Saya kirim unit baru hari ini, yang rusak kami jemput gratis, Kakak nggak perlu keluar rumah.", "Garansi tanpa ribet", 34, 6, -180000, "Nah gitu dong Min, cepat. Ditunggu unit barunya."),
          opt("Minta video unboxing", "Boleh kirim video unboxing lengkapnya dulu Kak? Tanpa video kami nggak bisa proses klaim.", "Birokrasi", -16, -4, 0, "Saya nggak rekam video Min. Foto retaknya sudah jelas, masa nggak percaya."),
          opt("Refund penuh", "Baik Kak, kami refund penuh Rp620 ribu hari ini juga ke e-wallet Kakak, barang rusak tidak perlu dikembalikan.", "Refund total", 30, 5, -620000, "Oke Min, refundnya sudah masuk. Makasih, prosesnya cepat."),
        ],
      },
      {
        customerMessage: "Unit penggantinya sudah sampai dan mulus. Packingnya jauh lebih aman sekarang.",
        options: [
          opt("Jelaskan perbaikan packing", "Terima kasih Kak. Sejak kasus Kakak, kami tambah bubble wrap dan stiker fragile di semua paket kaca.", "Transparan", 18, 5, 0, "Bagus Min, toko yang mau belajar dari kesalahan. Saya rekomendasikan ke teman."),
          opt("Minta hapus ulasan buruk", "Kak, ulasan bintang satunya boleh dihapus ya sekarang kan sudah diganti.", "Memaksa", -10, -3, 0, "Nanti saya ubah sendiri Min, jangan dipaksa."),
          opt("Voucher belanja berikutnya", "Sebagai terima kasih sudah sabar, ini voucher Rp75 ribu buat belanja berikutnya ya Kak.", "Bonus loyalitas", 20, 4, -75000, "Wah makasih Min, jadi pengin belanja lagi di sini."),
        ],
      },
    ],
  },
  {
    id: "dina-wifi",
    name: "Dina Putri",
    channel: "Kos Bahagia",
    topic: "WiFi lemot buat WFH",
    priority: "Sedang",
    color: "#14b8a6",
    online: true,
    startSatisfaction: 45,
    profile: "Penghuni kamar 402, WFH, sering meeting online.",
    stages: [
      {
        customerMessage:
          "Kak, WiFi lantai 4 lemot banget, meeting saya putus-putus. Padahal di brosur katanya WiFi kencang buat WFH.",
        options: [
          opt("Tambah access point", "Maaf ya Kak Dina. Minggu ini kami pasang access point tambahan di lantai 4 dan naikkan bandwidth-nya. Saya kabari begitu selesai.", "Investasi fasilitas", 26, 5, -300000, "Akhirnya. Makasih Kak, ditunggu kabar baiknya."),
          opt("Suruh beli paket data", "Kalau buat meeting penting, Kakak beli paket data sendiri saja dulu ya biar aman.", "Lempar biaya", -20, -5, 0, "Saya bayar kos sudah termasuk WiFi Kak, masa beli lagi."),
          opt("Cek & restart router", "Saya cek router lantai 4 sekarang dan restart dari sini. Coba Kakak tes lagi 10 menit lagi ya, kabari hasilnya.", "Tindakan cepat", 16, 3, 0, "Oke Kak, saya coba. Semoga membaik."),
        ],
      },
      {
        customerMessage: "WiFi-nya sudah kencang lagi Kak, meeting hari ini lancar jaya.",
        options: [
          opt("Tawarkan upgrade kamar WFH", "Senang dengarnya Kak. Oh iya, ada kamar pojok yang lebih tenang buat WFH, kalau mau lihat-lihat dulu boleh.", "Upsell halus", 8, 2, 50000, "Boleh Kak, nanti saya lihat. Makasih infonya."),
          opt("Minta testimoni", "Makasih Kak. Kalau ada teman yang cari kos WFH-friendly, boleh rekomendasikan kami ya.", "Referral", 14, 4, 0, "Siap Kak, teman kantor saya lagi cari kos juga."),
          opt("Tutup singkat", "Oke Kak, sama-sama.", "Datar", 0, 0, 0, "Iya Kak."),
        ],
      },
    ],
  },
  {
    id: "fajar-refund",
    name: "Fajar Nugroho",
    channel: "Toko Online",
    topic: "Minta refund, berubah pikiran",
    priority: "Rendah",
    color: "#64748b",
    online: true,
    startSatisfaction: 55,
    profile: "Pembeli jaket Rp350 ribu, ukuran ternyata kekecilan.",
    stages: [
      {
        customerMessage:
          "Min, jaketnya kekecilan. Bisa refund saja nggak? Saya malas tukar-tukar, uangnya balik saja.",
        options: [
          opt("Tukar ukuran gratis ongkir", "Bisa Kak. Tapi kalau tukar ukuran, ongkir kami tanggung dan ada stok ukuran di atasnya. Lebih cepat daripada refund. Mau saya proses tukarnya?", "Arahkan ke tukar", 18, 3, -30000, "Oh boleh juga Min, tukar saja kalau ongkir gratis."),
          opt("Refund sesuai kebijakan", "Baik Kak, refund bisa diproses 3 hari kerja setelah barang kami terima. Ongkir kirim balik ditanggung pembeli ya.", "Sesuai aturan", 4, 1, -350000, "Ya sudah Min, saya kirim balik besok."),
          opt("Tolak mentah-mentah", "Nggak bisa refund Kak, barang sudah dibeli ya sudah. Baca aturan toko dulu.", "Kasar", -26, -7, 0, "Jawabannya nggak enak banget. Saya laporin ke marketplace ya."),
        ],
      },
      {
        customerMessage: "Jaket ukuran barunya pas banget Min. Makasih sudah dibantu tukar.",
        options: [
          opt("Sapa hangat", "Senang dengarnya Kak Fajar, semoga awet jaketnya. Ditunggu order berikutnya.", "Penutup hangat", 14, 3, 0, "Siap Min, langganan deh di sini."),
          opt("Kirim katalog promo", "Ini katalog promo bulan ini Kak, banyak diskon. Buruan sebelum habis.", "Spam promo", -6, -2, 20000, "Nanti dulu Min, baru beli jaket."),
          opt("Minta ulasan", "Boleh bantu ulasan positifnya Kak, soal proses tukar yang mudah ini.", "Minta testimoni", 10, 4, 0, "Oke Min, sudah saya ulas bintang lima."),
        ],
      },
    ],
  },
  {
    id: "maya-nunggak",
    name: "Maya Kusuma",
    channel: "Kos Bahagia",
    topic: "Nunggak sewa 2 bulan",
    priority: "Tinggi",
    color: "#ef4444",
    online: true,
    startSatisfaction: 40,
    profile: "Penghuni kamar 107, baru kena PHK, nunggak Rp2,4 juta.",
    stages: [
      {
        customerMessage:
          "Kak, maaf saya nunggak dua bulan. Saya baru kena PHK dan masih cari kerja. Jangan diusir dulu ya Kak, saya janji nyicil.",
        options: [
          opt("Cicilan 3x tanpa bunga", "Turut prihatin ya Kak Maya. Kita buat cicilan 3 kali tanpa bunga, mulai bulan ini semampunya dulu. Saya bantu carikan info lowongan juga.", "Empati & solusi", 30, 6, 400000, "Makasih banyak Kak, saya cicil mulai minggu ini. Doakan dapat kerja ya."),
          opt("Ancam usir minggu ini", "Kalau minggu ini nggak lunas, terpaksa kamar kami kosongkan ya Kak. Aturannya begitu.", "Ancaman", -28, -8, 0, "Kak, saya lagi susah malah diancam. Saya cerita ke penghuni lain ya."),
          opt("Minta deposit dipakai", "Deposit Kakak bisa kami pakai dulu buat nutup satu bulan, sisanya dicicil. Setuju ya Kak?", "Solusi tengah", 16, 3, 800000, "Boleh Kak, pakai deposit dulu saja. Makasih pengertiannya."),
        ],
      },
      {
        customerMessage: "Kak, saya sudah dapat kerja baru. Cicilan pertama sudah saya transfer ya.",
        options: [
          opt("Apresiasi & semangati", "Alhamdulillah, selamat ya Kak Maya. Terima kasih sudah menepati janji. Semoga lancar kerja barunya.", "Apresiasi", 20, 5, 400000, "Makasih Kak sudah nggak mengusir saya waktu susah. Saya betah di kos ini."),
          opt("Tagih sisanya sekarang", "Bagus. Sisanya tolong dilunasi minggu ini juga ya, jangan ditunda lagi.", "Menekan", -12, -3, 400000, "Iya Kak, saya usahakan. Tapi nada bicaranya tolong dijaga ya."),
          opt("Tawarkan perpanjangan diskon", "Karena Kakak kooperatif, perpanjangan semester depan saya kasih diskon 10 persen.", "Reward loyalitas", 18, 4, -100000, "Wah makasih Kak, pasti saya perpanjang."),
        ],
      },
    ],
  },
  {
    id: "tito-salah",
    name: "Tito Ramadhan",
    channel: "Toko Online",
    topic: "Salah kirim warna",
    priority: "Sedang",
    color: "#06b6d4",
    online: true,
    startSatisfaction: 48,
    profile: "Pembeli tas Rp280 ribu, pesan hitam dikirim cokelat.",
    stages: [
      {
        customerMessage:
          "Min, saya pesan tas warna hitam, yang datang cokelat. Saya nggak suka warna cokelat. Gimana ini?",
        options: [
          opt("Kirim hitam + tas cokelat gratis", "Maaf ya Kak Tito, itu salah gudang kami. Warna hitam saya kirim hari ini, yang cokelat boleh Kakak simpan atau kasih ke teman, gratis.", "Solusi royal", 32, 6, -150000, "Wah serius Min? Makasih, jadi dapat dua tas."),
          opt("Tukar, ongkir pembeli", "Boleh ditukar Kak, tapi ongkir kirim balik ditanggung Kakak ya.", "Setengah hati", -10, -3, 0, "Yang salah toko, yang bayar ongkir saya. Nggak adil Min."),
          opt("Diskon 30% ambil cokelat", "Kalau Kakak mau ambil yang cokelat, kami refund 30 persen harganya. Tasnya tetap bagus kok.", "Kompromi", 12, 2, -84000, "Hmm, boleh deh Min. Lumayan dapat diskon."),
        ],
      },
      {
        customerMessage: "Tas hitamnya sudah sampai Min, sesuai pesanan. Yang cokelat saya kasih ke adik.",
        options: [
          opt("Tutup hangat", "Senang dengarnya Kak. Maaf sekali lagi atas kesalahan kami, semoga tasnya awet.", "Penutup hangat", 16, 4, 0, "Siap Min, pelayanan toko ini top."),
          opt("Minta ulasan", "Boleh bantu ulasan bintang limanya Kak, soal penanganan salah kirim ini.", "Minta testimoni", 10, 4, 0, "Oke Min, sudah saya kasih."),
          opt("Diam saja", "Oke Kak.", "Datar", -2, 0, 0, "Iya Min."),
        ],
      },
    ],
  },
  {
    id: "nina-aman",
    name: "Nina Kartika",
    channel: "Kos Bahagia",
    topic: "Motor hilang di parkiran",
    priority: "Tinggi",
    color: "#dc2626",
    online: true,
    startSatisfaction: 22,
    profile: "Penghuni kamar 310, motor hilang semalam dari parkiran kos.",
    stages: [
      {
        customerMessage:
          "Kak, motor saya hilang dari parkiran kos semalam! Padahal ada satpam dan CCTV. Saya harus lapor polisi, tolong bantu rekaman CCTV-nya.",
        options: [
          opt("Bantu CCTV + dampingi lapor", "Ya ampun, maaf banget Kak Nina. Rekaman CCTV sudah saya amankan, saya dampingi Kakak lapor polisi hari ini, dan keamanan parkiran kami evaluasi total.", "Sigap & mendampingi", 30, 6, -100000, "Makasih Kak, saya panik banget. Ditunggu rekamannya ya."),
          opt("Bukan tanggung jawab kos", "Kehilangan di parkiran bukan tanggung jawab pengelola Kak, sesuai perjanjian sewa.", "Lepas tangan", -30, -9, 0, "Saya bayar kos termasuk parkir dan keamanan Kak. Ini keterlaluan, saya viralkan."),
          opt("Kompensasi + keamanan baru", "Selain bantu laporan polisi, kami pasang gerbang otomatis dan tambah satpam malam mulai minggu ini, plus kompensasi transport buat Kakak.", "Perbaikan sistem", 34, 7, -500000, "Makasih Kak, semoga motor saya ketemu dan nggak ada korban lain."),
        ],
      },
      {
        customerMessage: "Polisi bilang rekaman CCTV-nya jelas, pelaku sudah teridentifikasi. Makasih banyak bantuannya Kak.",
        options: [
          opt("Update keamanan ke semua", "Syukurlah Kak. Kami juga umumkan peningkatan keamanan ke semua penghuni biar pada tenang.", "Komunikasi publik", 18, 6, -50000, "Bagus Kak, penghuni lain jadi nggak waswas."),
          opt("Minta jangan cerita", "Kak, tolong jangan cerita ke penghuni lain ya soal kehilangan ini, biar kos nggak sepi.", "Menutupi", -22, -7, 0, "Kok malah minta ditutupi? Penghuni lain berhak tahu Kak."),
          opt("Tawarkan kamar dekat pos", "Kalau Kakak masih waswas, ada kamar dekat pos satpam, boleh pindah gratis.", "Perhatian ekstra", 16, 4, 0, "Makasih Kak, saya pikir-pikir dulu ya."),
        ],
      },
    ],
  },
  {
    id: "rudi-lambat",
    name: "Rudi Hartono",
    channel: "Toko Online",
    topic: "CS lambat membalas",
    priority: "Sedang",
    color: "#f97316",
    online: true,
    startSatisfaction: 38,
    profile: "Pembeli langganan, sudah 8 kali order, chat kemarin dibalas 6 jam.",
    stages: [
      {
        customerMessage:
          "Min, kemarin saya chat dari pagi baru dibalas sore. Padahal saya langganan tetap di sini. Kalau CS-nya lambat begini, saya pindah toko sebelah saja.",
        options: [
          opt("Minta maaf + prioritas langganan", "Maaf banget ya Kak Rudi, kemarin antrean chat lagi penuh. Mulai sekarang Kakak saya tandai pelanggan prioritas, chat Kakak dibalas duluan. Ini juga ada voucher loyalitas buat Kakak.", "Prioritas VIP", 28, 5, -60000, "Nah, dihargai juga saya sebagai langganan. Oke Min, saya stay."),
          opt("Alasan sibuk", "Kemarin kami sibuk banget Kak, banyak orderan. Mohon maklum ya.", "Alasan", -8, -2, 0, "Semua toko juga sibuk Min, tapi CS-nya tetap cepat."),
          opt("Salahkan sistem", "Itu sistem chatnya yang error Kak, bukan kami.", "Lempar ke sistem", -14, -4, 0, "Alasan terus. Ya sudah, saya pertimbangkan pindah."),
        ],
      },
      {
        customerMessage: "Chat saya hari ini dibalas dalam 2 menit. Nah, begini dong Min.",
        options: [
          opt("Jaga konsistensi", "Siap Kak Rudi, kami jaga terus kecepatan balasnya, apalagi buat pelanggan setia seperti Kakak.", "Komitmen", 16, 4, 0, "Mantap Min, lanjut langganan."),
          opt("Minta order lagi", "Sekalian order lagi yuk Kak, ada stok baru masuk.", "Jualan", 2, 0, 50000, "Nanti Min, stok di rumah masih ada."),
          opt("Tutup singkat", "Oke Kak, makasih.", "Datar", 0, 0, 0, "Iya Min."),
        ],
      },
    ],
  },
];

export const MISSIONS = [
  { id: "resolve5", title: "Selesaikan 5 keluhan", description: "Tutup 5 percakapan dengan status selesai.", target: 5, rewardCash: 500000, rewardScore: 250 },
  { id: "rep90", title: "Reputasi tetap 90+", description: "Jaga reputasi di angka 90 atau lebih saat klaim.", target: 90, rewardCash: 300000, rewardScore: 200 },
  { id: "happy3", title: "3 pelanggan sangat puas", description: "Buat 3 pelanggan mencapai kepuasan 85+.", target: 3, rewardCash: 400000, rewardScore: 300 },
  { id: "cashplus", title: "Kas naik Rp1 juta", description: "Naikkan kas Rp1 juta dari modal awal lewat keputusan cerdas.", target: 1000000, rewardCash: 250000, rewardScore: 200 },
];
