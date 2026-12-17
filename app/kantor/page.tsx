import type { Metadata } from "next";
import dynamic from "next/dynamic";

// Kantor 3D AI agent. Komponennya dimuat dinamis hanya saat rute
// /kantor dibuka, jadi halaman utama chat tetap ringan.
const Office3D = dynamic(() => import("../components/Office3D"), {
  loading: () => <main className="office-page"><p className="hint">Memuat kantor 3D...</p></main>,
});

export const metadata: Metadata = {
  title: "Kantor AI 3D — Muse Chat",
  description: "Gedung kantor 3D berisi AI agent yang bekerja per divisi.",
};

export default function KantorPage() {
  return <Office3D />;
}
