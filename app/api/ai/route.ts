import { NextResponse } from "next/server";

// AI agent chat room. Konfigurasi akun AI (termasuk API key) disimpan
// admin di Supabase tabel cs_ai_accounts lewat halaman /admin, BUKAN di
// localStorage. Server membaca akun aktif memakai
// SUPABASE_SERVICE_ROLE_KEY (env server Vercel, tanpa awalan
// NEXT_PUBLIC_) sehingga API key tidak pernah sampai ke browser
// pengguna. Cadangan: env AI_API_KEY/AI_MODEL/AI_BASE_URL.
//
// Catatan jujur: Muse/Meta AI tidak menyediakan API key publik untuk
// ditempel ke web ini. Yang bekerja adalah API key penyedia AI yang
// kompatibel OpenAI (Groq, Gemini, OpenRouter, OpenAI, dll) yang
// diatur admin; nama AI-nya bebas, mis. "Muse", lalu ditag @muse/@ai.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4o-mini";

type HistoryItem = { role: "user" | "assistant"; content: string; name?: string };
type AiRow = {
  id: string; label: string; name: string; api_key: string;
  base_url: string; model: string; is_active: boolean;
  usage: Record<string, unknown> | null;
};

const hits = new Map<string, number[]>();
function rateLimited(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 30;
}

function supabaseServer() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  return url && serviceKey ? { url: url.replace(/\/+$/, ""), serviceKey } : null;
}

async function fetchAiRow(accountId?: string): Promise<AiRow | null> {
  const server = supabaseServer();
  if (!server) return null;
  const query = accountId ? `id=eq.${encodeURIComponent(accountId)}` : "is_active=eq.true";
  const response = await fetch(
    `${server.url}/rest/v1/cs_ai_accounts?select=*&${query}&limit=1`,
    { headers: { apikey: server.serviceKey, Authorization: `Bearer ${server.serviceKey}` }, cache: "no-store" },
  ).catch(() => null);
  if (!response?.ok) return null;
  const rows = (await response.json().catch(() => [])) as AiRow[];
  return rows[0] || null;
}

async function recordUsage(row: AiRow, usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null) {
  const server = supabaseServer();
  if (!server) return;
  const prev = (row.usage || {}) as Record<string, number | string | null>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const next = {
    calls: num(prev.calls) + 1,
    promptTokens: num(prev.promptTokens) + (usage?.promptTokens || 0),
    completionTokens: num(prev.completionTokens) + (usage?.completionTokens || 0),
    totalTokens: num(prev.totalTokens) + (usage?.totalTokens || 0),
    callsWithoutUsage: num(prev.callsWithoutUsage) + (usage ? 0 : 1),
    lastUsedAt: new Date().toISOString(),
    lastModel: row.model,
  };
  await fetch(`${server.url}/rest/v1/cs_ai_accounts?id=eq.${encodeURIComponent(row.id)}`, {
    method: "PATCH",
    headers: {
      apikey: server.serviceKey, Authorization: `Bearer ${server.serviceKey}`,
      "Content-Type": "application/json", Prefer: "return=minimal",
    },
    body: JSON.stringify({ usage: next, updated_at: new Date().toISOString() }),
  }).catch(() => undefined);
}

async function resolveConfig(accountId?: string) {
  const row = await fetchAiRow(accountId);
  if (row?.api_key) {
    return {
      row, name: row.name || "Muse AI", apiKey: row.api_key,
      model: row.model || DEFAULT_MODEL,
      baseUrl: (row.base_url || DEFAULT_BASE_URL).replace(/\/+$/, ""),
      configured: true, source: "supabase" as const,
    };
  }
  const apiKey = process.env.AI_API_KEY?.trim() || "";
  return {
    row: null, name: process.env.AI_NAME?.trim() || "Muse AI", apiKey,
    model: process.env.AI_MODEL?.trim() || DEFAULT_MODEL,
    baseUrl: (process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    configured: Boolean(apiKey), source: "env" as const,
  };
}

export async function GET() {
  const config = await resolveConfig();
  return NextResponse.json({
    configured: config.configured, name: config.name,
    model: config.configured ? config.model : null,
    source: config.configured ? config.source : null,
    needsServiceRole: !supabaseServer(),
  });
}

export async function POST(request: Request) {
  if (rateLimited(request)) {
    return NextResponse.json({ configured: true, error: "Terlalu banyak permintaan AI. Tunggu sebentar." }, { status: 429 });
  }
  let question = "";
  let history: HistoryItem[] = [];
  let accountId = "";
  try {
    const body = (await request.json()) as { question?: unknown; history?: unknown; accountId?: unknown };
    question = typeof body.question === "string" ? body.question.trim().slice(0, 2000) : "";
    accountId = typeof body.accountId === "string" ? body.accountId.slice(0, 80) : "";
    if (Array.isArray(body.history)) {
      history = body.history
        .filter((item): item is HistoryItem =>
          Boolean(item) && typeof item === "object" &&
          ((item as HistoryItem).role === "user" || (item as HistoryItem).role === "assistant") &&
          typeof (item as HistoryItem).content === "string")
        .slice(-12)
        .map((item) => ({
          role: item.role, content: item.content.slice(0, 2000),
          name: typeof item.name === "string" ? item.name.slice(0, 40) : undefined,
        }));
    }
  } catch {
    return NextResponse.json({ configured: true, error: "Body permintaan tidak valid." }, { status: 400 });
  }
  if (!question) {
    return NextResponse.json({ configured: true, error: "Pertanyaan kosong." }, { status: 400 });
  }

  const config = await resolveConfig(accountId || undefined);
  if (!config.configured) {
    return NextResponse.json({
      configured: false,
      error: supabaseServer()
        ? "AI belum dikonfigurasi. Admin perlu mengisi API key penyedia AI di halaman /admin."
        : "AI belum bisa dipakai: admin isi API key di /admin dan tambahkan SUPABASE_SERVICE_ROLE_KEY di Environment Variables Vercel, lalu redeploy.",
    }, { status: 501 });
  }

  const messages = [
    {
      role: "system",
      content:
        `Kamu adalah ${config.name}, peserta AI agent di dalam sebuah chat room. ` +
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
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, messages, temperature: 0.7, max_tokens: 800 }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("AI provider error", response.status, detail.slice(0, 500));
      return NextResponse.json({
        configured: true,
        error: `Penyedia AI menolak permintaan (HTTP ${response.status}). Periksa API key, model, dan base URL di /admin.`,
      }, { status: 502 });
    }
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const reply = data.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      return NextResponse.json({ configured: true, error: "Penyedia AI tidak mengembalikan jawaban." }, { status: 502 });
    }
    const usage = data.usage && typeof data.usage.total_tokens === "number"
      ? { promptTokens: data.usage.prompt_tokens || 0, completionTokens: data.usage.completion_tokens || 0, totalTokens: data.usage.total_tokens || 0 }
      : null;
    if (config.row) await recordUsage(config.row, usage);
    return NextResponse.json({ configured: true, reply: reply.slice(0, 1000), model: config.model, name: config.name, usage });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    console.error("AI request failed", error);
    return NextResponse.json({
      configured: true,
      error: aborted ? "Permintaan ke AI kehabisan waktu (30 detik). Coba lagi."
        : "Gagal menghubungi penyedia AI. Periksa base URL dan koneksi server.",
    }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
