import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { hashPassword, makeSalt } from "@/lib/admin-auth";

// Profil pengguna sederhana: username unik + nama tampilan + foto profil.
// Disimpan di localStorage browser ini dan, bila Supabase aktif, di-upsert
// ke tabel cs_profiles agar pengguna lain bisa melihat foto/username dan
// memulai chat pribadi lewat @username.
//
// Kata sandi akun (opsional): hash SHA-256(salt + kata sandi) di
// cs_profiles lewat RPC, hash tidak bisa dibaca pengguna biasa.
// Kata sandi melindungi klaim username di browser lain dan ganti
// kata sandi. BATAS JUJUR: ini bukan Supabase Auth; belum ada sesi
// login server, verifikasi email, atau batas percobaan, dan akun
// yang belum punya kata sandi bisa dipasangi kata sandi pertama
// oleh orang yang tahu usernamenya (admin bisa reset di /admin).
// Untuk produksi gunakan Supabase Auth.
//
// Negara: hanya kode negara (mis. ID, MY, CN), bukan lokasi presisi.
// Deteksi awal dari zona waktu + bahasa browser, bisa diganti manual.
// Geolokasi presisi tidak pernah diminta.

export type UserProfile = {
  username: string;
  displayName: string;
  /** Foto profil kecil sebagai data URL JPEG (maks ~60 KB), atau "". */
  avatarData: string;
  countryCode: string;
};

export const PROFILE_STORAGE_KEY = "muse-chat-room-profile-v1";
export const MAX_AVATAR_DATA_LENGTH = 90_000; // karakter data URL, kira-kira 67 KB biner

export const COUNTRIES: Array<{ code: string; name: string }> = [
  { code: "ID", name: "Indonesia" },
  { code: "MY", name: "Malaysia" },
  { code: "SG", name: "Singapura" },
  { code: "BN", name: "Brunei" },
  { code: "TH", name: "Thailand" },
  { code: "VN", name: "Vietnam" },
  { code: "PH", name: "Filipina" },
  { code: "CN", name: "China" },
  { code: "JP", name: "Jepang" },
  { code: "KR", name: "Korea Selatan" },
  { code: "IN", name: "India" },
  { code: "AU", name: "Australia" },
  { code: "GB", name: "Inggris" },
  { code: "DE", name: "Jerman" },
  { code: "FR", name: "Prancis" },
  { code: "NL", name: "Belanda" },
  { code: "US", name: "Amerika Serikat" },
  { code: "CA", name: "Kanada" },
  { code: "BR", name: "Brasil" },
  { code: "SA", name: "Arab Saudi" },
  { code: "AE", name: "Uni Emirat Arab" },
  { code: "TR", name: "Turki" },
  { code: "RU", name: "Rusia" },
  { code: "XX", name: "Lainnya / tidak tahu" },
];

export function countryName(code: string): string {
  return COUNTRIES.find((item) => item.code === code)?.name || code || "Tidak diketahui";
}

// Bendera emoji dari kode negara ISO 3166-1 alpha-2.
export function flagEmoji(code: string): string {
  if (!code || code.length !== 2 || code === "XX") return "🌐";
  const points = [...code.toUpperCase()].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65);
  if (points.some((point) => point < 0x1f1e6 || point > 0x1f1ff)) return "🌐";
  return String.fromCodePoint(...points);
}

const TIMEZONE_COUNTRY: Record<string, string> = {
  "Asia/Jakarta": "ID",
  "Asia/Makassar": "ID",
  "Asia/Jayapura": "ID",
  "Asia/Pontianak": "ID",
  "Asia/Kuala_Lumpur": "MY",
  "Asia/Kuching": "MY",
  "Asia/Singapore": "SG",
  "Asia/Brunei": "BN",
  "Asia/Bangkok": "TH",
  "Asia/Ho_Chi_Minh": "VN",
  "Asia/Manila": "PH",
  "Asia/Shanghai": "CN",
  "Asia/Tokyo": "JP",
  "Asia/Seoul": "KR",
  "Asia/Kolkata": "IN",
  "Australia/Sydney": "AU",
  "Australia/Perth": "AU",
  "Europe/London": "GB",
  "Europe/Berlin": "DE",
  "Europe/Paris": "FR",
  "Europe/Amsterdam": "NL",
  "America/New_York": "US",
  "America/Chicago": "US",
  "America/Denver": "US",
  "America/Los_Angeles": "US",
  "America/Toronto": "CA",
  "America/Sao_Paulo": "BR",
  "Asia/Riyadh": "SA",
  "Asia/Dubai": "AE",
  "Europe/Istanbul": "TR",
  "Europe/Moscow": "RU",
};

// Tebak negara dari zona waktu browser, lalu dari region bahasa browser.
// Hasilnya perkiraan dan selalu bisa diganti manual oleh pengguna.
export function detectCountryCode(): string {
  if (typeof window === "undefined") return "ID";
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone && TIMEZONE_COUNTRY[timeZone]) return TIMEZONE_COUNTRY[timeZone];
  } catch {
    // abaikan, lanjut ke bahasa
  }
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const language of languages) {
    const region = language?.split("-")[1]?.toUpperCase();
    if (region && COUNTRIES.some((item) => item.code === region)) return region;
  }
  return "ID";
}

export function cleanUsername(value: string): string {
  return value
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 24);
}

export function emptyProfile(): UserProfile {
  return { username: "", displayName: "", avatarData: "", countryCode: detectCountryCode() };
}

export function loadProfile(): UserProfile {
  if (typeof window === "undefined") return emptyProfile();
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return emptyProfile();
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    return {
      username: cleanUsername(parsed.username || ""),
      displayName: (parsed.displayName || "").trim().slice(0, 40),
      avatarData:
        typeof parsed.avatarData === "string" && parsed.avatarData.length <= MAX_AVATAR_DATA_LENGTH
          ? parsed.avatarData
          : "",
      countryCode:
        typeof parsed.countryCode === "string" && parsed.countryCode.length === 2
          ? parsed.countryCode.toUpperCase()
          : detectCountryCode(),
    };
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(profile: UserProfile): UserProfile {
  const cleaned: UserProfile = {
    username: cleanUsername(profile.username),
    displayName: profile.displayName.trim().slice(0, 40),
    avatarData:
      profile.avatarData.length <= MAX_AVATAR_DATA_LENGTH ? profile.avatarData : "",
    countryCode: (profile.countryCode || "XX").toUpperCase().slice(0, 2),
  };
  localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(cleaned));
  window.dispatchEvent(new StorageEvent("storage", { key: PROFILE_STORAGE_KEY }));
  return cleaned;
}

// Kecilkan foto profil menjadi JPEG 128x128 agar ringan disimpan.
export async function resizeAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("File foto profil harus berupa gambar.");
  if (file.size > 5 * 1024 * 1024) throw new Error("Foto profil maksimal 5 MB sebelum dikecilkan.");
  const bitmap = await createImageBitmap(file);
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Browser tidak mendukung pengolahan gambar.");
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  context.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  if (dataUrl.length > MAX_AVATAR_DATA_LENGTH) {
    throw new Error("Foto profil hasil kecilkan masih terlalu besar, coba foto lain.");
  }
  return dataUrl;
}

// --- Kata sandi akun username (hash di database lewat RPC) ---

/** Salt kata sandi akun; null = belum punya kata sandi / SQL lama. */
export async function profilePasswordSalt(username: string): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("cs_profile_salt", {
    p_username: cleanUsername(username),
  });
  if (error || !data) return null;
  return String(data);
}

export async function verifyProfilePassword(
  username: string, password: string,
): Promise<boolean> {
  const salt = await profilePasswordSalt(username);
  if (!salt || !password) return false;
  const supabase = getSupabase();
  if (!supabase) return false;
  const { data, error } = await supabase.rpc("cs_profile_verify_password", {
    p_username: cleanUsername(username),
    p_hash: await hashPassword(salt, password),
  });
  return !error && Boolean(data);
}

/** Pasang/ganti kata sandi sendiri; ganti wajib kata sandi lama. */
export async function setProfilePassword(
  username: string, newPassword: string, currentPassword = "",
): Promise<void> {
  if (newPassword.length < 6) throw new Error("Kata sandi akun minimal 6 karakter.");
  if (!isSupabaseConfigured()) {
    throw new Error("Kata sandi akun hanya bisa diatur saat database online aktif.");
  }
  const supabase = getSupabase();
  if (!supabase) throw new Error("Chat belum tersedia saat ini.");
  const salt = await profilePasswordSalt(username);
  let currentHash = "";
  if (salt) {
    if (!currentPassword) throw new Error("Isi kata sandi saat ini untuk mengganti kata sandi.");
    currentHash = await hashPassword(salt, currentPassword);
  }
  const newSalt = makeSalt();
  const { data, error } = await supabase.rpc("cs_profile_set_password", {
    p_username: cleanUsername(username),
    p_hash: await hashPassword(newSalt, newPassword),
    p_salt: newSalt,
    p_current_hash: currentHash,
  });
  if (error) {
    throw new Error(
      "Gagal mengatur kata sandi. Jalankan supabase/update-2026-12-17.sql di SQL Editor, lalu coba lagi.",
    );
  }
  if (!data) throw new Error("Kata sandi saat ini salah, atau akun tidak ditemukan.");
}
