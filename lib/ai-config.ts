// Tipe + preset akun AI. Konfigurasi akun AI (termasuk API key)
// sekarang disimpan di Supabase (cs_ai_accounts) dan dikelola admin
// lewat /admin; server route /api/ai membacanya memakai
// SUPABASE_SERVICE_ROLE_KEY. Fungsi localStorage di file ini hanya
// untuk membaca konfigurasi lama sekali saat migrasi ke Supabase,
// lalu konfigurasi lokal itu dihapus. Statistik token dicatat server
// di Supabase dan hanya tampil di /admin.

export type AiConfig = {
  /** Nama peserta AI di room, mis. "Muse AI". */
  name: string;
  /** API key penyedia AI. Kosong = AI belum dikonfigurasi di browser ini. */
  apiKey: string;
  /** Base URL API kompatibel OpenAI, mis. https://api.groq.com/openai/v1 */
  baseUrl: string;
  /** Nama model, mis. llama-3.3-70b-versatile */
  model: string;
};

export type AiAccount = AiConfig & {
  id: string;
  /** Label akun untuk admin, mis. "Groq utama" / "Gemini cadangan". */
  label: string;
  /** Username tag AI di room, mis. "muse" dipanggil @muse. */
  username: string;
  /** Aktif bersamaan dengan AI lain; nonaktif tidak menjawab tag. */
  isActive: boolean;
};

export function cleanAiUsername(value: unknown): string {
  return String(value ?? "").toLowerCase().replace(/^@+/, "")
    .replace(/[^a-z0-9_]/g, "").slice(0, 24);
}

export type AiUsageStats = {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Jumlah panggilan yang responsnya tidak menyertakan data usage. */
  callsWithoutUsage: number;
  lastUsedAt: string | null;
  lastModel: string | null;
};

export type AiAccountsState = {
  accounts: AiAccount[];
  /** Id AI utama: menjawab @muse dan @ai. AI lain menjawab @username-nya. */
  activeId: string;
  usage: Record<string, AiUsageStats>;
};

export const AI_CONFIG_STORAGE_KEY = "muse-chat-room-ai-config";
export const AI_ACCOUNTS_STORAGE_KEY = "muse-chat-room-ai-accounts-v2";
export const DEFAULT_AI_NAME = "Muse AI";
export const DEFAULT_AI_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_AI_MODEL = "gpt-4o-mini";

export const AI_PRESETS: Array<{
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  note: string;
}> = [
  {
    id: "groq",
    label: "Groq (ada tier gratis)",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    note: "Buat API key di console.groq.com. Batas gratis bisa berubah.",
  },
  {
    id: "gemini",
    label: "Google AI Studio / Gemini (ada tier gratis)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.0-flash",
    note: "Buat API key di aistudio.google.com. Batas gratis bisa berubah.",
  },
  {
    id: "openrouter",
    label: "OpenRouter (ada model :free)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "meta-llama/llama-3.3-70b-instruct:free",
    note: "Buat API key di openrouter.ai. Model gratis dan batasnya bisa berubah.",
  },
  {
    id: "openai",
    label: "OpenAI (berbayar)",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    note: "Tidak ada tier gratis reguler.",
  },
  {
    id: "custom",
    label: "Lainnya / custom (kompatibel OpenAI)",
    baseUrl: "",
    model: "",
    note: "Isi base URL dan model sesuai dokumentasi penyedia pilihanmu.",
  },
];

export function emptyAiConfig(): AiConfig {
  return { name: DEFAULT_AI_NAME, apiKey: "", baseUrl: DEFAULT_AI_BASE_URL, model: DEFAULT_AI_MODEL };
}

export function emptyUsageStats(): AiUsageStats {
  return {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    callsWithoutUsage: 0,
    lastUsedAt: null,
    lastModel: null,
  };
}

function cleanConfig(raw: Partial<AiConfig> | null | undefined): AiConfig {
  return {
    name:
      typeof raw?.name === "string" && raw.name.trim()
        ? raw.name.trim().slice(0, 40)
        : DEFAULT_AI_NAME,
    apiKey: typeof raw?.apiKey === "string" ? raw.apiKey.trim() : "",
    baseUrl:
      typeof raw?.baseUrl === "string" && raw.baseUrl.trim()
        ? raw.baseUrl.trim().replace(/\/+$/, "")
        : DEFAULT_AI_BASE_URL,
    model: typeof raw?.model === "string" && raw.model.trim() ? raw.model.trim() : DEFAULT_AI_MODEL,
  };
}

function newAccountId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function makeAiAccount(partial?: Partial<AiAccount> | null): AiAccount {
  // Data localStorage lama bisa rusak/beda format (label bukan string,
  // id bukan string, item null): jangan sampai melempar error.
  const raw = partial && typeof partial === "object" ? partial : {};
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : newAccountId(),
    label:
      typeof raw.label === "string" && raw.label.trim()
        ? raw.label.trim().slice(0, 60)
        : "Akun AI",
    username: cleanAiUsername((raw as Partial<AiAccount>).username),
    isActive: (raw as Partial<AiAccount>).isActive === true,
    ...cleanConfig(raw),
  };
}

function cleanUsage(raw: Partial<AiUsageStats> | null | undefined): AiUsageStats {
  const num = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  return {
    calls: num(raw?.calls),
    promptTokens: num(raw?.promptTokens),
    completionTokens: num(raw?.completionTokens),
    totalTokens: num(raw?.totalTokens),
    callsWithoutUsage: num(raw?.callsWithoutUsage),
    lastUsedAt: typeof raw?.lastUsedAt === "string" ? raw.lastUsedAt : null,
    lastModel: typeof raw?.lastModel === "string" ? raw.lastModel : null,
  };
}

// Akun lama belum punya username/isActive: AI utama jadi @muse dan
// aktif, akun lain dapat username dari namanya dan ikut aktif bila
// API key-nya terisi, username dibuat unik.
export function assignAiUsernames(accounts: AiAccount[], primaryId: string) {
  const seen = new Set<string>();
  accounts.forEach((account, index) => {
    if (!account.username || account.username.length < 3) {
      account.username = account.id === primaryId
        ? "muse"
        : cleanAiUsername(account.name) || `ai${index + 1}`;
      if (account.username.length < 3) account.username = `ai${index + 1}`;
    }
    while (seen.has(account.username)) {
      account.username = `${account.username.slice(0, 22)}${index + 1}`;
    }
    seen.add(account.username);
    if (!account.isActive && account.id === primaryId) account.isActive = true;
  });
  return accounts;
}

// Muat semua akun AI admin. Bila format lama (satu konfigurasi) ditemukan,
// migrasikan menjadi akun pertama agar API key lama tidak hilang.
export function loadAiAccounts(): AiAccountsState {
  if (typeof window === "undefined") {
    const account = makeAiAccount({ label: "Akun AI 1", username: "muse", isActive: true });
    return { accounts: [account], activeId: account.id, usage: {} };
  }
  try {
    const raw = localStorage.getItem(AI_ACCOUNTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiAccountsState>;
      const accounts = Array.isArray(parsed.accounts)
        ? parsed.accounts.map((item) => makeAiAccount(item as Partial<AiAccount>))
        : [];
      if (accounts.length > 0) {
        const activeId = accounts.some((item) => item.id === parsed.activeId)
          ? (parsed.activeId as string)
          : accounts[0].id;
        assignAiUsernames(accounts, activeId);
        const usage: Record<string, AiUsageStats> = {};
        if (parsed.usage && typeof parsed.usage === "object") {
          for (const [id, stats] of Object.entries(parsed.usage)) {
            usage[id] = cleanUsage(stats as Partial<AiUsageStats>);
          }
        }
        return { accounts, activeId, usage };
      }
    }
  } catch {
    // jatuh ke migrasi format lama di bawah
  }
  const legacy = loadLegacyAiConfig();
  const account = makeAiAccount({ label: "Akun AI 1", username: "muse", isActive: true, ...legacy });
  return { accounts: [account], activeId: account.id, usage: {} };
}

function loadLegacyAiConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return emptyAiConfig();
    return cleanConfig(JSON.parse(raw) as Partial<AiConfig>);
  } catch {
    return emptyAiConfig();
  }
}

export function saveAiAccounts(state: AiAccountsState): AiAccountsState {
  const accounts = state.accounts.map((item) => makeAiAccount(item));
  const activeId = accounts.some((item) => item.id === state.activeId)
    ? state.activeId
    : accounts[0]?.id || "";
  const cleaned: AiAccountsState = { accounts, activeId, usage: state.usage || {} };
  try {
    localStorage.setItem(AI_ACCOUNTS_STORAGE_KEY, JSON.stringify(cleaned));
    // Jaga format lama tetap sinkron dengan akun aktif untuk kompatibilitas.
    const active = accounts.find((item) => item.id === activeId);
    if (active) {
      const { name, apiKey, baseUrl, model } = active;
      localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify({ name, apiKey, baseUrl, model }));
    }
    window.dispatchEvent(new StorageEvent("storage", { key: AI_ACCOUNTS_STORAGE_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: AI_CONFIG_STORAGE_KEY }));
  } catch {
    // localStorage penuh/diblokir browser: state di memori tetap dipakai.
  }
  return cleaned;
}

export function clearAiAccounts() {
  try {
    localStorage.removeItem(AI_ACCOUNTS_STORAGE_KEY);
    localStorage.removeItem(AI_CONFIG_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: AI_ACCOUNTS_STORAGE_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: AI_CONFIG_STORAGE_KEY }));
  } catch {
    // abaikan, tidak boleh membuat halaman crash
  }
}

export function activeAiAccount(state: AiAccountsState): AiAccount {
  return state.accounts.find((item) => item.id === state.activeId) || state.accounts[0] || makeAiAccount();
}

// --- Kompatibilitas format lama (satu konfigurasi = akun aktif) ---

export function loadAiConfig(): AiConfig {
  const active = activeAiAccount(loadAiAccounts());
  const { name, apiKey, baseUrl, model } = active;
  return { name, apiKey, baseUrl, model };
}

export function saveAiConfig(config: AiConfig): AiConfig {
  const state = loadAiAccounts();
  const active = activeAiAccount(state);
  const accounts = state.accounts.map((item) =>
    item.id === active.id ? { ...item, ...cleanConfig(config) } : item,
  );
  saveAiAccounts({ ...state, accounts });
  return cleanConfig(config);
}

export function clearAiConfig() {
  clearAiAccounts();
}

// Catat pemakaian token satu panggilan ke statistik lokal akun tersebut.
// Hanya dipanggil dari browser admin; statistik hanya tampil di /admin.
export function recordAiUsage(
  accountId: string,
  model: string,
  usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null,
) {
  if (typeof window === "undefined" || !accountId) return;
  const state = loadAiAccounts();
  const prev = cleanUsage(state.usage[accountId]);
  const next: AiUsageStats = {
    calls: prev.calls + 1,
    promptTokens: prev.promptTokens + (usage?.promptTokens || 0),
    completionTokens: prev.completionTokens + (usage?.completionTokens || 0),
    totalTokens: prev.totalTokens + (usage?.totalTokens || 0),
    callsWithoutUsage: prev.callsWithoutUsage + (usage ? 0 : 1),
    lastUsedAt: new Date().toISOString(),
    lastModel: model,
  };
  saveAiAccounts({ ...state, usage: { ...state.usage, [accountId]: next } });
}

export function resetAiUsage(accountId?: string) {
  const state = loadAiAccounts();
  if (accountId) {
    const usage = { ...state.usage };
    delete usage[accountId];
    saveAiAccounts({ ...state, usage });
  } else {
    saveAiAccounts({ ...state, usage: {} });
  }
}

export type AiHistoryItem = { role: "user" | "assistant"; content: string; name?: string };

export type AiCallResult = {
  reply: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
};

// Panggil API AI langsung dari browser memakai akun AI aktif dari admin.
// Format: POST {baseUrl}/chat/completions (kompatibel OpenAI).
// Mengembalikan balasan + pemakaian token bila penyedia menyertakan
// field usage; statistik token dicatat lokal untuk halaman /admin.
// Melempar Error dengan pesan jujur bila gagal, termasuk kemungkinan
// penolakan CORS oleh penyedia.
export async function callAiFromBrowser(
  config: AiConfig & { id?: string },
  question: string,
  history: AiHistoryItem[],
): Promise<AiCallResult> {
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
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({ model: config.model, messages, temperature: 0.7, max_tokens: 800 }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Permintaan ke AI kehabisan waktu (30 detik). Coba lagi.");
    }
    throw new Error(
      "Gagal menghubungi penyedia AI dari browser. Penyebab umum: base URL salah, jaringan bermasalah, " +
        "atau penyedia memblokir panggilan langsung dari browser (CORS). Bila CORS, pakai jalur env server " +
        "AI_API_KEY di Vercel sebagai cadangan.",
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    let providerMessage = "";
    try {
      const parsed = JSON.parse(detail) as { error?: { message?: string } };
      providerMessage = parsed.error?.message || "";
    } catch {
      providerMessage = "";
    }
    throw new Error(
      `Penyedia AI menolak permintaan (HTTP ${response.status})${providerMessage ? `: ${providerMessage}` : ""}. ` +
        "Periksa API key, model, dan base URL di halaman /admin.",
    );
  }

  const data = (await response.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  } | null;
  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error("Penyedia AI tidak mengembalikan jawaban.");
  const usage =
    data?.usage && typeof data.usage.total_tokens === "number"
      ? {
          promptTokens: data.usage.prompt_tokens || 0,
          completionTokens: data.usage.completion_tokens || 0,
          totalTokens: data.usage.total_tokens || 0,
        }
      : null;
  if (config.id) recordAiUsage(config.id, config.model, usage);
  return { reply: reply.slice(0, 1000), usage };
}
