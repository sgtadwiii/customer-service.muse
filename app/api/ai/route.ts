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
  id: string; label: string; name: string; username?: string; api_key: string;
  base_url: string; model: string; is_active: boolean; is_primary?: boolean;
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

type AiConfigReason =
  | "ok"
  | "missing_supabase_url"
  | "missing_service_key"
  | "wrong_service_key"
  | "supabase_error"
  | "no_accounts"
  | "no_active_account"
  | "active_api_key_empty"
  | "account_not_found"
  | "env";

function supabaseServer() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim() ||
    "";
  // Nama env utama tetap SUPABASE_SERVICE_ROLE_KEY (yang sudah diisi
  // admin di Vercel); SUPABASE_SECRET_KEY diterima sebagai alias untuk
  // kunci format baru sb_secret_... dari Supabase.
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    "";
  return {
    url: url.replace(/\/+$/, ""),
    serviceKey,
    ready: Boolean(url && serviceKey),
  };
}

// Kunci format baru Supabase (sb_secret_... / sb_publishable_...) BUKAN
// JWT. Kunci seperti itu hanya boleh dikirim di header apikey; bila
// ikut dikirim sebagai "Authorization: Bearer sb_secret_...", gateway /
// PostgREST bisa menolaknya sebagai JWT tidak valid atau menurunkan
// peran request menjadi anon. Tabel cs_ai_accounts tertutup untuk anon,
// jadi bacaan server gagal diam-diam dan AI terlihat "belum
// dikonfigurasi" padahal akunnya sudah tersimpan. Kunci legacy
// service_role adalah JWT dan memang dikirim di kedua header.
function supabaseHeaders(serviceKey: string): Record<string, string> {
  return serviceKey.startsWith("sb_")
    ? { apikey: serviceKey }
    : { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}

async function fetchAiRows(): Promise<{ rows: AiRow[]; reason: AiConfigReason; detail?: string }> {
  const server = supabaseServer();
  if (!server.url) return { rows: [], reason: "missing_supabase_url" };
  if (!server.serviceKey) return { rows: [], reason: "missing_service_key" };
  if (server.serviceKey.startsWith("sb_publishable_")) {
    return { rows: [], reason: "wrong_service_key" };
  }
  let response: Response;
  try {
    response = await fetch(
      `${server.url}/rest/v1/cs_ai_accounts?select=*&order=updated_at.asc`,
      { headers: supabaseHeaders(server.serviceKey), cache: "no-store" },
    );
  } catch {
    return { rows: [], reason: "supabase_error", detail: "jaringan" };
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("AI config read failed", response.status, detail.slice(0, 300));
    return { rows: [], reason: "supabase_error", detail: `HTTP ${response.status}` };
  }
  const rows = (await response.json().catch(() => [])) as AiRow[];
  return { rows: Array.isArray(rows) ? rows : [], reason: "ok" };
}

// Banyak AI bisa aktif bersamaan. Tag @username memilih AI itu;
// @muse/@ai (atau tanpa tag) memilih AI utama (is_primary), dengan
// cadangan akun aktif pertama ber-API-key untuk data lama.
function pickAiRow(
  rows: AiRow[], accountId?: string, tag?: string,
): { row: AiRow | null; reason: AiConfigReason } {
  if (accountId) {
    const row = rows.find((item) => item.id === accountId) || null;
    if (!row) return { row: null, reason: "account_not_found" };
    if (!row.api_key?.trim()) return { row, reason: "active_api_key_empty" };
    return { row, reason: "ok" };
  }
  if (rows.length === 0) return { row: null, reason: "no_accounts" };
  const cleanTag = (tag || "").toLowerCase().replace(/^@+/, "");
  if (cleanTag && cleanTag !== "muse" && cleanTag !== "ai") {
    const row = rows.find(
      (item) => (item.username || "").toLowerCase() === cleanTag,
    ) || null;
    if (!row || !row.is_active) return { row, reason: "account_not_found" };
    if (!row.api_key?.trim()) return { row, reason: "active_api_key_empty" };
    return { row, reason: "ok" };
  }
  const primary = rows.find((item) => item.is_primary) || null;
  if (primary?.is_active && primary.api_key?.trim()) {
    return { row: primary, reason: "ok" };
  }
  const activeWithKey = rows.filter((item) => item.is_active && item.api_key?.trim());
  if (activeWithKey.length > 0) return { row: activeWithKey[0], reason: "ok" };
  if (primary) return { row: primary, reason: "active_api_key_empty" };
  // Data lama tanpa is_active sama sekali: satu akun ber-API-key dipakai.
  const withKey = rows.filter((item) => item.api_key?.trim());
  if (withKey.length === 1) return { row: withKey[0], reason: "ok" };
  if (withKey.length === 0) return { row: rows[0], reason: "active_api_key_empty" };
  return { row: null, reason: "no_active_account" };
}

function reasonMessage(reason: AiConfigReason, detail?: string): string {
  switch (reason) {
    case "missing_supabase_url":
      return "AI belum bisa dipakai: env NEXT_PUBLIC_SUPABASE_URL belum ada di Vercel. Tambahkan lalu redeploy.";
    case "missing_service_key":
      return "AI belum bisa dipakai: env SUPABASE_SERVICE_ROLE_KEY belum ada di Vercel (isi kunci sb_secret_... dari Supabase, tanpa awalan NEXT_PUBLIC_), lalu redeploy.";
    case "wrong_service_key":
      return "AI belum bisa dipakai: SUPABASE_SERVICE_ROLE_KEY di Vercel terisi kunci publishable (sb_publishable_...), harusnya kunci secret (sb_secret_...) dari Supabase Project Settings > API Keys. Ganti lalu redeploy.";
    case "supabase_error":
      return `AI belum bisa dipakai: server gagal membaca akun AI dari Supabase (${detail || "error"}). Jalankan supabase/ai-fix.sql terbaru di SQL Editor, periksa SUPABASE_SERVICE_ROLE_KEY di Vercel, lalu redeploy.`;
    case "no_accounts":
      return "AI belum dikonfigurasi: belum ada akun AI tersimpan di Supabase. Admin perlu mengisi API key penyedia AI di halaman /admin lalu menekan Simpan akun ini ke Supabase.";
    case "no_active_account":
      return "AI belum aktif: ada beberapa akun AI tersimpan tetapi belum ada yang diaktifkan. Admin perlu membuka /admin dan mengaktifkan akun yang dipakai.";
    case "active_api_key_empty":
      return "AI belum bisa dipakai: akun AI aktif API key-nya masih kosong. Admin perlu mengisi API key di halaman /admin lalu menekan Simpan akun ini ke Supabase.";
    case "account_not_found":
      return "AI dengan username itu tidak ditemukan atau sedang nonaktif. Periksa username dan status aktifnya di /admin, atau tag @muse untuk AI utama.";
    default:
      return "AI belum dikonfigurasi. Admin perlu mengisi API key penyedia AI di halaman /admin.";
  }
}

async function recordUsage(row: AiRow, usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null) {
  const server = supabaseServer();
  if (!server.ready) return;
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
      ...supabaseHeaders(server.serviceKey),
      "Content-Type": "application/json", Prefer: "return=minimal",
    },
    body: JSON.stringify({ usage: next, updated_at: new Date().toISOString() }),
  }).catch(() => undefined);
}

// Daftar AI aktif untuk publik: id, username, nama, status utama, dan
// waktu pemakaian terakhir (untuk Kantor 3D), tanpa API key.
function publicAiAccounts(rows: AiRow[]) {
  return rows
    .filter((row) => row.is_active && row.api_key?.trim() && row.username)
    .map((row) => ({
      id: row.id,
      username: (row.username || "").toLowerCase(),
      name: row.name || "Muse AI",
      isPrimary: row.is_primary === true,
      lastUsedAt:
        typeof row.usage?.lastUsedAt === "string" ? row.usage.lastUsedAt : null,
    }));
}

async function resolveConfig(accountId?: string, tag?: string) {
  const { rows, reason: readReason, detail } = await fetchAiRows();
  const picked = readReason === "ok" ? pickAiRow(rows, accountId, tag) : { row: null, reason: readReason };
  const row = picked.row;
  if (picked.reason === "ok" && row?.api_key?.trim()) {
    return {
      row, name: row.name || "Muse AI", username: (row.username || "muse").toLowerCase(),
      accounts: publicAiAccounts(rows),
      apiKey: row.api_key.trim(),
      model: row.model || DEFAULT_MODEL,
      baseUrl: (row.base_url || DEFAULT_BASE_URL).replace(/\/+$/, ""),
      configured: true, source: "supabase" as const,
      reason: "ok" as AiConfigReason, detail: undefined as string | undefined,
    };
  }
  // Cadangan env server hanya dipakai bila jalur Supabase memang belum
  // menghasilkan akun siap pakai.
  const apiKey = process.env.AI_API_KEY?.trim() || "";
  if (apiKey && !accountId && (!tag || tag === "muse" || tag === "ai")) {
    return {
      row: null, name: process.env.AI_NAME?.trim() || "Muse AI", username: "muse",
      accounts: [{ username: "muse", name: process.env.AI_NAME?.trim() || "Muse AI" }],
      apiKey,
      model: process.env.AI_MODEL?.trim() || DEFAULT_MODEL,
      baseUrl: (process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ""),
      configured: true, source: "env" as const,
      reason: "env" as AiConfigReason, detail: undefined as string | undefined,
    };
  }
  return {
    row, name: row?.name || process.env.AI_NAME?.trim() || "Muse AI",
    username: (row?.username || "muse").toLowerCase(),
    accounts: publicAiAccounts(rows), apiKey: "",
    model: row?.model || process.env.AI_MODEL?.trim() || DEFAULT_MODEL,
    baseUrl: (row?.base_url || process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    configured: false, source: "supabase" as const,
    reason: picked.reason, detail,
  };
}

export async function GET() {
  const config = await resolveConfig();
  return NextResponse.json({
    configured: config.configured, name: config.name, username: config.username,
    accounts: config.accounts,
    model: config.configured ? config.model : null,
    source: config.configured ? config.source : null,
    reason: config.reason,
    message: config.configured
      ? `AI siap dipakai (${config.accounts.map((a) => `@${a.username}`).join(", ") || "@muse"}). Tag @muse atau @ai untuk AI utama.`
      : reasonMessage(config.reason, config.detail),
    needsServiceRole: ["missing_service_key", "wrong_service_key", "missing_supabase_url"].includes(config.reason),
  });
}

export async function POST(request: Request) {
  if (rateLimited(request)) {
    return NextResponse.json({ configured: true, error: "Terlalu banyak permintaan AI. Tunggu sebentar." }, { status: 429 });
  }
  let question = "";
  let history: HistoryItem[] = [];
  let accountId = "";
  let tag = "";
  let context = "";
  try {
    const body = (await request.json()) as { question?: unknown; history?: unknown; accountId?: unknown; tag?: unknown; context?: unknown };
    question = typeof body.question === "string" ? body.question.trim().slice(0, 2000) : "";
    accountId = typeof body.accountId === "string" ? body.accountId.slice(0, 80) : "";
    tag = typeof body.tag === "string" ? body.tag.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24) : "";
    // Konteks peran opsional, mis. divisi kantor pelayanan yang menangani.
    context = typeof body.context === "string" ? body.context.trim().slice(0, 300) : "";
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

  const config = await resolveConfig(accountId || undefined, tag || undefined);
  if (!config.configured) {
    return NextResponse.json({
      configured: false,
      reason: config.reason,
      error: reasonMessage(config.reason, config.detail),
    }, { status: 501 });
  }

  const messages = [
    {
      role: "system",
      content:
        `Kamu adalah ${config.name}, peserta AI agent di dalam sebuah chat room. ` +
        "Jawab dalam bahasa Indonesia yang ramah dan ringkas, kecuali pengguna memakai bahasa lain. " +
        "Konteks obrolan room diberikan sebagai riwayat; nama pengirim manusia disebut di awal pesannya bila ada. " +
        "Jangan mengaku sebagai manusia." +
        (context ? ` Konteks tugasmu saat ini: ${context}` : ""),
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
    return NextResponse.json({ configured: true, reply: reply.slice(0, 1000), model: config.model, name: config.name, username: config.username, usage });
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
