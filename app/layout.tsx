import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Muse Chat Room",
  description:
    "Chat room dalam 1 web: Akun 1 dan Akun 2 bisa ngobrol real-time lewat kode room yang sama, plus AI agent Muse AI yang bisa dipanggil dengan @ai.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
