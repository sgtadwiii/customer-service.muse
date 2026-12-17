// Aturan web yang diatur admin dari halaman /admin.
// Disimpan di tabel cs_settings Supabase (kunci "global") agar berlaku
// untuk semua pengguna. Bila Supabase belum dikonfigurasi / tabel belum
// dibuat, dipakai nilai bawaan + salinan localStorage browser ini.

import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export type AppSettings = {
  /** Berapa jam pesan disimpan sebelum dibersihkan. */
  messageTtlHours: number;
  /** Fitur hapus pesan sendiri di chat anonymous. */
  anonAllowDelete: boolean;
  /** Fitur tarik pesan sendiri di chat anonymous. */
  anonAllowRecall: boolean;
  /**
   * Pasangan anonymous keluar: true = pengguna tetap di room dan bisa
   * membaca ulang chat (kotak ketik terkunci), false = popup wajib
   * memilih cari pasangan baru / kembali.
   */
  anonStayAfterPartnerLeaves: boolean;
  /** Riwayat anonymous disimpan untuk akun yang sudah membuat profil. */
  anonHistoryForAccounts: boolean;
  /** Pilihan foto sekali lihat. */
  photoViewOnceEnabled: boolean;
  /** Kirim foto di chat. */
  photoSharingEnabled: boolean;
  /** Pesan suara di chat. */
  voiceEnabled: boolean;
  /** Chat anonymous acak dibuka untuk publik. */
  anonymousEnabled: boolean;
  /** Pengumuman singkat admin di halaman awal (boleh kosong). */
  announcement: string;
  /** Username yang diberi centang biru admin terverifikasi (kompat lama). */
  verifiedUsernames: string[];
  /** Lencana kustom per username, diatur admin dari daftar terdaftar. */
  userBadges: Record<string, UserBadgeKind>;
  /** Fitur hapus pesan sendiri di room grup. */
  groupAllowDelete: boolean;
  /** Fitur tarik pesan sendiri di room grup. */
  groupAllowRecall: boolean;
};

/** Jenis lencana/logo di samping nama pengguna. */
export type UserBadgeKind =
  | "verified" | "ai" | "admin" | "moderator" | "developer" | "star" | "bot";

export const BADGE_KINDS: Array<{ kind: UserBadgeKind; label: string; symbol: string }> = [
  { kind: "verified", label: "Centang biru terverifikasi", symbol: "✓" },
  { kind: "ai", label: "AI", symbol: "AI" },
  { kind: "admin", label: "Admin", symbol: "🛡" },
  { kind: "moderator", label: "Moderator", symbol: "⚖" },
  { kind: "developer", label: "Developer", symbol: "</>" },
  { kind: "star", label: "Bintang / VIP", symbol: "★" },
  { kind: "bot", label: "Bot", symbol: "🤖" },
];

export function badgeInfo(kind: UserBadgeKind) {
  return BADGE_KINDS.find((item) => item.kind === kind) || BADGE_KINDS[0];
}

function cleanBadgeUsername(value: unknown): string {
  return String(value).toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9_]/g, "").slice(0, 24);
}

export const DEFAULT_SETTINGS: AppSettings = {
  messageTtlHours: 12,
  anonAllowDelete: true,
  anonAllowRecall: true,
  anonStayAfterPartnerLeaves: true,
  anonHistoryForAccounts: true,
  photoViewOnceEnabled: true,
  photoSharingEnabled: true,
  voiceEnabled: true,
  anonymousEnabled: true,
  announcement: "",
  verifiedUsernames: [],
  userBadges: {},
  groupAllowDelete: true,
  groupAllowRecall: true,
};

export const SETTINGS_STORAGE_KEY = "muse-chat-settings-v1";

export function normalizeSettings(raw: unknown): AppSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<AppSettings>;
  const ttl = Number(value.messageTtlHours);
  return {
    messageTtlHours:
      Number.isFinite(ttl) && ttl >= 1 && ttl <= 24 * 30
        ? Math.round(ttl)
        : DEFAULT_SETTINGS.messageTtlHours,
    anonAllowDelete: value.anonAllowDelete !== false,
    anonAllowRecall: value.anonAllowRecall !== false,
    anonStayAfterPartnerLeaves: value.anonStayAfterPartnerLeaves !== false,
    anonHistoryForAccounts: value.anonHistoryForAccounts !== false,
    photoViewOnceEnabled: value.photoViewOnceEnabled !== false,
    photoSharingEnabled: value.photoSharingEnabled !== false,
    voiceEnabled: value.voiceEnabled !== false,
    anonymousEnabled: value.anonymousEnabled !== false,
    announcement:
      typeof value.announcement === "string" ? value.announcement.slice(0, 200) : "",
    ...normalizeBadges(value),
    groupAllowDelete: value.groupAllowDelete !== false,
    groupAllowRecall: value.groupAllowRecall !== false,
  };
}

// Lencana: data lama verifiedUsernames menjadi lencana "verified",
// userBadges menimpanya. verifiedUsernames dipertahankan sebagai
// daftar username berlencana centang biru untuk kompatibilitas.
function normalizeBadges(value: Partial<AppSettings>): {
  verifiedUsernames: string[];
  userBadges: Record<string, UserBadgeKind>;
} {
  const badges: Record<string, UserBadgeKind> = {};
  if (Array.isArray(value.verifiedUsernames)) {
    for (const item of value.verifiedUsernames) {
      const username = cleanBadgeUsername(item);
      if (username.length >= 3) badges[username] = "verified";
    }
  }
  if (value.userBadges && typeof value.userBadges === "object") {
    for (const [rawUsername, rawKind] of Object.entries(value.userBadges)) {
      const username = cleanBadgeUsername(rawUsername);
      const kind = BADGE_KINDS.find((item) => item.kind === rawKind)?.kind;
      if (username.length >= 3 && kind) badges[username] = kind;
    }
  }
  const entries = Object.entries(badges).slice(0, 100);
  const userBadges = Object.fromEntries(entries) as Record<string, UserBadgeKind>;
  return {
    userBadges,
    verifiedUsernames: entries.filter(([, kind]) => kind === "verified").map(([u]) => u),
  };
}

export function loadLocalSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return raw ? normalizeSettings(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveLocalSettings(settings: AppSettings): AppSettings {
  const normalized = normalizeSettings(settings);
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new StorageEvent("storage", { key: SETTINGS_STORAGE_KEY }));
  } catch {
    // localStorage penuh/diblokir: aturan tetap dipakai dari memori.
  }
  return normalized;
}

/** Ambil aturan dari Supabase; gagal/belum ada tabel = nilai lokal/bawaan. */
export async function fetchSettings(): Promise<AppSettings> {
  if (!isSupabaseConfigured()) return loadLocalSettings();
  const supabase = getSupabase();
  if (!supabase) return loadLocalSettings();
  let data: unknown = null;
  try {
    const result = await supabase
      .from("cs_settings")
      .select("value")
      .eq("key", "global")
      .maybeSingle();
    if (result.error) return loadLocalSettings();
    data = result.data;
  } catch {
    return loadLocalSettings();
  }
  if (!data) return loadLocalSettings();
  const settings = normalizeSettings((data as { value: unknown }).value);
  saveLocalSettings(settings);
  return settings;
}

export function ttlLabel(hours: number): string {
  if (hours < 24) return `${hours} jam`;
  const days = hours / 24;
  return Number.isInteger(days) ? `${days} hari` : `${hours} jam`;
}
