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
  /** Username yang diberi centang biru admin terverifikasi. */
  verifiedUsernames: string[];
  /** Fitur hapus pesan sendiri di room grup. */
  groupAllowDelete: boolean;
  /** Fitur tarik pesan sendiri di room grup. */
  groupAllowRecall: boolean;
};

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
    verifiedUsernames: Array.isArray(value.verifiedUsernames)
      ? Array.from(
          new Set(
            value.verifiedUsernames
              .map((item) =>
                String(item).toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9_]/g, "").slice(0, 24),
              )
              .filter((item) => item.length >= 3),
          ),
        ).slice(0, 50)
      : [],
    groupAllowDelete: value.groupAllowDelete !== false,
    groupAllowRecall: value.groupAllowRecall !== false,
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
