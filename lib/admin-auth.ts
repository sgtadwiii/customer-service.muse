// Login admin sederhana untuk halaman /admin.
//
// Mode Supabase: akun admin disimpan di tabel cs_admins, kata sandi
// hanya sebagai hash SHA-256(salt + kata sandi), sesi sebagai hash
// token acak di cs_admin_sessions. Semua akses lewat fungsi server
// (RPC security definer); tabelnya sendiri tidak bisa dibaca anon.
// Akun admin PERTAMA boleh dibuat siapa saja (bootstrap), akun admin
// berikutnya hanya bisa dibuat admin yang sedang login.
//
// Mode demo lokal (Supabase belum dikonfigurasi): akun admin disimpan
// ter-hash di localStorage browser ini saja.
//
// BATAS KEAMANAN JUJUR: ini bukan Supabase Auth. Hash SHA-256 cepat
// dihitung, jadi kata sandi lemah tetap bisa ditebak bila hash bocor;
// tidak ada verifikasi email, reset kata sandi, atau pembatasan
// percobaan login. Sesi tersimpan di localStorage browser admin.
// Untuk produksi sungguhan gunakan Supabase Auth + RLS per peran.

import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export const ADMIN_SESSION_KEY = "muse-admin-session-v1";
const LOCAL_ADMIN_KEY = "muse-admin-local-account-v1";

export function makeSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  if (crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Cadangan konteks non-aman (http): hash sederhana, hanya penghalang kasar.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + text.charCodeAt(i) * (i + 7), 0x85ebca6b) >>> 0;
  }
  return `fallback-${h1.toString(16)}-${h2.toString(16)}`;
}

export function hashPassword(salt: string, password: string): Promise<string> {
  return sha256Hex(`${salt}:${password}`);
}

function cleanAdminUsername(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 32);
}

type LocalAdmin = { username: string; salt: string; hash: string };

function loadLocalAdmin(): LocalAdmin | null {
  try {
    const raw = localStorage.getItem(LOCAL_ADMIN_KEY);
    return raw ? (JSON.parse(raw) as LocalAdmin) : null;
  } catch {
    return null;
  }
}

export function storedSessionToken(): string {
  try {
    return localStorage.getItem(ADMIN_SESSION_KEY) || "";
  } catch {
    return "";
  }
}

async function sessionTokenHash(): Promise<string> {
  const token = storedSessionToken();
  return token ? sha256Hex(token) : "";
}

/** Apakah sudah ada akun admin (untuk memilih form buat akun / login). */
export async function adminExists(): Promise<boolean> {
  if (!isSupabaseConfigured()) return Boolean(loadLocalAdmin());
  const supabase = getSupabase();
  if (!supabase) return false;
  const { data, error } = await supabase.rpc("cs_admin_exists");
  if (error) {
    throw new Error(
      "Tabel admin belum ada. Jalankan ulang supabase/schema.sql di Supabase SQL Editor.",
    );
  }
  return Boolean(data);
}

/** Username admin yang sedang login, atau "" bila belum login. */
export async function currentAdmin(): Promise<string> {
  const token = storedSessionToken();
  if (!token) return "";
  if (!isSupabaseConfigured()) {
    // Sesi demo lokal: token berisi username setelah login berhasil.
    const local = loadLocalAdmin();
    return local && token === `local:${local.username}` ? local.username : "";
  }
  const supabase = getSupabase();
  if (!supabase) return "";
  const { data, error } = await supabase.rpc("cs_admin_verify", {
    p_token_hash: await sha256Hex(token),
  });
  if (error || !data) return "";
  return String(data);
}

export async function createAdminAccount(
  rawUsername: string,
  password: string,
): Promise<string> {
  const username = cleanAdminUsername(rawUsername);
  if (username.length < 3) throw new Error("Username admin minimal 3 karakter.");
  if (password.length < 6) throw new Error("Kata sandi admin minimal 6 karakter.");
  const salt = makeSalt();
  const hash = await hashPassword(salt, password);
  if (!isSupabaseConfigured()) {
    if (loadLocalAdmin() && !(await currentAdmin())) {
      throw new Error("Akun admin lokal sudah ada. Login dulu untuk membuat akun lain.");
    }
    localStorage.setItem(LOCAL_ADMIN_KEY, JSON.stringify({ username, salt, hash }));
    return username;
  }
  const supabase = getSupabase();
  if (!supabase) throw new Error("Chat belum tersedia saat ini.");
  const { data, error } = await supabase.rpc("cs_admin_register", {
    p_username: username,
    p_hash: hash,
    p_salt: salt,
    p_session_token_hash: await sessionTokenHash(),
  });
  if (error) {
    throw new Error(
      "Gagal membuat akun admin. Pastikan supabase/schema.sql terbaru sudah dijalankan.",
    );
  }
  if (!data) {
    throw new Error(
      "Tidak bisa membuat akun admin. Username mungkin sudah dipakai, atau akun admin sudah ada dan kamu harus login dulu.",
    );
  }
  return username;
}

export async function loginAdmin(rawUsername: string, password: string): Promise<string> {
  const username = cleanAdminUsername(rawUsername);
  if (!isSupabaseConfigured()) {
    const local = loadLocalAdmin();
    if (!local || local.username !== username) throw new Error("Akun admin tidak ditemukan.");
    if ((await hashPassword(local.salt, password)) !== local.hash) {
      throw new Error("Kata sandi admin salah.");
    }
    localStorage.setItem(ADMIN_SESSION_KEY, `local:${username}`);
    return username;
  }
  const supabase = getSupabase();
  if (!supabase) throw new Error("Chat belum tersedia saat ini.");
  const { data: salt, error: saltError } = await supabase.rpc("cs_admin_salt", {
    p_username: username,
  });
  if (saltError) {
    throw new Error(
      "Tabel admin belum ada. Jalankan ulang supabase/schema.sql di Supabase SQL Editor.",
    );
  }
  if (!salt) throw new Error("Akun admin tidak ditemukan.");
  const token = `${crypto.randomUUID()}.${crypto.randomUUID()}`;
  const { data: ok, error } = await supabase.rpc("cs_admin_login", {
    p_username: username,
    p_hash: await hashPassword(String(salt), password),
    p_token_hash: await sha256Hex(token),
  });
  if (error) throw new Error("Login admin gagal. Coba lagi.");
  if (!ok) throw new Error("Kata sandi admin salah.");
  localStorage.setItem(ADMIN_SESSION_KEY, token);
  return username;
}

export async function logoutAdmin(): Promise<void> {
  const token = storedSessionToken();
  localStorage.removeItem(ADMIN_SESSION_KEY);
  if (!token || !isSupabaseConfigured()) return;
  const supabase = getSupabase();
  if (!supabase) return;
  await supabase.rpc("cs_admin_logout", { p_token_hash: await sha256Hex(token) });
}

/** Simpan aturan web; di Supabase wajib sesi admin yang sah. */
export async function saveSettingsRemote(value: unknown): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const supabase = getSupabase();
  if (!supabase) return;
  const { data, error } = await supabase.rpc("cs_update_settings", {
    p_token_hash: await sessionTokenHash(),
    p_value: value,
  });
  if (error) {
    throw new Error(
      "Gagal menyimpan aturan. Pastikan supabase/schema.sql terbaru sudah dijalankan.",
    );
  }
  if (!data) throw new Error("Sesi admin tidak sah atau kedaluwarsa. Login lagi.");
}

// --- Kendali data super admin (semua lewat RPC, wajib sesi admin) ---

export type AdminOverview = {
  profiles: Array<{
    username: string;
    display_name: string;
    country_code: string;
    has_avatar: boolean;
    has_public_key: boolean;
    has_password?: boolean;
    created_at: string;
    updated_at: string;
    last_seen_at: string | null;
    message_count: number;
  }>;
  rooms: Array<{
    code: string;
    name: string;
    locked: boolean;
    created_at: string;
    message_count: number;
    last_message_at: string | null;
  }>;
  anonQueue: Array<{
    username: string;
    country_code: string;
    status: string;
    room_code: string | null;
    updated_at: string;
  }>;
  stats: {
    profile_count: number;
    room_count: number;
    message_count: number;
    anon_message_count: number;
    anon_room_count: number;
  };
};

async function adminRpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isSupabaseConfigured()) {
    throw new Error("Kendali data hanya tersedia saat database online aktif.");
  }
  const supabase = getSupabase();
  if (!supabase) throw new Error("Chat belum tersedia saat ini.");
  const { data, error } = await supabase.rpc(fn, {
    p_token_hash: await sessionTokenHash(),
    ...args,
  });
  if (error) {
    // Tampilkan error asli Supabase ke admin, jangan ditelan pesan
    // generik: kode seperti PGRST202 (fungsi belum ada di cache
    // skema PostgREST) atau 42501 (izin kurang) harus terlihat.
    const detail = [error.code, error.message, error.details, error.hint]
      .filter(Boolean)
      .join(" - ");
    throw new Error(
      `Gagal (${fn}): ${detail || "error tidak dikenal"}. ` +
        "Bila kodenya PGRST202, jalankan file supabase/update-*.sql terbaru (termasuk update-2026-12-17-kantor3d.sql untuk Kantor 3D) di SQL Editor lalu coba lagi.",
    );
  }
  if (data === false || data === null || data === -1) {
    throw new Error("Sesi admin tidak sah atau kedaluwarsa (misalnya setelah reset database). Logout lalu login lagi, lalu ulangi simpan.");
  }
  return data as T;
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  const raw = await adminRpc<Partial<AdminOverview>>("cs_admin_overview");
  // Bentuk data dari SQL lama/beda versi tidak boleh membuat halaman
  // admin crash saat render tabel.
  const stats = (raw?.stats || {}) as Partial<AdminOverview["stats"]>;
  const num = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return {
    profiles: Array.isArray(raw?.profiles) ? raw.profiles : [],
    rooms: Array.isArray(raw?.rooms) ? raw.rooms : [],
    anonQueue: Array.isArray(raw?.anonQueue) ? raw.anonQueue : [],
    stats: {
      profile_count: num(stats.profile_count),
      room_count: num(stats.room_count),
      message_count: num(stats.message_count),
      anon_message_count: num(stats.anon_message_count),
      anon_room_count: num(stats.anon_room_count),
    },
  };
}

/** Hapus profil pengguna beserta pesan yang memakai username itu. */
export function adminDeleteProfile(username: string): Promise<boolean> {
  return adminRpc<boolean>("cs_admin_delete_profile", { p_username: username });
}

/** Ganti username user (pesan, tag, lencana, room DM ikut pindah). */
export async function adminRenameUser(oldUsername: string, newUsername: string): Promise<string> {
  const result = await adminRpc<string>("cs_admin_rename_user", {
    p_old: oldUsername, p_new: newUsername,
  });
  const messages: Record<string, string> = {
    ok: `Username @${oldUsername} diganti menjadi @${newUsername}.`,
    sudah_dipakai: `Username @${newUsername} sudah dipakai pengguna lain.`,
    tidak_ditemukan: `Pengguna @${oldUsername} tidak ditemukan.`,
    username_tidak_valid: "Username baru minimal 3 karakter, hanya huruf kecil, angka, garis bawah.",
    sama: "Username baru sama dengan yang lama.",
  };
  if (result !== "ok") throw new Error(messages[result] || `Gagal mengganti username (${result}).`);
  return messages.ok;
}

/** Reset kata sandi user; password kosong = hapus kata sandi. */
export async function adminResetUserPassword(username: string, password: string): Promise<string> {
  if (password && password.length < 6) throw new Error("Kata sandi minimal 6 karakter.");
  const salt = password ? makeSalt() : "";
  const hash = password ? await hashPassword(salt, password) : "";
  await adminRpc<boolean>("cs_admin_reset_user_password", {
    p_username: username, p_hash: hash, p_salt: salt,
  });
  return password
    ? `Kata sandi @${username} direset. Sampaikan kata sandi barunya ke pengguna secara pribadi.`
    : `Kata sandi @${username} dihapus. Akunnya kembali tanpa kata sandi.`;
}

/** Hapus room beserta semua pesannya. */
export function adminDeleteRoom(code: string): Promise<boolean> {
  return adminRpc<boolean>("cs_admin_delete_room", { p_code: code });
}

/**
 * Hapus riwayat anonymous. username kosong = semua riwayat anonymous.
 * Mengembalikan jumlah pesan yang dihapus.
 */
export function adminDeleteAnonHistory(username: string): Promise<number> {
  return adminRpc<number>("cs_admin_delete_anon_history", {
    p_username: username || null,
  });
}

/** Bersihkan pesan lebih tua dari batas jam aturan admin. */
export function adminCleanupMessages(ttlHours: number): Promise<number> {
  return adminRpc<number>("cs_admin_cleanup_messages", { p_ttl_hours: ttlHours });
}

// --- API AI di Supabase + tabel pesan/foto admin ---
// API key hanya keluar dari database lewat RPC sesi admin ini;
// pengguna biasa tidak punya jalur membaca cs_ai_accounts.

export type AdminMessageRow = {
  id: string; room_code: string; sender_name: string; sender_username: string;
  body: string; kind: string; view_once: boolean; viewed_at: string | null;
  recalled: boolean; reply_to_sender: string; reply_to_body: string;
  mentions: string[]; has_image: boolean; has_audio: boolean;
  audio_duration: number; created_at: string; category: string;
};
export type AdminPhotoRow = {
  id: string; room_code: string; sender_name: string; sender_username: string;
  body: string; view_once: boolean; viewed_at: string | null;
  image_data: string | null; created_at: string; category: string;
};

export async function fetchAdminAiAccounts(): Promise<unknown[]> {
  const data = await adminRpc<unknown>("cs_admin_ai_list");
  return Array.isArray(data) ? data : [];
}
export async function saveAdminAiAccounts(state: unknown): Promise<void> {
  await adminRpc<boolean>("cs_admin_ai_save", { p_state: state });
}
export async function fetchAdminMessages(category: string, roomCode: string): Promise<AdminMessageRow[]> {
  const data = await adminRpc<unknown>("cs_admin_messages", {
    p_category: category, p_room_code: roomCode, p_limit: 200,
  });
  return Array.isArray(data) ? (data as AdminMessageRow[]) : [];
}
export async function fetchAdminPhotos(category: string): Promise<AdminPhotoRow[]> {
  const data = await adminRpc<unknown>("cs_admin_photos", {
    p_category: category, p_limit: 100,
  });
  return Array.isArray(data) ? (data as AdminPhotoRow[]) : [];
}
export function adminDeleteMessage(id: string): Promise<boolean> {
  return adminRpc<boolean>("cs_admin_delete_message", { p_id: id });
}

/** Simpan tata letak Kantor 3D; wajib sesi admin (RPC cs_admin_office_save). */
export async function saveOfficeLayoutRemote(layout: unknown): Promise<void> {
  await adminRpc<boolean>("cs_admin_office_save", { p_layout: layout });
}
