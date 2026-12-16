/** @type {import('next').NextConfig} */
// Aplikasi tidak lagi memakai static export (output: "export") karena
// AI agent berjalan lewat route handler server di app/api/ai/route.ts.
// Deploy yang didukung: Vercel (atau server Node lain) agar /api/ai hidup.
// Di hosting statis murni seperti GitHub Pages, halaman chat tetap bisa
// tampil tetapi endpoint AI tidak tersedia dan UI akan mengatakannya.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig = {
  basePath,
  assetPrefix: basePath || undefined,
  images: { unoptimized: true },
};

export default nextConfig;
