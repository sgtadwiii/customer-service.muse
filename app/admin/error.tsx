"use client";

// Pengaman terakhir halaman admin: bila ada error tak terduga, tampilkan
// pesan yang jelas dan tombol coba lagi, bukan layar hitam
// "Application error: a client-side exception has occurred".

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="app-shell room-shell">
      <section className="room-join card admin-wide">
        <h1>Halaman admin bermasalah</h1>
        <p className="hint">
          Ada error saat memuat halaman admin. Penyebab paling umum: SQL
          terbaru belum dijalankan. Jalankan ulang isi{" "}
          <strong>supabase/schema.sql</strong> di Supabase SQL Editor, lalu
          coba lagi.
        </p>
        {error?.message ? <p className="hint">Detail: {error.message}</p> : null}
        <button type="button" className="primary-btn room-join-btn" onClick={() => reset()}>
          Coba lagi
        </button>
        <p className="hint">
          <a href="/">← Ke chat room</a>
        </p>
      </section>
    </main>
  );
}
