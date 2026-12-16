import { NextResponse } from "next/server";

// Route handler AI agent untuk chat room (jalur cadangan).
//
// Jalur utama sesuai permintaan pengguna adalah halaman /admin: nama AI
// dan API key disimpan di localStorage browser admin dan API dipanggil
// langsung dari browser (lihat lib/ai-config.ts). Route ini hanya dipakai
// bila API key di browser kosong, agar env server tetap bisa jadi
// cadangan yang lebih aman untuk pemakaian publik.
// Konfigurasi lewat environment variable (di Vercel: Settings >
// Environment Variables, lalu redeploy):
//
//   AI_API_KEY   (wajib)  API key penyedia AI. JANGAN pakai awalan
//                         NEXT_PUBLIC_ agar tidak ikut ke browser.
//   AI_MODEL     (opsional) Nama model, mis. "llama-3.3-70b-versatile".
//   AI_BASE_URL  (opsional) Base URL API yang kompatibel OpenAI,
//                         mis. "https://api.groq.com/openai/v1".
//                         Default: "https://api.openai.com/v1".
//
// Bila AI_API_KEY kosong, route ini menjawab jujur bahwa AI belum
// dikonfigurasi. Tidak ada jawaban pura-pura dari sisi server maupun klien.
//
// Catatan deploy: route handler butuh server, jadi aplikasi tidak lagi
// memakai static export. Di Vercel route ini jalan otomatis. Di hosting
// statis murni (mis. GitHub Pages) endpoint ini tidak tersedia dan UI
// akan menampilkan pesan bahwa AI tidak bisa dihubungi.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4o-mini";
const AI_NAME = "Muse AI";

type HistoryItem = { role: "user" | "assistant"; content: string; name?: string };

function aiConfig() {
  const apiKey = process.env.AI_API_KEY?.trim() || "";
  const model = process.env.AI_MODEL?.trim() || DEFAULT_MODEL;
  const baseUrl = (process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return { apiKey, model, baseUrl, configured: Boolean(apiKey) };
}

// GET /api/ai -> status konfigurasi (tanpa membocorkan API key).
export async function GET() {
  const { configured, model } = aiConfig();
  return NextResponse.json({ configured, model: configured ? model : null, name: AI_NAME });
}

// POST /api/ai { question, history? } -> { reply } atau pesan belum dikonfigurasi.
export async function POST(request: Request) {
  const { apiKey, model, baseUrl, configured } = aiConfig();

  if (!configured) {
    return NextResponse.json(
      {
        configured: false,
        error:
          "AI belum dikonfigurasi. Isi nama AI dan API key lewat halaman Admin AI (/admin), atau isi AI_API_KEY di Environment Variables Vercel lalu redeploy.",
      },
      { status: 501 },
    );
  }

  let question = "";
  let history: HistoryItem[] = [];
  try {
    const body = (await request.json()) as { question?: unknown; history?: unknown };
    question = typeof body.question === "string" ? body.question.trim().slice(0, 2000) : "";
    if (Array.isArray(body.history)) {
      history = body.history
        .filter(
          (item): item is HistoryItem =>
            Boolean(item) &&
            typeof item === "object" &&
            ((item as HistoryItem).role === "user" || (item as HistoryItem).role === "assistant") &&
            typeof (item as HistoryItem).content === "string",
        )
        .slice(-12)
        .map((item) => ({
          role: item.role,
          content: item.content.slice(0, 2000),
          name: typeof item.name === "string" ? item.name.slice(0, 40) : undefined,
        }));
    }
  } catch {
    return NextResponse.json({ configured: true, error: "Body permintaan tidak valid." }, { status: 400 });
  }

  if (!question) {
    return NextResponse.json({ configured: true, error: "Pertanyaan kosong." }, { status: 400 });
  }

  const messages = [
    {
      role: "system",
      content:
        `Kamu adalah ${AI_NAME}, peserta AI agent di dalam sebuah chat room. ` +
        "Jawab dalam bahasa Indonesia yang ramah dan ringkas, kecuali pengguna memakai bahasa lain. " +
        "Konteks obrolan room diberikan sebagai riwayat; nama pengirim manusia disebut di awal pesannya bila ada. " +
        "Jangan mengaku sebagai manusia.",
    },
    ...history.map((item) => ({
      role: item.role,
      content: item.role === "user" && item.name ? `${item.name}: ${item.content}` : item.content,
    })),
    { role: "user", content: question },
  ];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, temperature: 0.7, max_tokens: 800 }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("AI provider error", response.status, detail.slice(0, 500));
      return NextResponse.json(
        {
          configured: true,
          error: `Penyedia AI menolak permintaan (HTTP ${response.status}). Periksa AI_API_KEY, AI_MODEL, dan AI_BASE_URL.`,
        },
        { status: 502 },
      );
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = data.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      return NextResponse.json(
        { configured: true, error: "Penyedia AI tidak mengembalikan jawaban." },
        { status: 502 },
      );
    }
    return NextResponse.json({ configured: true, reply: reply.slice(0, 1000), model });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    console.error("AI request failed", error);
    return NextResponse.json(
      {
        configured: true,
        error: aborted
          ? "Permintaan ke AI kehabisan waktu (30 detik). Coba lagi."
          : "Gagal menghubungi penyedia AI. Periksa AI_BASE_URL dan koneksi server.",
      },
      { status: 502 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
