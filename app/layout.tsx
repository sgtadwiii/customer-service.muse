import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Simulasi Customer Service Muse",
  description:
    "Web chattingan simulasi customer service dengan misi strategis: tangani keluhan pelanggan kos dan toko online, jaga kepuasan, reputasi, dan kas.",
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
