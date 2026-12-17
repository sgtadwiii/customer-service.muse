"use client";

import {
  FormEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { DEFAULT_AI_NAME } from "@/lib/ai-config";
import {
  DEFAULT_SETTINGS,
  badgeInfo,
  type UserBadgeKind,
  SETTINGS_STORAGE_KEY,
  fetchSettings,
  loadLocalSettings,
  normalizeSettings,
  ttlLabel,
  type AppSettings,
} from "@/lib/app-settings";
import {
  COUNTRIES,
  cleanUsername,
  countryName,
  flagEmoji,
  loadProfile,
  profilePasswordSalt,
  resizeAvatarFile,
  setProfilePassword,
  verifyProfilePassword,
  saveProfile,
  type UserProfile,
} from "@/lib/profile";
import {
  fetchOfficeAgents,
  fetchOfficeLayout,
  lobbyAgent,
  placeAgents,
  routeServiceRequest,
  serviceGreeting,
  subscribeOfficeLayout,
  type OfficeAiAgent,
  type OfficeLayout,
} from "@/lib/office";
import {
  decryptFromPeer,
  encryptForPeer,
  ensureE2EKeyPair,
  isEncryptedValue,
} from "@/lib/e2e";

// Muse Chat Room: chat room real-time ala WhatsApp untuk publik mobile.
// Layar awal berupa daftar menu/percakapan, lalu masuk ke layar chat penuh
// dengan tombol kembali. Mode gelap adalah bawaan.
//
// Mode Supabase (env NEXT_PUBLIC_SUPABASE_* terisi): chat antar perangkat
// lewat cs_rooms + cs_room_messages, profil di cs_profiles, anonymous
// lewat cs_anon_queue, presence untuk status online/mengetik.
// Mode demo lokal (env kosong): dua panel akun di browser yang sama.
//
// Room bisa dikunci kata sandi: yang disimpan hanya hash SHA-256 + salt,
// diverifikasi lewat fungsi server cs_verify_room_password. Ini penghalang
// masuk lewat aplikasi, bukan enkripsi end-to-end.
// Foto dibagikan sebagai JPEG terkompres di baris pesan (maks ~950 ribu
// karakter data URL), sama seperti pesan suara. Foto bisa sekali lihat:
// setelah penerima membukanya, data foto dihapus dari baris pesan.
// Lama pesan disimpan diatur admin (bawaan 12 jam) lewat /admin;
// pembersihan dilakukan klien saat room dibuka, tombol Backup mengunduh
// riwayat. Pembersihan server butuh pg_cron (lihat schema.sql).
//
// AI tetap bisa dipanggil diam-diam dengan "@ai ..." tanpa ditampilkan di
// UI publik. Pengaturan AI ada di /admin (dibuka langsung lewat URL).
//
// Enkripsi: chat pribadi @username terenkripsi end-to-end (ECDH +
// AES-GCM di browser, lihat lib/e2e.ts) sehingga server dan admin
// tidak bisa membaca isinya. Room grup (termasuk Diskusi Bersama
// Admin) dan chat anonymous TIDAK terenkripsi end-to-end agar admin
// bisa memoderasi; keterangan ini ditampilkan jelas ke pengguna.
// Tidak ada label E2E palsu dan tidak ada pintu belakang diam-diam.
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const DEFAULT_MESSAGE_TTL_MS = DEFAULT_SETTINGS.messageTtlHours * 60 * 60 * 1000;
const MAX_VOICE_SECONDS = 60;
const MAX_VOICE_DATA_LENGTH = 950_000;
const MAX_IMAGE_DATA_LENGTH = 950_000;
// Room bawaan untuk pengguna yang baru pertama kali masuk dan belum
// tahu kode room: langsung diajak diskusi bersama admin.
export const DEFAULT_ROOM_CODE = "DISKUSI-ADMIN";
export const DEFAULT_ROOM_TITLE = "Diskusi Bersama Admin";
// Layanan pelanggan AI (customer service tanpa tag): tiap browser
// punya room layanan sendiri LAYANAN-XXXXXX agar percakapan pelanggan
// tidak tercampur; AI lobi menyambut, lalu pertanyaan diteruskan ke
// AI agent divisi terkait menurut aturan admin di Kantor 3D.
export const SERVICE_ROOM_PREFIX = "LAYANAN-";
export const SERVICE_ROOM_TITLE = "Layanan Pelanggan AI";
type CsDivisionState = {
  divisionId: string; divisionName: string; divisionIcon: string;
  agentUsername: string; agentName: string;
};
const EMOJIS = ["😀", "😂", "🥰", "😎", "🤔", "👍", "👏", "🙏", "🔥", "❤️", "🎉", "😢", "😮", "👋", "💯", "✨"];
const REACTION_EMOJIS = ["❤️", "👍", "😂", "😮", "😢", "🔥"];

type ReadMark = { name: string; at: string; session?: string };

type RoomMessage = {
  id: string;
  room_code: string;
  sender_name: string;
  sender_username?: string;
  // Identitas tab/browser pengirim. Inilah penentu bubble kanan/kiri,
  // karena di anonymous kedua pihak sama-sama bernama "Orang Asing".
  sender_session?: string;
  body: string;
  kind?: "text" | "voice" | "photo";
  audio_data?: string | null;
  image_data?: string | null;
  audio_duration?: number;
  view_once?: boolean;
  viewed_at?: string | null;
  recalled?: boolean;
  reactions?: Record<string, string[]>;
  read_by?: ReadMark[];
  reply_to_id?: string | null;
  reply_to_sender?: string;
  reply_to_body?: string;
  mentions?: string[];
  created_at: string;
};

type RoomKind = "room" | "anon" | "dm";

type PresenceEntry = {
  name: string;
  username: string;
  country: string;
  anonymous: boolean;
  // Sesi tab ini, untuk membedakan "kita" dari pengguna lain yang online.
  session?: string;
};

type DemoAccount = { id: "akun-1" | "akun-2"; name: string; color: string };

const DEMO_ACCOUNTS: DemoAccount[] = [
  { id: "akun-1", name: "Akun 1", color: "#2563eb" },
  { id: "akun-2", name: "Akun 2", color: "#db2777" },
];

const COLORS = ["#2563eb", "#db2777", "#059669", "#d97706", "#7c3aed", "#0891b2"];

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function cleanRoomCode(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);
}

function colorFor(name: string, aiName: string = DEFAULT_AI_NAME) {
  if (name === aiName || name === DEFAULT_AI_NAME) return "#7c3aed";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

function initials(name: string, aiName: string = DEFAULT_AI_NAME) {
  if (name === aiName || name === DEFAULT_AI_NAME) return "AI";
  return (
    name
      .split(" ")
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function dateTimeLabel(iso: string) {
  return new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  if (date.toDateString() === today.toDateString()) return "Hari ini";
  if (date.toDateString() === yesterday.toDateString()) return "Kemarin";
  return date.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" });
}

function isExpired(message: RoomMessage, ttlMs: number = DEFAULT_MESSAGE_TTL_MS) {
  return Date.now() - new Date(message.created_at).getTime() > ttlMs;
}

type AnonHistoryEntry = {
  code: string;
  partnerCountry: string;
  at: number;
  preview: string;
  // Kapan percakapan anonymous ini berakhir, untuk pemisah riwayat
  // "Pengguna telah meninggalkan Anda • tanggal jam".
  leftAt?: number;
  // Sesi kita saat percakapan itu, agar bubble kanan/kiri riwayat tetap
  // benar walau browser dibuka ulang dengan sesi baru.
  session?: string;
};

type AnonHistorySegment = {
  entry: AnonHistoryEntry;
  messages: RoomMessage[];
};

function anonHistoryKey(username: string) {
  return `muse-anon-history-${username}`;
}

function loadAnonHistory(username: string): AnonHistoryEntry[] {
  if (!username) return [];
  try {
    const raw = localStorage.getItem(anonHistoryKey(username));
    const parsed = raw ? (JSON.parse(raw) as AnonHistoryEntry[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

function demoStorageKey(roomCode: string) {
  return `cs-muse-room-demo-${roomCode}`;
}

function loadDemoMessages(roomCode: string, ttlMs: number = DEFAULT_MESSAGE_TTL_MS): RoomMessage[] {
  try {
    const raw = localStorage.getItem(demoStorageKey(roomCode));
    const parsed = raw ? (JSON.parse(raw) as RoomMessage[]) : [];
    const fresh = parsed.filter((message) => !isExpired(message, ttlMs));
    if (fresh.length !== parsed.length) {
      localStorage.setItem(demoStorageKey(roomCode), JSON.stringify(fresh));
    }
    return fresh;
  } catch {
    return [];
  }
}

function storeDemoMessages(roomCode: string, messages: RoomMessage[]) {
  localStorage.setItem(demoStorageKey(roomCode), JSON.stringify(messages));
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(`cs-muse-room-${roomCode}`);
    channel.postMessage({ type: "sync" });
    channel.close();
  }
}

// Tag AI: @muse/@ai = AI utama, @username = AI aktif dengan
// username itu (daftar dari server /api/ai, tanpa API key).
function aiQuestionFrom(
  body: string, aiUsernames: string[],
): { tag: string; question: string } | null {
  const tags = Array.from(new Set(["muse", "ai", ...aiUsernames]));
  const match = body.match(new RegExp(`@(${tags.join("|")})\\b`, "i"));
  if (!match || match.index === undefined) return null;
  const question = (body.slice(0, match.index) + body.slice(match.index + match[0].length))
    .replace(/\s+/g, " ")
    .trim();
  return {
    tag: match[1].toLowerCase(),
    question: question || "Halo, perkenalkan dirimu singkat dan tanyakan apa yang bisa kamu bantu.",
  };
}

// Fondasi bot musik: .play/@play dikenali sekarang, antrean dicatat dan
// bot membalas statusnya. Pemutaran YouTube sungguhan menyusul dan harus
// memakai pemutar resmi YouTube (iframe), bukan mengambil audio saja.
function playCommandFrom(body: string): string | null {
  const match = body.trim().match(/^(?:\.play|@play)\b\s*(.*)$/i);
  return match ? match[1].trim() : null;
}
function mentionsFrom(body: string): string[] {
  return Array.from(new Set(
    Array.from(body.matchAll(/@([a-z0-9_]{3,24})/gi)).map((m) => m[1].toLowerCase()),
  )).slice(0, 20);
}

// --- Kunci room: hash SHA-256(salt + kata sandi), tidak pernah mentah ---
function makeSalt() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashRoomPassword(salt: string, password: string): Promise<string> {
  const text = `${salt}:${password}`;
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

type RoomLock = { hash: string; salt: string };

function demoLockKey(code: string) {
  return `muse-room-lock-${code}`;
}

function loadDemoLock(code: string): RoomLock | null {
  try {
    const raw = localStorage.getItem(demoLockKey(code));
    return raw ? (JSON.parse(raw) as RoomLock) : null;
  } catch {
    return null;
  }
}

// Kompres foto jadi JPEG maks 1280px agar muat disimpan di baris pesan.
async function compressPhotoFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("File yang dipilih bukan gambar.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Foto maksimal 12 MB sebelum dikompres.");
  const bitmap = await createImageBitmap(file);
  let maxSide = 1280;
  let quality = 0.82;
  let dataUrl = "";
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Browser tidak mendukung pengolahan gambar.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (dataUrl.length <= MAX_IMAGE_DATA_LENGTH) break;
    maxSide = Math.round(maxSide * 0.75);
    quality = Math.max(0.45, quality - 0.12);
  }
  bitmap.close();
  if (dataUrl.length > MAX_IMAGE_DATA_LENGTH) {
    throw new Error("Foto masih terlalu besar setelah dikompres, coba foto lain.");
  }
  return dataUrl;
}

type RecentRoom = { code: string; locked: boolean; at: number };

function loadRecentRooms(): RecentRoom[] {
  try {
    const raw = localStorage.getItem("muse-recent-rooms");
    const parsed = raw ? (JSON.parse(raw) as RecentRoom[]) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function dmRoomCode(a: string, b: string) {
  const [first, second] = [a, b].sort();
  return `DM-${first}-${second}`.toUpperCase().slice(0, 64);
}

function UserBadge({ kind }: { kind: UserBadgeKind }) {
  const info = badgeInfo(kind);
  return (
    <span
      className={`user-badge badge-${kind}`}
      title={info.label}
      aria-label={info.label}
    >
      {info.symbol}
    </span>
  );
}

export default function RoomChat() {
  const supabaseReady = isSupabaseConfigured();
  const [profile, setProfile] = useState<UserProfile>(() => ({
    username: "",
    displayName: "",
    avatarData: "",
    countryCode: "ID",
  }));
  const [profileDraft, setProfileDraft] = useState<UserProfile>(profile);
  const [accountName, setAccountName] = useState("Akun 1");
  const [roomCode, setRoomCode] = useState("");
  const [joinedRoom, setJoinedRoom] = useState("");
  const [joinedName, setJoinedName] = useState("");
  const [roomKind, setRoomKind] = useState<RoomKind>("room");
  const [roomTitle, setRoomTitle] = useState("");
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [demoDrafts, setDemoDrafts] = useState<Record<string, string>>({ "akun-1": "", "akun-2": "" });
  const [demoNames, setDemoNames] = useState<Record<string, string>>({ "akun-1": "Akun 1", "akun-2": "Akun 2" });
  const [online, setOnline] = useState<PresenceEntry[]>([]);
  const [typingNames, setTypingNames] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [serverAiReady, setServerAiReady] = useState(false);
  const [serverAiName, setServerAiName] = useState(DEFAULT_AI_NAME);
  // AI aktif bersamaan dari server: hanya username + nama, tanpa key.
  const [aiAccounts, setAiAccounts] = useState<Array<{ username: string; name: string }>>([]);
  // Customer service tanpa tag: tata letak kantor (divisi + aturan
  // pengarahan + AI lobi) dan divisi yang sedang menangani pelanggan.
  const [officeLayout, setOfficeLayout] = useState<OfficeLayout | null>(null);
  const [officeAgents, setOfficeAgents] = useState<OfficeAiAgent[]>([]);
  const [csDivision, setCsDivision] = useState<CsDivisionState | null>(null);
  const csDivisionRef = useRef<CsDivisionState | null>(null);
  csDivisionRef.current = csDivision;
  const csGreetingRef = useRef("");
  const [aiTypingName, setAiTypingName] = useState("");
  const [profileNewPassword, setProfileNewPassword] = useState("");
  const [profileCurrentPassword, setProfileCurrentPassword] = useState("");
  const [profileHasPassword, setProfileHasPassword] = useState<boolean | null>(null);
  const [senderInfo, setSenderInfo] = useState<{
    username: string; displayName: string; country: string; lastSeen: string | null;
  } | null>(null);
  const [replyTo, setReplyTo] = useState<RoomMessage | null>(null);
  const [highlightId, setHighlightId] = useState("");
  const [notifPermission, setNotifPermission] = useState<string>("default");
  const [musicQueue, setMusicQueue] = useState<string[]>([]);
  const [aiTyping, setAiTyping] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  // Menu aksi pesan: hanya muncul saat bubble ditahan lama / klik kanan,
  // tidak lagi berupa ikon yang selalu tampil di samping bubble.
  const [actionMenu, setActionMenu] = useState<{
    message: RoomMessage;
    mine: boolean;
    viewerName: string;
    viewerSession: string;
  } | null>(null);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [anonState, setAnonState] = useState<"idle" | "searching" | "matched">("idle");
  const [anonPartnerCountry, setAnonPartnerCountry] = useState("");
  // Pesan sistem di tengah chat anonymous (pasangan ditemukan + lintas
  // negara). Hilang sendiri setelah percakapan lebih dari 4 pesan.
  const [anonNotice, setAnonNotice] = useState<{ country: string; cross: boolean } | null>(null);
  const [anonWaiting, setAnonWaiting] = useState(false);
  const [anonHistory, setAnonHistory] = useState<AnonHistoryEntry[]>([]);
  // Percakapan anonymous sebelumnya, dimuat di dalam room anonymous yang
  // sama (bukan menu terpisah di halaman awal).
  const [anonHistorySegments, setAnonHistorySegments] = useState<AnonHistorySegment[]>([]);
  const [anonPartnerLeftAt, setAnonPartnerLeftAt] = useState<number | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [pendingPhoto, setPendingPhoto] = useState<{
    file: File;
    senderName: string;
    caption: string;
    senderSession: string;
    clearCaption: () => void;
  } | null>(null);
  const [friendTag, setFriendTag] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  // Default membuka aplikasi: langsung daftar menu utama, tanpa panel
  // room/chat pribadi/profil yang terbuka. Pengguna memilih sendiri.
  const [homePanel, setHomePanel] = useState<"" | "room" | "dm" | "profile">("");
  const [recentRooms, setRecentRooms] = useState<RecentRoom[]>([]);
  const [roomPassword, setRoomPassword] = useState("");
  const [roomLocked, setRoomLocked] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [lockPanelOpen, setLockPanelOpen] = useState(false);
  const [lockCurrent, setLockCurrent] = useState("");
  const [lockNew, setLockNew] = useState("");
  const [lightbox, setLightbox] = useState("");
  const [presenceReady, setPresenceReady] = useState(false);
  const [peerLeftPopup, setPeerLeftPopup] = useState(false);
  const [anonOnlineCount, setAnonOnlineCount] = useState<number | null>(null);
  // Chat pribadi terenkripsi end-to-end: username lawan + kunci
  // publiknya. Kosong = lawan belum punya kunci, pesan tidak dikirim.
  const [dmTarget, setDmTarget] = useState("");
  const [dmPeerPublicKey, setDmPeerPublicKey] = useState("");
  const [decrypted, setDecrypted] = useState<
    Record<string, { body: string; image_data: string | null; audio_data: string | null }>
  >({});

  const aiName = serverAiName || DEFAULT_AI_NAME;
  const scrollRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const messagesRef = useRef<RoomMessage[]>([]);
  messagesRef.current = messages;
  const channelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabase>>["channel"]> | null>(null);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const readMarkedRef = useRef<Set<string>>(new Set());
  const anonSessionRef = useRef<string>("");
  const anonPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastPartnerRef = useRef<string>("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartedRef = useRef(0);
  const browserIdRef = useRef<string>("");
  const hadPeerRef = useRef(false);
  const joinedAtRef = useRef(0);
  const peerOnlineRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  settingsRef.current = settings;
  const ttlMs = settings.messageTtlHours * 60 * 60 * 1000;

  const roomLink = useMemo(() => {
    if (!joinedRoom || typeof window === "undefined" || roomKind !== "room") return "";
    return `${window.location.origin}${BASE_PATH}/?room=${encodeURIComponent(joinedRoom)}`;
  }, [joinedRoom, roomKind]);

  const myDisplayName = profile.displayName || accountName;
  const anonymous = roomKind === "anon";
  const aiUsernames = aiAccounts.map((account) => account.username);
  // Lencana dari aturan admin; AI aktif otomatis berlencana AI.
  const badgeFor = (username?: string): UserBadgeKind | null => {
    if (!username) return null;
    const clean = username.toLowerCase();
    return settings.userBadges[clean] || (aiUsernames.includes(clean) ? "ai" : null);
  };
  const isAiSender = (message: RoomMessage) =>
    Boolean(message.sender_session?.startsWith("ai")) ||
    Boolean(message.sender_username && aiUsernames.includes(message.sender_username)) ||
    message.sender_name === aiName || message.sender_name === DEFAULT_AI_NAME;
  // Pengguna lain yang sedang online di chat ini (bukan kita sendiri).
  const othersOnline = online.filter(
    (entry) => entry.session && entry.session !== anonSessionRef.current,
  ).length;
  // Di mode demo dua panel selalu ada lawan. Di mode online, chat hanya
  // bisa dikirim bila ada pengguna lain yang online di room yang sama.
  const peerOnline = !supabaseReady || othersOnline > 0;
  // Room grup boleh mengirim pesan walaupun tidak ada pengguna lain yang
  // aktif. Anonymous dan chat pribadi tetap menunggu lawan online.
  peerOnlineRef.current = roomKind === "room" || peerOnline;
  const canSend =
    Boolean(joinedRoom) &&
    (roomKind === "room" ||
      (peerOnline &&
        !peerLeftPopup &&
        // Chat pribadi terenkripsi: tanpa kunci publik lawan, pesan
        // tidak dikirim sama sekali (tidak jatuh ke teks biasa).
        (roomKind !== "dm" || !supabaseReady || Boolean(dmPeerPublicKey))));

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = cleanRoomCode(params.get("room") || "");
    if (fromUrl) setRoomCode(fromUrl);
    // Dari Kantor 3D: ?tag=username menyiapkan tag AI di kotak ketik,
    // pengguna tinggal masuk room lalu menekan kirim.
    const tagFromUrl = (params.get("tag") || "")
      .toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
    if (tagFromUrl.length >= 3) {
      setDraft(`@${tagFromUrl} `);
      setStatus(`Tag @${tagFromUrl} siap. Masuk Diskusi Bersama Admin, lalu kirim pesannya.`);
    }
    const savedName = localStorage.getItem("cs-muse-room-name");
    if (savedName) setAccountName(savedName);
    const loaded = loadProfile();
    setProfile(loaded);
    setProfileDraft(loaded);
    if (loaded.displayName) setAccountName(loaded.displayName);
    anonSessionRef.current =
      sessionStorage.getItem("muse-anon-session") || crypto.randomUUID();
    sessionStorage.setItem("muse-anon-session", anonSessionRef.current);
    browserIdRef.current =
      localStorage.getItem("muse-browser-id") || crypto.randomUUID();
    localStorage.setItem("muse-browser-id", browserIdRef.current);
    const savedTheme = localStorage.getItem("muse-chat-theme");
    const initialTheme = savedTheme === "light" ? "light" : "dark";
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;
    setRecentRooms(loadRecentRooms());
    const localSettings = loadLocalSettings();
    setSettings(localSettings);
    settingsRef.current = localSettings;
    setAnonHistory(loadAnonHistory(loaded.username));
    void fetchSettings().then((fetched) => {
      setSettings(fetched);
      settingsRef.current = fetched;
    });
  }, []);

  // Aturan admin berubah: dengarkan realtime Supabase + tab lain.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === SETTINGS_STORAGE_KEY) setSettings(loadLocalSettings());
    };
    window.addEventListener("storage", onStorage);
    let channel: ReturnType<NonNullable<ReturnType<typeof getSupabase>>["channel"]> | null = null;
    if (supabaseReady) {
      const supabase = getSupabase();
      if (supabase) {
        channel = supabase
          .channel("muse-settings")
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "cs_settings", filter: "key=eq.global" },
            (payload) => {
              const value = (payload.new as { value?: unknown })?.value;
              if (value) setSettings(normalizeSettings(value));
            },
          )
          .subscribe();
      }
    }
    return () => {
      window.removeEventListener("storage", onStorage);
      if (channel) getSupabase()?.removeChannel(channel);
    };
  }, [supabaseReady]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${BASE_PATH}/api/ai`)
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        return (await response.json()) as {
          configured?: boolean; name?: string;
          accounts?: Array<{ username: string; name: string }>;
        };
      })
      .then((data) => {
        if (!cancelled) {
          setServerAiReady(Boolean(data.configured));
          if (data.name) setServerAiName(data.name);
          if (Array.isArray(data.accounts)) setAiAccounts(data.accounts);
        }
      })
      .catch(() => {
        if (!cancelled) setServerAiReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);


  // Divisi, aturan pengarahan, dan AI lobi customer service berasal
  // dari pengaturan Kantor 3D admin; berubah realtime.
  useEffect(() => {
    let cancelled = false;
    void fetchOfficeLayout().then((result) => {
      if (!cancelled) setOfficeLayout(result.layout);
    });
    void fetchOfficeAgents().then((list) => {
      if (!cancelled) setOfficeAgents(list);
    });
    const unsubscribe = subscribeOfficeLayout((next) => setOfficeLayout(next));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const prevJoinedRef = useRef("");
  useEffect(() => {
    if (joinedRoom && prevJoinedRef.current !== joinedRoom && roomKind === "room") {
      setStatus(`Berhasil masuk ${roomTitle || `room ${joinedRoom}`}.`);
    }
    prevJoinedRef.current = joinedRoom;
  }, [joinedRoom, roomKind, roomTitle]);

  // Popup pemberitahuan melayang di tengah: hilang sendiri / ditutup.
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 4200);
    return () => clearTimeout(timer);
  }, [status]);

  // Webapp/PWA + notifikasi: service worker, izin notifikasi browser.
  useEffect(() => {
    if ("Notification" in window) setNotifPermission(Notification.permission);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${BASE_PATH}/sw.js`).catch(() => undefined);
    }
  }, []);

  // Hitungan online untuk menu anonymous: browser yang sedang membuka
  // halaman awal / mencari pasangan, dihitung unik per browser
  // (localStorage), bukan per tab. Begitu masuk chat, browser itu
  // keluar dari hitungan karena sudah tidak tersedia untuk dipasangkan.
  useEffect(() => {
    if (!supabaseReady) {
      setAnonOnlineCount(2);
      return;
    }
    if (joinedRoom) return;
    const supabase = getSupabase();
    if (!supabase || !browserIdRef.current) return;
    const channel = supabase.channel("muse-anon-lobby", {
      config: { presence: { key: browserIdRef.current } },
    });
    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<{ browser?: string }>();
        const browsers = new Set<string>();
        for (const [key, entries] of Object.entries(state)) {
          for (const entry of entries) browsers.add(entry.browser || key);
        }
        setAnonOnlineCount(Math.max(1, browsers.size));
      })
      .subscribe(async (state) => {
        if (state === "SUBSCRIBED") {
          await channel.track({
            browser: browserIdRef.current,
            country: profile.countryCode,
            online_at: new Date().toISOString(),
          });
        }
      });
    return () => {
      supabase.removeChannel(channel);
    };
    // country dibaca saat masuk halaman awal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabaseReady, joinedRoom]);

  // Lawan keluar/offline: popup + kotak ketik terkunci, hanya untuk
  // anonymous dan chat pribadi. Room grup tidak memunculkan popup dan
  // tetap bisa mengirim pesan walaupun tidak ada yang aktif.
  // Anonymous: pasangan pernah online lalu hilang (jeda 3,5 detik agar
  // kedip koneksi sesaat tidak langsung dianggap keluar), atau pasangan
  // tidak pernah muncul dalam 15 detik sejak dipasangkan.
  // DM: popup hanya bila sebelumnya ada lawan lalu dia keluar.
  useEffect(() => {
    if (!supabaseReady || !joinedRoom || !presenceReady || roomKind === "room") return;
    if (othersOnline > 0) {
      hadPeerRef.current = true;
      setPeerLeftPopup(false);
      setAnonPartnerLeftAt(null);
      return;
    }
    if (peerLeftPopup) return;
    const waitMs = hadPeerRef.current
      ? 3500
      : anonymous
        ? Math.max(0, 15000 - (Date.now() - joinedAtRef.current))
        : 0;
    if (!hadPeerRef.current && !anonymous) return;
    const timer = setTimeout(() => {
      if (anonymous) setAnonPartnerLeftAt(Date.now());
      setPeerLeftPopup(true);
    }, waitMs);
    return () => clearTimeout(timer);
  }, [supabaseReady, joinedRoom, presenceReady, othersOnline, anonymous, peerLeftPopup, roomKind]);

  useEffect(() => {
    if (!actionMenu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActionMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actionMenu]);

  useEffect(() => {
    for (const el of Object.values(scrollRefs.current)) {
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, joinedRoom, aiTyping, typingNames, anonHistorySegments, anonPartnerLeftAt, anonWaiting]);

  const appendMessage = useCallback((message: RoomMessage) => {
    if (isExpired(message, settingsRef.current.messageTtlHours * 60 * 60 * 1000)) return;
    setMessages((prev) => {
      const existing = prev.findIndex((item) => item.id === message.id);
      if (existing >= 0) {
        const next = [...prev];
        next[existing] = { ...next[existing], ...message };
        return next;
      }
      return [...prev, message].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  // --- Profil: simpan lokal + upsert Supabase, cek username unik ---
  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    const username = cleanUsername(profileDraft.username);
    if (username.length < 3) {
      setStatus("Username minimal 3 karakter, hanya huruf kecil, angka, dan garis bawah.");
      return;
    }
    const next: UserProfile = {
      ...profileDraft,
      username,
      displayName: profileDraft.displayName.trim() || username,
    };
    setBusy(true);
    try {
      if (supabaseReady) {
        const supabase = getSupabase();
        if (supabase) {
          const { data: existing } = await supabase
            .from("cs_profiles")
            .select("username, display_name")
            .eq("username", username)
            .maybeSingle();
          if (existing && profile.username !== username) {
            // Username sudah terdaftar: hanya bisa diklaim di browser
            // ini bila akunnya punya kata sandi dan kata sandinya benar.
            const salt = await profilePasswordSalt(username);
            if (!salt) {
              setStatus(
                `Username @${username} sudah dipakai${existing.display_name ? ` oleh ${existing.display_name}` : ""} dan belum punya kata sandi, jadi tidak bisa diklaim dari browser lain. Pilih username lain, atau minta admin meresetnya.`,
              );
              return;
            }
            if (!(await verifyProfilePassword(username, profileCurrentPassword))) {
              setStatus(
                `Username @${username} dilindungi kata sandi. Isi kata sandi akun itu di kolom "Kata sandi saat ini" untuk masuk sebagai @${username}.`,
              );
              return;
            }
          }
          // Kunci publik enkripsi chat pribadi diterbitkan di profil;
          // kunci privat tetap hanya di browser ini.
          let publicKey = "";
          try {
            publicKey = await ensureE2EKeyPair(username);
          } catch {
            publicKey = "";
          }
          const profileRow = {
            username,
            display_name: next.displayName,
            avatar_data: next.avatarData,
            country_code: next.countryCode,
            updated_at: new Date().toISOString(),
            last_seen_at: new Date().toISOString(),
            ...(publicKey ? { public_key: publicKey } : {}),
          };
          let { error } = await supabase
            .from("cs_profiles")
            .upsert(profileRow, { onConflict: "username" });
          if (error) {
            // SQL terbaru belum dijalankan (kolom public_key/last_seen_at
            // belum ada): simpan profil tanpa kolom baru.
            const legacy = await supabase.from("cs_profiles").upsert(
              {
                username,
                display_name: next.displayName,
                avatar_data: next.avatarData,
                country_code: next.countryCode,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "username" },
            );
            error = legacy.error;
          }
          if (error) {
            setStatus(
              "Profil tersimpan di browser ini.",
            );
          } else if (profileNewPassword) {
            try {
              await setProfilePassword(username, profileNewPassword, profileCurrentPassword);
              setProfileHasPassword(true);
              setProfileNewPassword("");
              setProfileCurrentPassword("");
              setStatus(`Profil @${username} tersimpan dan kata sandi akun diatur.`);
            } catch (passwordError) {
              setStatus(
                passwordError instanceof Error
                  ? `Profil tersimpan, tetapi kata sandi gagal diatur: ${passwordError.message}`
                  : "Profil tersimpan, tetapi kata sandi gagal diatur.",
              );
            }
          } else {
            setStatus(`Profil @${username} tersimpan.`);
          }
        }
      } else {
        setStatus(`Profil @${username} tersimpan di browser ini.`);
      }
      const saved = saveProfile(next);
      setAnonHistory(loadAnonHistory(saved.username));
      setProfile(saved);
      setProfileDraft(saved);
      setAccountName(saved.displayName);
      if (saved.avatarData) {
        setAvatars((prev) => ({ ...prev, [saved.username]: saved.avatarData }));
      }
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (homePanel !== "profile" || !profile.username || !supabaseReady) return;
    let cancelled = false;
    void profilePasswordSalt(profile.username).then((salt) => {
      if (!cancelled) setProfileHasPassword(Boolean(salt));
    });
    return () => { cancelled = true; };
  }, [homePanel, profile.username, supabaseReady]);

  async function handleAvatarChange(file: File | null) {
    if (!file) return;
    try {
      const avatarData = await resizeAvatarFile(file);
      setProfileDraft((prev) => ({ ...prev, avatarData }));
      setStatus("Foto siap. Klik Simpan profil.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal membaca foto profil.");
    }
  }

  // Ambil foto profil pengirim pesan (room biasa & DM, bukan anonymous).
  useEffect(() => {
    if (!supabaseReady || anonymous) return;
    const usernames = Array.from(
      new Set(
        messages
          .map((message) => message.sender_username || "")
          .filter((username) => username && !(username in avatars)),
      ),
    );
    if (usernames.length === 0) return;
    const supabase = getSupabase();
    if (!supabase) return;
    let cancelled = false;
    supabase
      .from("cs_profiles")
      .select("username, avatar_data")
      .in("username", usernames)
      .then(({ data }) => {
        if (cancelled || !data) return;
        setAvatars((prev) => {
          const next = { ...prev };
          for (const row of data as Array<{ username: string; avatar_data: string }>) {
            next[row.username] = row.avatar_data || "";
          }
          for (const username of usernames) if (!(username in next)) next[username] = "";
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
    // avatars sengaja tidak jadi dependensi agar tidak loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, supabaseReady, anonymous]);

  // Profil yang sudah ada: pastikan kunci enkripsi chat pribadi
  // terbit dan tandai aktif (last_seen) untuk tabel admin.
  useEffect(() => {
    if (!supabaseReady || !profile.username) return;
    const supabase = getSupabase();
    if (!supabase) return;
    let cancelled = false;
    const publish = async () => {
      try {
        const publicKey = await ensureE2EKeyPair(profile.username);
        if (cancelled) return;
        await supabase
          .from("cs_profiles")
          .update({ public_key: publicKey, last_seen_at: new Date().toISOString() })
          .eq("username", profile.username);
      } catch {
        // Kolom belum ada / browser tanpa crypto: abaikan diam-diam.
      }
    };
    void publish();
    const timer = setInterval(() => {
      void supabase
        .from("cs_profiles")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("username", profile.username)
        .then(() => undefined);
    }, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [supabaseReady, profile.username]);

  // --- Masuk/keluar room generik (room biasa, anonymous, DM) ---
  const joinSpecificRoom = useCallback(
    async (
      code: string,
      kind: RoomKind,
      title: string,
      displayName: string,
      password = "",
    ) => {
      let locked = false;
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) throw new Error("Chat belum tersedia saat ini.");
        // Cek room + status kunci. Kolom password_salt hanya ada setelah
        // SQL terbaru dijalankan; bila belum, jatuh ke cara lama.
        const { data: existing, error: readError } = await supabase
          .from("cs_rooms")
          .select("code, password_salt")
          .eq("code", code)
          .maybeSingle();
        if (readError) {
          const { error } = await supabase
            .from("cs_rooms")
            .upsert({ code, name: title }, { onConflict: "code" });
          if (error) {
            throw new Error(
              `${error.message}. Pastikan SQL terbaru di supabase/schema.sql sudah dijalankan di Supabase SQL Editor.`,
            );
          }
        } else if (!existing) {
          // Room baru: kata sandi yang diisi langsung jadi kunci room.
          const salt = password ? makeSalt() : null;
          const hash = password && salt ? await hashRoomPassword(salt, password) : null;
          const { error } = await supabase.from("cs_rooms").insert({
            code,
            name: title,
            password_hash: hash,
            password_salt: salt,
          });
          if (error) {
            throw new Error(
              `${error.message}. Pastikan SQL terbaru di supabase/schema.sql sudah dijalankan di Supabase SQL Editor.`,
            );
          }
          locked = Boolean(hash);
        } else if (existing.password_salt) {
          locked = true;
          if (!password) {
            throw new Error(`Room ${code} terkunci. Isi kata sandi room untuk masuk.`);
          }
          const attempt = await hashRoomPassword(existing.password_salt, password);
          const { data: ok, error } = await supabase.rpc("cs_verify_room_password", {
            p_code: code,
            p_hash: attempt,
          });
          if (error) {
            throw new Error(
              "Gagal memeriksa kata sandi. Coba lagi.",
            );
          }
          if (!ok) throw new Error("Kata sandi room salah.");
        }
        // Pembersihan pesan kedaluwarsa (aturan admin) dari sisi klien.
        const cutoff = new Date(Date.now() - settingsRef.current.messageTtlHours * 60 * 60 * 1000).toISOString();
        void supabase
          .from("cs_room_messages")
          .delete()
          .eq("room_code", code)
          .lt("created_at", cutoff)
          .then(() => undefined);
      } else if (kind === "room") {
        // Demo lokal: kunci disimpan sebagai hash+salt di browser ini.
        const existingLock = loadDemoLock(code);
        const knownRoom = loadDemoMessages(code, settingsRef.current.messageTtlHours * 60 * 60 * 1000).length > 0 || Boolean(existingLock);
        if (existingLock) {
          locked = true;
          if (!password) {
            throw new Error(`Room ${code} terkunci. Isi kata sandi room untuk masuk.`);
          }
          const attempt = await hashRoomPassword(existingLock.salt, password);
          if (attempt !== existingLock.hash) throw new Error("Kata sandi room salah.");
        } else if (password && !knownRoom) {
          const salt = makeSalt();
          const hash = await hashRoomPassword(salt, password);
          localStorage.setItem(demoLockKey(code), JSON.stringify({ hash, salt }));
          locked = true;
        }
      }
      readMarkedRef.current = new Set();
      setRoomKind(kind);
      setRoomTitle(title);
      setJoinedName(displayName);
      setJoinedRoom(code);
      setRoomLocked(kind === "room" ? locked : false);
      setMenuOpen(false);
      setOnlineOpen(false);
      setLockPanelOpen(false);
      setMessages(supabaseReady ? [] : loadDemoMessages(code, settingsRef.current.messageTtlHours * 60 * 60 * 1000));
      setOnline([]);
      setTypingNames([]);
      setPresenceReady(false);
      setPeerLeftPopup(false);
      setActionMenu(null);
      setAnonPartnerLeftAt(null);
      if (kind !== "anon") {
        setAnonNotice(null);
        setAnonHistorySegments([]);
      }
      hadPeerRef.current = false;
      joinedAtRef.current = Date.now();
      if (kind === "room") {
        const next = [
          { code, locked, at: Date.now() },
          ...loadRecentRooms().filter((room) => room.code !== code),
        ].slice(0, 8);
        localStorage.setItem("muse-recent-rooms", JSON.stringify(next));
        setRecentRooms(next);
      }
    },
    [supabaseReady],
  );

  // Atur / ganti / hapus kunci room dari dalam room (menu ⋮).
  async function applyLockSetting(removeLock: boolean) {
    if (!joinedRoom || roomKind !== "room") return;
    if (!removeLock && lockNew.trim().length < 4) {
      setStatus("Kata sandi room minimal 4 karakter.");
      return;
    }
    if (roomLocked && !lockCurrent) {
      setStatus("Isi kata sandi room saat ini dulu.");
      return;
    }
    setBusy(true);
    try {
      const newSalt = removeLock ? null : makeSalt();
      const newHash =
        !removeLock && newSalt ? await hashRoomPassword(newSalt, lockNew.trim()) : null;
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) return;
        let currentHash: string | null = null;
        if (roomLocked) {
          const { data: room } = await supabase
            .from("cs_rooms")
            .select("password_salt")
            .eq("code", joinedRoom)
            .maybeSingle();
          if (!room?.password_salt) throw new Error("Data kunci room tidak ditemukan.");
          currentHash = await hashRoomPassword(room.password_salt, lockCurrent);
        }
        const { data: ok, error } = await supabase.rpc("cs_set_room_lock", {
          p_code: joinedRoom,
          p_current_hash: currentHash,
          p_new_hash: newHash,
          p_new_salt: newSalt,
        });
        if (error) {
          throw new Error(
            "Gagal mengatur kunci room. Coba lagi.",
          );
        }
        if (!ok) throw new Error("Kata sandi room saat ini salah.");
      } else {
        const existingLock = loadDemoLock(joinedRoom);
        if (existingLock) {
          const attempt = await hashRoomPassword(existingLock.salt, lockCurrent);
          if (attempt !== existingLock.hash) throw new Error("Kata sandi room saat ini salah.");
        }
        if (removeLock) localStorage.removeItem(demoLockKey(joinedRoom));
        else if (newHash && newSalt) {
          localStorage.setItem(
            demoLockKey(joinedRoom),
            JSON.stringify({ hash: newHash, salt: newSalt }),
          );
        }
      }
      setRoomLocked(!removeLock);
      setLockCurrent("");
      setLockNew("");
      setLockPanelOpen(false);
      const next = loadRecentRooms().map((room) =>
        room.code === joinedRoom ? { ...room, locked: !removeLock } : room,
      );
      localStorage.setItem("muse-recent-rooms", JSON.stringify(next));
      setRecentRooms(next);
      setStatus(removeLock ? "Kunci room dibuka." : "Room terkunci. Bagikan kata sandinya hanya ke orang yang boleh masuk.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal mengatur kunci room.");
    } finally {
      setBusy(false);
    }
  }

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    localStorage.setItem("muse-chat-theme", next);
  }

  async function joinRoom(event: FormEvent) {
    event.preventDefault();
    const name = (profile.displayName || accountName).trim() || "Akun 1";
    const code = cleanRoomCode(roomCode) || makeRoomCode();
    setBusy(true);
    setStatus("");
    try {
      await joinSpecificRoom(
        code,
        "room",
        code === DEFAULT_ROOM_CODE ? DEFAULT_ROOM_TITLE
          : code.startsWith(SERVICE_ROOM_PREFIX) ? SERVICE_ROOM_TITLE : `Room ${code}`,
        name,
        roomPassword,
      );
      setRoomPassword("");
      localStorage.setItem("cs-muse-room-name", name);
      setAccountName(name);
      setRoomCode(code);
      window.history.replaceState(null, "", `?room=${encodeURIComponent(code)}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal masuk room.");
    } finally {
      setBusy(false);
    }
  }

  async function joinRecentRoom(code: string) {
    setRoomCode(code);
    setHomePanel("room");
    const name = (profile.displayName || accountName).trim() || "Akun 1";
    setBusy(true);
    setStatus("");
    try {
      await joinSpecificRoom(
        code,
        "room",
        code === DEFAULT_ROOM_CODE ? DEFAULT_ROOM_TITLE : `Room ${code}`,
        name,
        roomPassword,
      );
      setRoomPassword("");
      window.history.replaceState(null, "", `?room=${encodeURIComponent(code)}`);
    } catch (error) {
      // Terkunci / salah kata sandi: buka formulir agar kata sandi bisa diisi.
      setStatus(error instanceof Error ? error.message : "Gagal masuk room.");
    } finally {
      setBusy(false);
    }
  }

  // Room bawaan Diskusi Bersama Admin: ketuk langsung masuk, tanpa
  // perlu tahu kode. Untuk pengguna yang baru pertama kali datang.
  async function joinDefaultRoom() {
    const name = (profile.displayName || accountName).trim() || "Akun 1";
    setBusy(true);
    setStatus("");
    try {
      await joinSpecificRoom(DEFAULT_ROOM_CODE, "room", DEFAULT_ROOM_TITLE, name, "");
      localStorage.setItem("cs-muse-room-name", name);
      setAccountName(name);
      window.history.replaceState(null, "", `?room=${encodeURIComponent(DEFAULT_ROOM_CODE)}`);
    } catch (error) {
      // Bila room bawaan terkunci, buka formulir room agar kata sandi
      // bisa diisi.
      setRoomCode(DEFAULT_ROOM_CODE);
      setHomePanel("room");
      setStatus(error instanceof Error ? error.message : "Gagal masuk room.");
    } finally {
      setBusy(false);
    }
  }

  const stopAnonSearch = useCallback(async () => {
    if (anonPollRef.current) {
      clearInterval(anonPollRef.current);
      anonPollRef.current = null;
    }
    if (supabaseReady) {
      const supabase = getSupabase();
      if (supabase) {
        await supabase.from("cs_anon_queue").delete().eq("session_id", anonSessionRef.current);
      }
    }
  }, [supabaseReady]);

  // Tandai percakapan anonymous berakhir, untuk pemisah riwayat
  // "Pengguna telah meninggalkan Anda • tanggal jam" di dalam room
  // anonymous. Hanya akun berprofil + diizinkan admin; tamu tidak
  // disimpan riwayatnya.
  const markAnonConversationEnded = useCallback(
    (code: string, endedAt?: number) => {
      if (!code || !profile.username || !settingsRef.current.anonHistoryForAccounts) return;
      const entries = loadAnonHistory(profile.username);
      if (!entries.some((entry) => entry.code === code)) return;
      const next = entries.map((entry) =>
        entry.code === code
          ? {
              ...entry,
              leftAt: endedAt || entry.leftAt || Date.now(),
              session: entry.session || (supabaseReady ? anonSessionRef.current : undefined),
            }
          : entry,
      );
      localStorage.setItem(anonHistoryKey(profile.username), JSON.stringify(next));
      setAnonHistory(next);
    },
    [profile.username, supabaseReady],
  );

  function leaveRoom() {
    if (anonymous && joinedRoom) {
      markAnonConversationEnded(joinedRoom, anonPartnerLeftAt || undefined);
    }
    void stopAnonSearch();
    setAnonState("idle");
    setAnonNotice(null);
    setAnonWaiting(false);
    setAnonHistorySegments([]);
    setAnonPartnerLeftAt(null);
    setActionMenu(null);
    setJoinedRoom("");
    setDmTarget("");
    setDmPeerPublicKey("");
    setDecrypted({});
    setHomePanel("");
    setJoinedName("");
    setRoomLocked(false);
    setMenuOpen(false);
    setOnlineOpen(false);
    setLockPanelOpen(false);
    setMessages([]);
    setOnline([]);
    setTypingNames([]);
    setPresenceReady(false);
    setPeerLeftPopup(false);
    hadPeerRef.current = false;
    setStatus("");
    window.history.replaceState(null, "", window.location.pathname);
  }

  // --- Chat anonymous acak ---
  const saveAnonHistory = useCallback(
    (code: string, partnerCountry: string) => {
      // Riwayat anonymous hanya untuk akun yang sudah membuat profil
      // dan bila diizinkan admin. Tamu: keluar = chat hilang.
      if (!profile.username || !settingsRef.current.anonHistoryForAccounts) return;
      const next = [
        {
          code,
          partnerCountry,
          at: Date.now(),
          preview: "",
          session: supabaseReady ? anonSessionRef.current : undefined,
        },
        ...loadAnonHistory(profile.username).filter((entry) => entry.code !== code),
      ].slice(0, 10);
      localStorage.setItem(anonHistoryKey(profile.username), JSON.stringify(next));
      setAnonHistory(next);
    },
    [profile.username, supabaseReady],
  );

  const startAnonymous = useCallback(async () => {
    setStatus("");
    setAnonNotice(null);
    setAnonPartnerLeftAt(null);
    setRoomKind("anon");
    if (!settingsRef.current.anonymousEnabled) {
      setStatus("Chat anonymous sedang ditutup admin.");
      return;
    }
    const myCountry = profile.countryCode || "XX";
    if (!supabaseReady) {
      // Demo lokal: dua panel sebagai dua orang asing, tanpa foto profil.
      const code = `ANON-DEMO-${makeRoomCode()}`;
      await joinSpecificRoom(code, "anon", "Chat Anonymous (demo lokal)", "Orang Asing 1");
      setAnonState("matched");
      setAnonWaiting(false);
      setAnonPartnerCountry(myCountry);
      setAnonNotice({ country: myCountry, cross: false });
      saveAnonHistory(code, myCountry);
      return;
    }
    const supabase = getSupabase();
    if (!supabase) return;
    setAnonState("searching");
    setAnonWaiting(true);
    setJoinedRoom("");
    setMessages([]);
    setPeerLeftPopup(false);
    const session = anonSessionRef.current;
    // Bersihkan antrean basi (lebih dari 2 menit tidak diperbarui).
    void supabase
      .from("cs_anon_queue")
      .delete()
      .lt("updated_at", new Date(Date.now() - 2 * 60 * 1000).toISOString())
      .then(() => undefined);

    const tryMatch = async (): Promise<boolean> => {
      const { data: waiting } = await supabase
        .from("cs_anon_queue")
        .select("session_id, country_code")
        .eq("status", "waiting")
        .neq("session_id", session)
        .order("created_at", { ascending: true })
        .limit(10);
      const partner = (waiting || []).find(
        (row: { session_id: string }) => row.session_id !== lastPartnerRef.current,
      ) as { session_id: string; country_code: string } | undefined;
      if (!partner) return false;
      const code = `ANON-${makeRoomCode()}`;
      // Klaim pasangan: hanya berhasil bila dia masih waiting.
      const { data: claimed, error } = await supabase
        .from("cs_anon_queue")
        .update({
          status: "matched",
          partner_session: session,
          partner_country: myCountry,
          room_code: code,
          updated_at: new Date().toISOString(),
        })
        .eq("session_id", partner.session_id)
        .eq("status", "waiting")
        .select("session_id");
      if (error || !claimed || claimed.length === 0) return false;
      await supabase.from("cs_anon_queue").upsert(
        {
          session_id: session,
          username: profile.username,
          country_code: myCountry,
          status: "matched",
          partner_session: partner.session_id,
          partner_country: partner.country_code,
          room_code: code,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "session_id" },
      );
      lastPartnerRef.current = partner.session_id;
      setAnonPartnerCountry(partner.country_code);
      setAnonState("matched");
      setAnonWaiting(false);
      await joinSpecificRoom(code, "anon", "Chat Anonymous", "Orang Asing");
      setAnonNotice({
        country: partner.country_code,
        cross: partner.country_code !== myCountry,
      });
      saveAnonHistory(code, partner.country_code);
      return true;
    };

    try {
      if (await tryMatch()) return;
      const { error } = await supabase.from("cs_anon_queue").upsert(
        {
          session_id: session,
          username: profile.username,
          country_code: myCountry,
          status: "waiting",
          partner_session: null,
          room_code: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "session_id" },
      );
      if (error) {
        setAnonState("idle");
        setAnonWaiting(false);
        setStatus("Gagal mencari pasangan. Coba lagi.");
        return;
      }
      if (anonPollRef.current) clearInterval(anonPollRef.current);
      anonPollRef.current = setInterval(async () => {
        // Segarkan heartbeat + cek apakah sudah dipasangkan orang lain.
        const { data: mine } = await supabase
          .from("cs_anon_queue")
          .select("status, room_code, partner_session, partner_country")
          .eq("session_id", session)
          .maybeSingle();
        if (!mine) return;
        if (mine.status === "matched" && mine.room_code) {
          if (anonPollRef.current) clearInterval(anonPollRef.current);
          anonPollRef.current = null;
          lastPartnerRef.current = mine.partner_session || "";
          setAnonPartnerCountry(mine.partner_country || "XX");
          setAnonState("matched");
          setAnonWaiting(false);
          await joinSpecificRoom(mine.room_code, "anon", "Chat Anonymous", "Orang Asing");
          setAnonNotice({
            country: mine.partner_country || "XX",
            cross: (mine.partner_country || "XX") !== myCountry,
          });
          saveAnonHistory(mine.room_code, mine.partner_country || "XX");
          return;
        }
        await supabase
          .from("cs_anon_queue")
          .update({ updated_at: new Date().toISOString() })
          .eq("session_id", session);
        await tryMatch();
      }, 2500);
    } catch (error) {
      setAnonState("idle");
      setAnonWaiting(false);
      setStatus(error instanceof Error ? error.message : "Gagal mencari pasangan anonymous.");
    }
  }, [joinSpecificRoom, profile.countryCode, profile.username, saveAnonHistory, supabaseReady]);

  async function skipAnonymous() {
    if (joinedRoom) {
      markAnonConversationEnded(joinedRoom, anonPartnerLeftAt || undefined);
    }
    await stopAnonSearch();
    setPeerLeftPopup(false);
    setAnonPartnerLeftAt(null);
    setPresenceReady(false);
    hadPeerRef.current = false;
    setJoinedRoom("");
    setMessages([]);
    setAnonNotice(null);
    void startAnonymous();
  }

  async function stopAnonymous() {
    await stopAnonSearch();
    setAnonState("idle");
    leaveRoom();
  }

  // Riwayat anonymous di dalam room anonymous yang sama: percakapan
  // sebelumnya (akun berprofil + diizinkan admin) dimuat di atas
  // percakapan sekarang, dipisah penanda pengguna meninggalkan.
  // Tamu tanpa akun tidak punya riwayat: keluar = chat hilang.
  useEffect(() => {
    const inAnonRoom = anonWaiting || (Boolean(joinedRoom) && anonymous);
    if (!inAnonRoom) return;
    if (!profile.username || !settings.anonHistoryForAccounts) {
      setAnonHistorySegments((prev) => (prev.length ? [] : prev));
      return;
    }
    const entries = [...anonHistory]
      .filter((entry) => entry.code !== joinedRoom)
      .sort((a, b) => a.at - b.at)
      .slice(-10);
    if (entries.length === 0) {
      setAnonHistorySegments((prev) => (prev.length ? [] : prev));
      return;
    }
    let cancelled = false;
    const cutoff = new Date(Date.now() - ttlMs).toISOString();
    async function loadSegments() {
      const segments: AnonHistorySegment[] = [];
      for (const entry of entries) {
        let list: RoomMessage[] = [];
        if (supabaseReady) {
          const supabase = getSupabase();
          if (!supabase) break;
          const columns =
            "id, room_code, sender_name, sender_username, sender_session, body, kind, audio_data, audio_duration, image_data, view_once, viewed_at, recalled, reactions, read_by, reply_to_id, reply_to_sender, reply_to_body, mentions, created_at";
          let { data, error } = await supabase
            .from("cs_room_messages")
            .select(columns)
            .eq("room_code", entry.code)
            .gte("created_at", cutoff)
            .order("created_at", { ascending: true })
            .limit(100);
          if (error) {
            const legacy = await supabase
              .from("cs_room_messages")
              .select(
                "id, room_code, sender_name, sender_username, body, kind, audio_data, audio_duration, image_data, reactions, read_by, created_at",
              )
              .eq("room_code", entry.code)
              .gte("created_at", cutoff)
              .order("created_at", { ascending: true })
              .limit(100);
            data = legacy.data as typeof data;
          }
          list = ((data || []) as RoomMessage[]).filter(
            (message) => !isExpired(message, ttlMs),
          );
        } else {
          list = loadDemoMessages(entry.code, ttlMs);
        }
        if (list.length > 0) segments.push({ entry, messages: list });
      }
      if (!cancelled) setAnonHistorySegments(segments);
    }
    void loadSegments();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    anonWaiting,
    joinedRoom,
    anonymous,
    profile.username,
    settings.anonHistoryForAccounts,
    anonHistory,
    supabaseReady,
    ttlMs,
  ]);

  // --- Chat pribadi lewat @username ---
  async function startDm(rawUsername: string) {
    const target = cleanUsername(rawUsername);
    if (!profile.username) {
      setStatus("Buat profil dulu, baru bisa chat pribadi.");
      return;
    }
    if (target.length < 3) {
      setStatus("Isi username tujuan, misalnya @temanmu.");
      return;
    }
    if (target === profile.username) {
      setStatus("Itu username kamu sendiri.");
      return;
    }
    setBusy(true);
    try {
      if (supabaseReady) {
        const supabase = getSupabase();
        if (supabase) {
          let { data } = await supabase
            .from("cs_profiles")
            .select("username, display_name, avatar_data, public_key")
            .eq("username", target)
            .maybeSingle();
          if (!data) {
            const legacy = await supabase
              .from("cs_profiles")
              .select("username, display_name, avatar_data")
              .eq("username", target)
              .maybeSingle();
            data = legacy.data as typeof data;
          }
          if (!data) {
            setStatus(`Username @${target} belum ditemukan. Pastikan dia sudah membuat profil.`);
            return;
          }
          if (data.avatar_data) {
            setAvatars((prev) => ({ ...prev, [target]: data.avatar_data }));
          }
          setDmPeerPublicKey(
            (data as { public_key?: string }).public_key || "",
          );
        }
      }
      await stopAnonSearch();
      setAnonState("idle");
      setDmTarget(target);
      if (!supabaseReady) setDmPeerPublicKey("");
      await joinSpecificRoom(
        dmRoomCode(profile.username, target),
        "dm",
        `Chat pribadi dengan @${target}`,
        profile.displayName || profile.username,
      );
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal membuka chat pribadi.");
    } finally {
      setBusy(false);
    }
  }

  // --- Realtime Supabase: riwayat, pesan baru/berubah, presence, mengetik ---
  useEffect(() => {
    if (!supabaseReady || !joinedRoom || !joinedName) return;
    const supabase = getSupabase();
    if (!supabase) return;
    let cancelled = false;

    async function loadHistory() {
      const columns =
        "id, room_code, sender_name, sender_username, sender_session, body, kind, audio_data, audio_duration, image_data, view_once, viewed_at, recalled, reactions, read_by, reply_to_id, reply_to_sender, reply_to_body, mentions, created_at";
      let { data, error } = await supabase!
        .from("cs_room_messages")
        .select(columns)
        .eq("room_code", joinedRoom)
        .gte("created_at", new Date(Date.now() - settingsRef.current.messageTtlHours * 60 * 60 * 1000).toISOString())
        .order("created_at", { ascending: true })
        .limit(200);
      if (error) {
        // SQL terbaru belum dijalankan: muat tanpa kolom baru.
        const legacy = await supabase!
          .from("cs_room_messages")
          .select(
            "id, room_code, sender_name, sender_username, body, kind, audio_data, audio_duration, image_data, reactions, read_by, created_at",
          )
          .eq("room_code", joinedRoom)
          .gte("created_at", new Date(Date.now() - settingsRef.current.messageTtlHours * 60 * 60 * 1000).toISOString())
          .order("created_at", { ascending: true })
          .limit(200);
        data = legacy.data as typeof data;
        error = legacy.error;
      }
      if (cancelled) return;
      if (error) {
        setStatus(
          "Gagal memuat pesan. Coba lagi.",
        );
        return;
      }
      setMessages(((data || []) as RoomMessage[]).filter((message) => !isExpired(message, settingsRef.current.messageTtlHours * 60 * 60 * 1000)));
    }

    loadHistory();

    const channel = supabase
      .channel(`room-${joinedRoom}`, {
        config: { presence: { key: `${joinedName}-${anonSessionRef.current}` } },
      })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "cs_room_messages",
          filter: `room_code=eq.${joinedRoom}`,
        },
        (payload) => {
          const incoming = payload.new as RoomMessage;
          appendMessage(incoming);
          notifyIncoming(incoming);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "cs_room_messages",
          filter: `room_code=eq.${joinedRoom}`,
        },
        (payload) => appendMessage(payload.new as RoomMessage),
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "cs_room_messages",
          filter: `room_code=eq.${joinedRoom}`,
        },
        (payload) => {
          const oldId = (payload.old as { id?: string }).id;
          if (oldId) setMessages((prev) => prev.filter((message) => message.id !== oldId));
        },
      )
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<PresenceEntry>();
        // Satu entri per sesi tab/browser, supaya dua orang bernama sama
        // tetap terhitung dua dan "kita" bisa dibedakan dari lawan.
        const unique = new Map<string, PresenceEntry>();
        for (const [key, entries] of Object.entries(state)) {
          const entry = entries[0];
          if (!entry) continue;
          const session = entry.session || key.split("-").slice(-5).join("-");
          unique.set(session, { ...entry, session });
        }
        setOnline(Array.from(unique.values()));
        setPresenceReady(true);
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const name = (payload as { name?: string }).name;
        if (!name || name === joinedName) return;
        setTypingNames((prev) => (prev.includes(name) ? prev : [...prev, name]));
        if (typingTimers.current[name]) clearTimeout(typingTimers.current[name]);
        typingTimers.current[name] = setTimeout(() => {
          setTypingNames((prev) => prev.filter((item) => item !== name));
        }, 2500);
      })
      .subscribe(async (state) => {
        if (state === "SUBSCRIBED") {
          await channel.track({
            name: joinedName,
            username: anonymous ? "" : profile.username,
            country: profile.countryCode,
            anonymous,
            session: anonSessionRef.current,
            online_at: new Date().toISOString(),
          } satisfies PresenceEntry & { online_at: string });
        }
      });
    channelRef.current = channel;

    return () => {
      cancelled = true;
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
    // profile dibaca saat masuk room; perubahan profil berlaku di room berikutnya
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appendMessage, joinedName, joinedRoom, supabaseReady, anonymous]);

  // Mode demo: sinkron antar-tab.
  useEffect(() => {
    if (supabaseReady || !joinedRoom) return;
    setMessages(loadDemoMessages(joinedRoom, settingsRef.current.messageTtlHours * 60 * 60 * 1000));
    const onStorage = (event: StorageEvent) => {
      if (event.key === demoStorageKey(joinedRoom)) setMessages(loadDemoMessages(joinedRoom, settingsRef.current.messageTtlHours * 60 * 60 * 1000));
    };
    window.addEventListener("storage", onStorage);
    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(`cs-muse-room-${joinedRoom}`);
      channel.onmessage = () => setMessages(loadDemoMessages(joinedRoom, settingsRef.current.messageTtlHours * 60 * 60 * 1000));
    }
    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, [joinedRoom, supabaseReady]);

  const updateMessage = useCallback(
    async (message: RoomMessage, patch: Partial<RoomMessage>) => {
      const next = { ...message, ...patch };
      if (message.room_code === joinedRoom) {
        appendMessage(next);
      } else {
        // Pesan riwayat anonymous: perbarui segmen riwayatnya saja,
        // jangan masuk ke daftar pesan percakapan sekarang.
        setAnonHistorySegments((prev) =>
          prev.map((segment) =>
            segment.entry.code === message.room_code
              ? {
                  ...segment,
                  messages: segment.messages.map((item) =>
                    item.id === message.id ? next : item,
                  ),
                }
              : segment,
          ),
        );
      }
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) return;
        const { error } = await supabase
          .from("cs_room_messages")
          .update(patch)
          .eq("id", message.id);
        if (error) {
          setStatus(
            "Gagal memperbarui pesan. Coba lagi.",
          );
        }
      } else {
        const all = loadDemoMessages(
          message.room_code,
          settingsRef.current.messageTtlHours * 60 * 60 * 1000,
        ).map((item) => (item.id === message.id ? next : item));
        storeDemoMessages(message.room_code, all);
        if (message.room_code === joinedRoom) setMessages(all);
      }
    },
    [appendMessage, joinedRoom, supabaseReady],
  );

  // Tandai pesan orang lain sebagai dibaca (centang dua + waktu dibaca).
  useEffect(() => {
    if (!joinedRoom) return;
    const viewers = supabaseReady
      ? [{ name: joinedName, session: anonSessionRef.current }]
      : DEMO_ACCOUNTS.map((account) => ({
          name: anonymous
            ? account.id === "akun-1"
              ? "Orang Asing 1"
              : "Orang Asing 2"
            : demoNames[account.id]?.trim() || account.name,
          session: account.id as string,
        }));
    for (const message of messages) {
      for (const viewer of viewers) {
        if (!viewer.name) continue;
        const ownMessage = message.sender_session
          ? message.sender_session === viewer.session
          : message.sender_name === viewer.name;
        if (ownMessage) continue;
        if (
          (message.read_by || []).some((mark) =>
            mark.session ? mark.session === viewer.session : mark.name === viewer.name,
          )
        )
          continue;
        const key = `${message.id}|${viewer.session}`;
        if (readMarkedRef.current.has(key)) continue;
        readMarkedRef.current.add(key);
        const readBy = [
          ...(message.read_by || []),
          { name: viewer.name, at: new Date().toISOString(), session: viewer.session },
        ];
        void updateMessage(message, { read_by: readBy });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, joinedRoom, joinedName, supabaseReady]);

  // Dekripsi pesan chat pribadi di browser ini. Kunci privat tidak
  // pernah meninggalkan perangkat, jadi hanya dua peserta yang bisa
  // membaca; admin dan server hanya melihat ciphertext.
  useEffect(() => {
    if (roomKind !== "dm" || !dmPeerPublicKey || !profile.username) return;
    let cancelled = false;
    void (async () => {
      for (const message of messages) {
        if (decrypted[message.id]) continue;
        if (
          !isEncryptedValue(message.body) &&
          !isEncryptedValue(message.image_data) &&
          !isEncryptedValue(message.audio_data)
        )
          continue;
        try {
          const body = await decryptFromPeer(profile.username, dmPeerPublicKey, message.body);
          const image = message.image_data
            ? await decryptFromPeer(profile.username, dmPeerPublicKey, message.image_data)
            : null;
          const audio = message.audio_data
            ? await decryptFromPeer(profile.username, dmPeerPublicKey, message.audio_data)
            : null;
          if (cancelled) return;
          setDecrypted((prev) => ({
            ...prev,
            [message.id]: { body, image_data: image, audio_data: audio },
          }));
        } catch {
          if (cancelled) return;
          setDecrypted((prev) => ({
            ...prev,
            [message.id]: {
              body: "🔐 Pesan terenkripsi tidak bisa dibuka di browser ini (kunci berbeda).",
              image_data: null,
              audio_data: null,
            },
          }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // decrypted sengaja tidak jadi dependensi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, roomKind, dmPeerPublicKey, profile.username]);

  function beep() {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880; gain.gain.value = 0.04;
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.15);
    } catch { /* bunyi opsional */ }
  }
  function notifyIncoming(message: RoomMessage) {
    if (message.sender_session && message.sender_session === anonSessionRef.current) return;
    const tagged = Boolean(profile.username && (message.mentions || []).includes(profile.username));
    if (!tagged && !document.hidden) return;
    beep();
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const title = tagged ? `Kamu ditag di ${roomTitle || "Muse Chat"}` : `Pesan baru di ${roomTitle || "Muse Chat"}`;
    const body = message.kind === "photo" ? "📷 Foto" : message.kind === "voice" ? "🎤 Pesan suara" : message.body.slice(0, 120);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((reg) => reg.showNotification(title, { body, icon: "/icon-192.png" })).catch(() => undefined);
    } else {
      new Notification(title, { body, icon: "/icon-192.png" });
    }
  }
  async function enableNotifications() {
    if (!("Notification" in window)) { setStatus("Browser ini tidak mendukung notifikasi."); return; }
    const result = await Notification.requestPermission();
    setNotifPermission(result);
    setStatus(result === "granted"
      ? "Notifikasi aktif. Pesan masuk akan muncul dan berbunyi saat aplikasi terbuka/terpasang."
      : "Izin notifikasi ditolak browser. Aktifkan dari pengaturan situs bila berubah pikiran.");
  }

  const postMessage = useCallback(
    async (
      senderName: string,
      body: string,
      extra?: Partial<RoomMessage>,
    ): Promise<RoomMessage | null> => {
      if (!joinedRoom) return null;
      // Anonymous/DM: lawan sudah keluar/offline, pesan tidak boleh
      // terkirim. Room grup bebas mengirim walaupun tidak ada yang
      // aktif. (Pesan AI memakai sender_session "ai".)
      if (
        supabaseReady &&
        roomKind !== "room" &&
        extra?.sender_session !== "ai" &&
        !peerOnlineRef.current
      ) {
        setStatus(
          anonymous
            ? "Pasangan sudah keluar, pesan tidak terkirim."
            : "Lawan sedang offline, pesan tidak terkirim.",
        );
        return null;
      }
      const senderUsername = extra?.sender_session?.startsWith("ai")
        ? extra?.sender_username || ""
        : anonymous ? "" : profile.username;
      const senderSession =
        extra?.sender_session || (supabaseReady ? anonSessionRef.current : "");
      // Chat pribadi: enkripsi end-to-end di browser sebelum dikirim.
      // Server/admin hanya menerima ciphertext. Tanpa kunci publik
      // lawan, pesan ditolak, tidak pernah jatuh ke teks biasa.
      let outBody = body;
      let outExtra = extra;
      if (supabaseReady && roomKind === "dm" && extra?.sender_session !== "ai") {
        if (!profile.username || !dmPeerPublicKey) {
          setStatus(
            "Lawan belum punya kunci enkripsi. Minta dia membuka aplikasi dan menyimpan profil dulu, baru chat pribadi bisa dikirim.",
          );
          return null;
        }
        try {
          await ensureE2EKeyPair(profile.username);
          outBody = await encryptForPeer(profile.username, dmPeerPublicKey, body);
          outExtra = {
            ...extra,
            audio_data: extra?.audio_data
              ? await encryptForPeer(profile.username, dmPeerPublicKey, extra.audio_data)
              : extra?.audio_data,
            image_data: extra?.image_data
              ? await encryptForPeer(profile.username, dmPeerPublicKey, extra.image_data)
              : extra?.image_data,
          };
        } catch {
          setStatus("Enkripsi pesan gagal di browser ini. Pesan tidak dikirim.");
          return null;
        }
      }
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) return null;
        const base = {
          room_code: joinedRoom,
          sender_name: senderName,
          sender_username: senderUsername,
          body: outBody,
          reply_to_id: outExtra?.reply_to_id || null,
          reply_to_sender: outExtra?.reply_to_sender || "",
          reply_to_body: outExtra?.reply_to_body || "",
          mentions: outExtra?.mentions || mentionsFrom(body),
          kind: outExtra?.kind || "text",
          audio_data: outExtra?.audio_data || null,
          audio_duration: outExtra?.audio_duration || 0,
          image_data: outExtra?.image_data || null,
          view_once: Boolean(outExtra?.view_once),
        };
        let { data, error } = await supabase
          .from("cs_room_messages")
          .insert({ ...base, sender_session: senderSession })
          .select(
            "id, room_code, sender_name, sender_username, sender_session, body, kind, audio_data, audio_duration, image_data, view_once, viewed_at, recalled, reactions, read_by, reply_to_id, reply_to_sender, reply_to_body, mentions, created_at",
          )
          .single();
        if (error) {
          // SQL terbaru belum dijalankan (kolom sender_session belum ada):
          // kirim dengan cara lama agar chat tetap jalan. Bubble kanan/kiri
          // anonymous baru akurat penuh setelah SQL dijalankan.
          const legacy = await supabase
            .from("cs_room_messages")
            .insert(base)
            .select(
              "id, room_code, sender_name, sender_username, body, kind, audio_data, audio_duration, image_data, reactions, read_by, created_at",
            )
            .single();
          data = legacy.data as typeof data;
          error = legacy.error;
        }
        if (error || !data) {
          setStatus("Pesan gagal terkirim. Coba lagi.");
          return null;
        }
        appendMessage(data as RoomMessage);
        return data as RoomMessage;
      }
      const message: RoomMessage = {
        id: crypto.randomUUID(),
        room_code: joinedRoom,
        sender_name: senderName,
        sender_username: senderUsername,
        sender_session: senderSession,
        body: outBody,
        kind: outExtra?.kind || "text",
        audio_data: outExtra?.audio_data || null,
        audio_duration: outExtra?.audio_duration || 0,
        image_data: outExtra?.image_data || null,
        view_once: Boolean(outExtra?.view_once),
        reply_to_id: outExtra?.reply_to_id || null,
        reply_to_sender: outExtra?.reply_to_sender || "",
        reply_to_body: outExtra?.reply_to_body || "",
        mentions: outExtra?.mentions || mentionsFrom(body),
        viewed_at: null,
        recalled: false,
        reactions: {},
        read_by: [],
        created_at: new Date().toISOString(),
      };
      const all = [...loadDemoMessages(joinedRoom, settingsRef.current.messageTtlHours * 60 * 60 * 1000), message];
      storeDemoMessages(joinedRoom, all);
      setMessages(all);
      return message;
    },
    [anonymous, appendMessage, joinedRoom, profile.username, roomKind, supabaseReady, dmPeerPublicKey],
  );

  const askAi = useCallback(
    async (question: string, tag = "muse", context?: string) => {
      if (aiTyping) return;
      const history = messagesRef.current.slice(-12).map((message) => ({
        role:
          message.sender_session?.startsWith("ai") ||
          (message.sender_username && aiUsernames.includes(message.sender_username)) ||
          message.sender_name === aiName || message.sender_name === DEFAULT_AI_NAME
            ? ("assistant" as const)
            : ("user" as const),
        content:
          message.kind === "voice" ? "(pesan suara)"
            : message.kind === "photo" ? "(foto)" : message.body,
        name: message.sender_name,
      }));
      const target = aiAccounts.find((account) => account.username === tag);
      setAiTypingName(target?.name || aiName);
      setAiTyping(true);
      try {
        const response = await fetch(`${BASE_PATH}/api/ai`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question, history, tag, context }),
        });
        const data = (await response.json().catch(() => null)) as {
          configured?: boolean; reply?: string; error?: string;
          name?: string; username?: string;
        } | null;
        if (!response.ok || !data?.reply) {
          if (data && data.configured === false) setServerAiReady(false);
          setStatus(data?.error || "AI belum tersedia saat ini.");
          return;
        }
        if (data.name && (tag === "muse" || tag === "ai")) setServerAiName(data.name);
        const username = data.username || tag;
        await postMessage(data.name || aiName, data.reply.slice(0, 1000), {
          sender_session: `ai:${username}`,
          sender_username: username,
        });
      } catch {
        setStatus("AI tidak bisa dihubungi. Coba lagi nanti.");
      } finally {
        setAiTyping(false);
        setAiTypingName("");
      }
    },
    // aiUsernames/aiAccounts dibaca untuk riwayat + nama mengetik.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aiTyping, postMessage, aiName, aiAccounts],
  );

  const isServiceRoom = joinedRoom.startsWith(SERVICE_ROOM_PREFIX);

  // Sambutan AI lobi saat pertama masuk layanan + pulihkan divisi
  // yang sedang menangani dari kunjungan sebelumnya.
  useEffect(() => {
    if (!isServiceRoom || !officeLayout) return;
    try {
      const saved = localStorage.getItem(`muse-cs-division-${joinedRoom}`);
      if (saved && !csDivisionRef.current) {
        const parsed = JSON.parse(saved) as CsDivisionState;
        if (parsed?.divisionId) setCsDivision(parsed);
      }
    } catch { /* abaikan */ }
    if (officeAgents.length === 0) return;
    let greeted = false;
    try { greeted = localStorage.getItem(`muse-cs-greeted-${joinedRoom}`) === "1"; } catch { /* abaikan */ }
    if (greeted || csGreetingRef.current === joinedRoom) return;
    csGreetingRef.current = joinedRoom;
    const lobby = lobbyAgent(officeLayout, officeAgents);
    if (!lobby) return;
    try { localStorage.setItem(`muse-cs-greeted-${joinedRoom}`, "1"); } catch { /* abaikan */ }
    void postMessage(lobby.name, serviceGreeting(officeLayout, lobby), {
      sender_session: `ai:${lobby.username}`,
      sender_username: lobby.username,
    });
    // postMessage berubah tiap render; sambutan dijaga ref + localStorage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isServiceRoom, joinedRoom, officeLayout, officeAgents]);

  function saveCsDivision(next: CsDivisionState | null) {
    setCsDivision(next);
    csDivisionRef.current = next;
    try {
      if (next) localStorage.setItem(`muse-cs-division-${joinedRoom}`, JSON.stringify(next));
      else localStorage.removeItem(`muse-cs-division-${joinedRoom}`);
    } catch { /* abaikan */ }
  }

  // Alur customer service tanpa tag: pesan pelanggan dikenali
  // divisinya dari aturan kata kunci admin. Divisi baru = AI lobi
  // mengumumkan penerusan, lalu AI agent divisi itu menjawab. Belum
  // jelas = AI lobi bertanya klarifikasi. Sudah ditangani divisi dan
  // tidak ada kata kunci divisi lain = divisi yang sama melanjutkan.
  async function handleServiceMessage(body: string) {
    if (!officeLayout || officeAgents.length === 0) {
      void askAi(body);
      return;
    }
    const lobby = lobbyAgent(officeLayout, officeAgents);
    const { placed } = placeAgents(officeLayout, officeAgents);
    const route = routeServiceRequest(officeLayout, placed, body);
    const current = csDivisionRef.current;
    const greetingOnly =
      /^(halo+|hai+|hello|hei|permisi|assalamualaikum|selamat (pagi|siang|sore|malam))[\s!.]*$/i
        .test(body.trim());
    if (!greetingOnly && route.matched && route.division.id !== current?.divisionId) {
      const handler = route.agent || lobby;
      if (!handler || !lobby) { void askAi(body); return; }
      saveCsDivision({
        divisionId: route.division.id,
        divisionName: route.division.name,
        divisionIcon: route.division.icon,
        agentUsername: handler.username,
        agentName: handler.name,
      });
      await postMessage(
        lobby.name,
        `➡️ Baik, kebutuhanmu saya teruskan ke divisi ${route.division.icon} ${route.division.name}. ` +
          `Ditangani ${handler.name} @${handler.username}` +
          (route.agent ? "." : " (divisi ini belum punya AI bertugas, jadi saya bantu langsung)."),
        { sender_session: `ai:${lobby.username}`, sender_username: lobby.username },
      );
      void askAi(
        body,
        handler.username,
        `kamu petugas customer service divisi ${route.division.name} (${route.ruleLabel}). ` +
          "Pelanggan baru diteruskan dari lobi; sambut singkat sebagai petugas divisi ini " +
          "lalu jawab atau bantu kebutuhannya. Bila butuh info tambahan, tanyakan dengan jelas.",
      );
      return;
    }
    if (current && officeAgents.some((agent) => agent.username === current.agentUsername)) {
      void askAi(
        body,
        current.agentUsername,
        `kamu petugas customer service divisi ${current.divisionName} yang sedang menangani ` +
          "pelanggan ini. Lanjutkan percakapan dan bantu sampai kebutuhannya jelas atau selesai.",
      );
      return;
    }
    if (!lobby) { void askAi(body); return; }
    // Belum jelas divisinya: AI lobi bertanya klarifikasi.
    void askAi(
      body,
      lobby.username,
      "kamu petugas lobi customer service. Kebutuhan pelanggan belum jelas divisinya. " +
        `Balas ramah, lalu tanyakan klarifikasi singkat. Panduan pertanyaan: "${officeLayout.serviceDesk.clarify}" ` +
        `Divisi yang tersedia: ${officeLayout.divisions.map((d) => d.name).join(", ")}.`,
    );
  }

  // Masuk layanan pelanggan: room khusus browser ini, AI lobi
  // menyambut dan bertanya kebutuhan lebih dulu.
  async function joinServiceDesk() {
    if (officeLayout && !officeLayout.serviceDesk.enabled) {
      setStatus("Layanan pelanggan AI sedang ditutup admin.");
      return;
    }
    const name = (profile.displayName || accountName).trim() || "Akun 1";
    let code = "";
    try { code = localStorage.getItem("muse-cs-room") || ""; } catch { /* abaikan */ }
    if (!code.startsWith(SERVICE_ROOM_PREFIX)) {
      code = `${SERVICE_ROOM_PREFIX}${makeRoomCode()}`;
      try { localStorage.setItem("muse-cs-room", code); } catch { /* abaikan */ }
    }
    setBusy(true);
    setStatus("");
    try {
      await joinSpecificRoom(code, "room", SERVICE_ROOM_TITLE, name, "");
      localStorage.setItem("cs-muse-room-name", name);
      setAccountName(name);
      window.history.replaceState(null, "", `?room=${encodeURIComponent(code)}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal masuk layanan pelanggan.");
    } finally {
      setBusy(false);
    }
  }

  async function restartServiceDesk() {
    if (!isServiceRoom || !officeLayout) return;
    saveCsDivision(null);
    const lobby = lobbyAgent(officeLayout, officeAgents);
    if (!lobby) {
      setStatus("Belum ada AI agent aktif. Admin mengaktifkan AI di halaman admin.");
      return;
    }
    try { localStorage.setItem(`muse-cs-greeted-${joinedRoom}`, "1"); } catch { /* abaikan */ }
    await postMessage(lobby.name, serviceGreeting(officeLayout, lobby), {
      sender_session: `ai:${lobby.username}`,
      sender_username: lobby.username,
    });
  }

  // Fondasi bot musik: catat antrean + balas status, belum memutar audio.
  async function handlePlayCommand(query: string) {
    if (!query) {
      await postMessage("Muse Bot", musicQueue.length
        ? `🎵 Antrean: ${musicQueue.map((q, i) => `${i + 1}. ${q}`).join(" • ")}`
        : "🎵 Antrean kosong. Ketik .play judul lagu untuk menambah.", { sender_session: "bot" });
      return;
    }
    const next = [...musicQueue, query].slice(0, 20);
    setMusicQueue(next);
    await postMessage("Muse Bot",
      `🎵 Ditambahkan ke antrean #${next.length}: ${query}. Pemutar YouTube resmi menyusul, lagu belum diputar.`,
      { sender_session: "bot" });
  }

  function notifyTyping() {
    if (supabaseReady && channelRef.current) {
      void channelRef.current.send({
        type: "broadcast",
        event: "typing",
        payload: { name: joinedName },
      });
    }
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !joinedRoom) return;
    setDraft("");
    setShowEmoji(false);
    const reply = replyTo;
    setReplyTo(null);
    const sent = await postMessage(joinedName, body, reply ? {
      reply_to_id: reply.id,
      reply_to_sender: reply.sender_name,
      reply_to_body: (decrypted[reply.id]?.body || reply.body).slice(0, 200),
    } : undefined);
    if (!sent) {
      setDraft(body);
      return;
    }
    const aiCall = aiQuestionFrom(body, aiUsernames);
    if (isServiceRoom) {
      // Customer service: tanpa tag langsung ditangani alur lobi ->
      // divisi; tag tetap bisa memanggil AI tertentu.
      if (aiCall) void askAi(aiCall.question, aiCall.tag);
      else void handleServiceMessage(body);
      return;
    }
    const play = playCommandFrom(body);
    if (play !== null && roomKind !== "dm") { void handlePlayCommand(play); return; }
    if (aiCall && roomKind === "dm") {
      setStatus("AI tidak dipakai di chat pribadi terenkripsi, agar isi chat tidak keluar ke penyedia AI.");
    } else if (aiCall) void askAi(aiCall.question, aiCall.tag);
  }

  async function sendDemoMessage(account: DemoAccount, forceAi = false) {
    const body = (demoDrafts[account.id] || "").trim();
    if (!body || !joinedRoom) return;
    const senderName = anonymous
      ? account.id === "akun-1"
        ? "Orang Asing 1"
        : "Orang Asing 2"
      : demoNames[account.id]?.trim() || account.name;
    setDemoDrafts((prev) => ({ ...prev, [account.id]: "" }));
    const reply = replyTo;
    setReplyTo(null);
    const sent = await postMessage(senderName, body, {
      sender_session: account.id,
      ...(reply ? { reply_to_id: reply.id, reply_to_sender: reply.sender_name, reply_to_body: reply.body.slice(0, 200) } : {}),
    });
    if (!sent) return;
    const play = playCommandFrom(body);
    if (play !== null && roomKind !== "dm") { void handlePlayCommand(play); return; }
    const aiCall = aiQuestionFrom(body, aiUsernames);
    if (isServiceRoom && !aiCall) void handleServiceMessage(body);
    else if (aiCall) void askAi(aiCall.question, aiCall.tag);
    else if (forceAi) void askAi(body);
  }

  // --- Pesan suara ---
  async function toggleRecording(senderName: string, senderSession = "") {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setStatus("Browser ini tidak mendukung rekam suara dari mikrofon.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordChunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        setRecording(false);
        const seconds = Math.max(1, Math.round((Date.now() - recordStartedRef.current) / 1000));
        setRecordSeconds(0);
        const blob = new Blob(recordChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (blob.size === 0) return;
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Gagal membaca rekaman suara."));
          reader.readAsDataURL(blob);
        }).catch(() => "");
        if (!dataUrl) {
          setStatus("Gagal membaca rekaman suara.");
          return;
        }
        if (dataUrl.length > MAX_VOICE_DATA_LENGTH) {
          setStatus(
            `Pesan suara terlalu besar untuk disimpan (maksimal sekitar ${MAX_VOICE_SECONDS} detik). Rekam yang lebih pendek.`,
          );
          return;
        }
        await postMessage(senderName, "🎤 Pesan suara", {
          sender_session: senderSession || undefined,
          kind: "voice",
          audio_data: dataUrl,
          audio_duration: seconds,
        });
      };
      recorderRef.current = recorder;
      recordStartedRef.current = Date.now();
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartedRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS) recorderRef.current?.stop();
      }, 500);
    } catch {
      setStatus("Izin mikrofon ditolak atau tidak tersedia, jadi pesan suara tidak bisa direkam.");
    }
  }

  async function sendPhoto(
    file: File | null,
    senderName: string,
    caption: string,
    senderSession = "",
    viewOnce = false,
  ) {
    if (!file || !joinedRoom) return;
    if (!settingsRef.current.photoSharingEnabled) {
      setStatus("Kirim foto sedang ditutup admin.");
      return;
    }
    setBusy(true);
    try {
      const imageData = await compressPhotoFile(file);
      await postMessage(
        senderName,
        caption.trim() || (viewOnce ? "📷 Foto sekali lihat" : "📷 Foto"),
        {
          sender_session: senderSession || undefined,
          kind: "photo",
          image_data: imageData,
          view_once: viewOnce && settingsRef.current.photoViewOnceEnabled,
        },
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Foto gagal terkirim.");
    } finally {
      setBusy(false);
    }
  }

  function toggleReaction(message: RoomMessage, emoji: string, viewerKey: string) {
    const reactions = { ...(message.reactions || {}) };
    const names = reactions[emoji] || [];
    reactions[emoji] = names.includes(viewerKey)
      ? names.filter((name) => name !== viewerKey)
      : [...names, viewerKey];
    if (reactions[emoji].length === 0) delete reactions[emoji];
    void updateMessage(message, { reactions });
  }

  // Hapus pesan sendiri (anonymous, bila diizinkan admin): baris pesan
  // dihapus untuk semua orang di room itu.
  async function deleteMessage(message: RoomMessage) {
    setActionMenu(null);
    if (!window.confirm("Hapus pesan ini untuk semua orang?")) return;
    setMessages((prev) => prev.filter((item) => item.id !== message.id));
    setAnonHistorySegments((prev) =>
      prev
        .map((segment) => ({
          ...segment,
          messages: segment.messages.filter((item) => item.id !== message.id),
        }))
        .filter((segment) => segment.messages.length > 0),
    );
    if (supabaseReady) {
      const supabase = getSupabase();
      const { error } = supabase
        ? await supabase.from("cs_room_messages").delete().eq("id", message.id)
        : { error: new Error("offline") };
      if (error) setStatus("Gagal menghapus pesan. Coba lagi.");
    } else {
      const all = loadDemoMessages(message.room_code, ttlMs).filter(
        (item) => item.id !== message.id,
      );
      storeDemoMessages(message.room_code, all);
      if (message.room_code === joinedRoom) setMessages(all);
    }
  }

  // Tarik pesan sendiri: isi diganti tanda ditarik, foto/suara dihapus.
  async function recallMessage(message: RoomMessage) {
    setActionMenu(null);
    if (!window.confirm("Tarik pesan ini? Isinya diganti tanda pesan ditarik.")) return;
    await updateMessage(message, {
      body: "Pesan ini ditarik",
      kind: "text",
      image_data: null,
      audio_data: null,
      recalled: true,
    });
  }

  // Buka foto sekali lihat: tampilkan, lalu hapus data fotonya dari
  // database agar hemat penyimpanan. Batas jujur: penerima tetap bisa
  // tangkapan layar saat foto tampil.
  async function openViewOnce(message: RoomMessage) {
    if (!message.image_data) return;
    setLightbox(message.image_data);
    await updateMessage(message, {
      image_data: null,
      viewed_at: new Date().toISOString(),
      body: "📷 Foto sekali lihat (sudah dilihat)",
    });
  }

  function backupChat() {
    if (!joinedRoom) return;
    const payload = {
      room: joinedRoom,
      kind: roomKind,
      title: roomTitle,
      exportedAt: new Date().toISOString(),
      note: "Backup riwayat chat Muse Chat Room. Suara dan foto disertakan sebagai data URL.",
      messages: [
        ...(anonymous
          ? anonHistorySegments.flatMap((segment) => segment.messages)
          : []),
        ...messages,
      ].map((message) => ({
        sender: message.sender_name,
        username: message.sender_username || "",
        body: decrypted[message.id]?.body || message.body,
        kind: message.kind || "text",
        audioData: decrypted[message.id]?.audio_data || message.audio_data || null,
        imageData: decrypted[message.id]?.image_data || message.image_data || null,
        audioDurationSeconds: message.audio_duration || 0,
        reactions: message.reactions || {},
        readBy: message.read_by || [],
        createdAt: message.created_at,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `backup-chat-${joinedRoom}-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setStatus("Backup terunduh.");
  }

  function exportChatTxt() {
    if (!joinedRoom) return;
    const all = [
      ...(anonymous ? anonHistorySegments.flatMap((segment) => segment.messages) : []),
      ...messages,
    ];
    const lines = [
      "Muse Chat - Export Chat",
      `Room: ${roomTitle || joinedRoom} (${joinedRoom})`,
      `Jenis: ${roomKind === "anon" ? "Anonymous" : roomKind === "dm" ? "Chat pribadi" : "Room grup"}`,
      `Diekspor: ${new Date().toLocaleString("id-ID")}`,
      `Jumlah pesan: ${all.length}`,
      "=".repeat(60), "",
    ];
    let lastDay = "";
    for (const m of all) {
      const day = dayLabel(m.created_at);
      if (day !== lastDay) { lines.push(`--- ${day} ---`, ""); lastDay = day; }
      const who = m.sender_username ? `${m.sender_name} (@${m.sender_username})` : m.sender_name;
      const body = decrypted[m.id]?.body || (isEncryptedValue(m.body) ? "[Pesan terenkripsi end-to-end]" : m.body);
      const kind = m.recalled ? "[Pesan ditarik]"
        : m.kind === "photo" ? `[Foto${m.view_once ? " sekali lihat" : ""}] ${body}`
        : m.kind === "voice" ? `[Pesan suara ${m.audio_duration || 0} detik]` : body;
      if (m.reply_to_sender) lines.push(`  ↩ Membalas ${m.reply_to_sender}: ${m.reply_to_body}`);
      lines.push(`[${timeLabel(m.created_at)}] ${who}: ${kind}`);
    }
    lines.push("", "=".repeat(60), "Developers: sgtadwii");
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `export-chat-${joinedRoom}-${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setStatus("Export chat TXT terunduh.");
  }

  function clearDemoRoom() {
    if (!joinedRoom) return;
    localStorage.removeItem(demoStorageKey(joinedRoom));
    setMessages([]);
  }

  async function copyRoomLink() {
    if (!roomLink) return;
    try {
      await navigator.clipboard.writeText(roomLink);
      setStatus("Link room disalin.");
    } catch {
      setStatus(`Salin link ini manual: ${roomLink}`);
    }
  }

  async function shareUsernameInAnon() {
    if (!profile.username) {
      setStatus("Buat profil dulu.");
      return;
    }
    await postMessage(joinedName, `Username saya @${profile.username}, tag saya untuk chat pribadi ya.`);
  }

  async function loadSenderInfo(username: string) {
    if (!username) return;
    if (!supabaseReady) {
      setSenderInfo({ username, displayName: username, country: "", lastSeen: null });
      return;
    }
    const supabase = getSupabase();
    if (!supabase) return;
    const { data } = await supabase
      .from("cs_profiles")
      .select("username, display_name, country_code, last_seen_at")
      .eq("username", username)
      .maybeSingle();
    setSenderInfo({
      username,
      displayName: data?.display_name || username,
      country: data?.country_code || "",
      lastSeen: data?.last_seen_at || null,
    });
  }

  function avatarFor(message: RoomMessage, isAi: boolean) {
    if (anonymous) {
      return (
        <span className="avatar room-avatar anon-avatar" aria-hidden="true">
          ?
        </span>
      );
    }
    const username = message.sender_username || "";
    const photo = username ? avatars[username] : "";
    if (photo) {
      // eslint-disable-next-line @next/next/no-img-element
      return <img className="avatar room-avatar avatar-photo" src={photo} alt="" />;
    }
    return (
      <span className="avatar room-avatar" style={{ background: colorFor(message.sender_name, aiName) }}>
        {isAi ? "AI" : initials(message.sender_name, aiName)}
      </span>
    );
  }

  function renderBody(body: string) {
    const parts = body.split(/(@[a-z0-9_]{3,24})/gi);
    return parts.map((part, index) => {
      const aiTags = ["@ai", "@muse", "@play", ...aiUsernames.map((u) => `@${u}`)];
      if (/^@[a-z0-9_]{3,24}$/i.test(part) && !aiTags.includes(part.toLowerCase())) {
        const username = part.slice(1).toLowerCase();
        return (
          <button
            key={index}
            type="button"
            className={username === profile.username ? "mention-link mention-me" : "mention-link"}
            title={`Chat pribadi dengan @${username}`}
            onClick={() => void startDm(username)}
          >
            {part}
          </button>
        );
      }
      if (aiTags.includes(part.toLowerCase())) {
        return <span key={index} className="mention-link mention-ai">{part}</span>;
      }
      return <span key={index}>{part}</span>;
    });
  }

  // Menu aksi pesan hanya muncul saat bubble ditahan lama (HP) atau
  // klik kanan / tahan (laptop). Tidak ada ikon yang selalu tampil di
  // samping bubble.
  function clearLongPress() {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }

  function bubbleLongPressProps(
    message: RoomMessage,
    mine: boolean,
    viewerName: string,
    viewerSession: string,
  ) {
    const open = () => setActionMenu({ message, mine, viewerName, viewerSession });
    const interactive = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      Boolean(
        target.closest(
          "button:not(.photo-thumb):not(.view-once-btn), audio, input, select, textarea, a",
        ),
      );
    return {
      onContextMenu: (event: ReactPointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        clearLongPress();
        open();
      },
      onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (interactive(event.target)) return;
        longPressFiredRef.current = false;
        longPressStartRef.current = { x: event.clientX, y: event.clientY };
        clearTimeout(longPressTimerRef.current || undefined);
        longPressTimerRef.current = setTimeout(() => {
          longPressFiredRef.current = true;
          open();
        }, 500);
      },
      onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
        const start = longPressStartRef.current;
        if (!start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) {
          clearLongPress();
        }
      },
      onPointerUp: clearLongPress,
      onPointerLeave: clearLongPress,
      onPointerCancel: clearLongPress,
      onClickCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
        if (longPressFiredRef.current) {
          event.preventDefault();
          event.stopPropagation();
          longPressFiredRef.current = false;
        }
      },
    };
  }

  function renderMessageList(
    list: RoomMessage[],
    viewerName: string,
    scrollKey: string,
    viewerSession: string,
    historyEntry?: AnonHistoryEntry,
  ) {
    let lastDay = "";
    return list.map((rawMessage) => {
            const plain = decrypted[rawMessage.id];
            const message: RoomMessage = plain
              ? { ...rawMessage, body: plain.body, image_data: plain.image_data, audio_data: plain.audio_data }
              : isEncryptedValue(rawMessage.body)
                ? { ...rawMessage, body: "🔐 Mendekripsi...", image_data: null, audio_data: null }
                : rawMessage;
            // Kanan = kita, kiri = lawan, ditentukan sesi pengirim
            // (nama bisa sama, terutama "Orang Asing" di anonymous).
            const mine = message.sender_session
              ? message.sender_session === viewerSession ||
                message.sender_session === historyEntry?.session
              : message.sender_name === viewerName;
            const isAi = isAiSender(message);
            const day = dayLabel(message.created_at);
            const showDay = day !== lastDay;
            lastDay = day;
            const readers = (message.read_by || []).filter((mark) =>
              mark.session && message.sender_session
                ? mark.session !== message.sender_session
                : mark.name !== message.sender_name,
            );
            const readTitle = readers.length
              ? `Dibaca oleh ${readers.map((mark) => `${mark.name} (${dateTimeLabel(mark.at)})`).join(", ")}`
              : "Belum dibaca";
            const reactionEntries = Object.entries(message.reactions || {}).filter(
              ([, names]) => names.length > 0,
            );
            return (
              <div key={`${scrollKey}-${message.id}`} id={`msg-${message.id}`} className={highlightId === message.id ? "tg-message-wrap msg-highlight" : "tg-message-wrap"}>
                {showDay ? (
                  <div className="tg-day-divider">
                    <span>{day}</span>
                  </div>
                ) : null}
                <div className={mine ? "room-row mine tg-row" : "room-row theirs tg-row"}>
                  {!mine ? (
                    anonymous ? avatarFor(message, isAi) : (
                      <button
                        type="button"
                        className="avatar-btn"
                        title="Info pengguna"
                        aria-label={`Info ${message.sender_name}`}
                        onClick={() => { setSenderInfo(null); setActionMenu({ message, mine, viewerName, viewerSession }); }}
                      >
                        {avatarFor(message, isAi)}
                      </button>
                    )
                  ) : null}
                  <div
                    className={mine ? "room-bubble mine tg-bubble" : isAi ? "room-bubble ai theirs tg-bubble" : "room-bubble theirs tg-bubble"}
                    {...bubbleLongPressProps(message, mine, viewerName, viewerSession)}
                  >
                    {!mine ? (
                      <strong>
                        {anonymous && !isAi ? "Orang Asing" : (
                          <button
                            type="button"
                            className="sender-name-btn"
                            title="Info pengguna"
                            onClick={() => { setSenderInfo(null); setActionMenu({ message, mine, viewerName, viewerSession }); }}
                          >
                            {message.sender_name}
                          </button>
                        )}
                        {!anonymous && badgeFor(message.sender_username) ? (
                          <UserBadge kind={badgeFor(message.sender_username)!} />
                        ) : isAi ? <UserBadge kind="ai" /> : null}
                      </strong>
                    ) : null}
                    {message.reply_to_sender ? (
                      <button type="button" className="reply-quote" onClick={() => {
                        const el = message.reply_to_id ? document.getElementById(`msg-${message.reply_to_id}`) : null;
                        if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); setHighlightId(message.reply_to_id || ""); setTimeout(() => setHighlightId(""), 1600); }
                      }}>
                        <strong>{message.reply_to_sender}</strong>
                        <span>{message.reply_to_body || "Pesan"}</span>
                      </button>
                    ) : null}
                    {message.recalled ? (
                      <p className="recalled-text">🚫 Pesan ini ditarik</p>
                    ) : message.kind === "photo" && message.view_once ? (
                      message.image_data && !mine ? (
                        <button
                          type="button"
                          className="view-once-btn"
                          onClick={() => void openViewOnce(message)}
                        >
                          👁 Foto sekali lihat
                          <small>Ketuk untuk lihat. Setelah dibuka, foto dihapus.</small>
                        </button>
                      ) : (
                        <p className="view-once-done">
                          👁 Foto sekali lihat{" "}
                          {message.viewed_at
                            ? `• sudah dilihat ${timeLabel(message.viewed_at)}`
                            : mine
                              ? "• belum dilihat"
                              : "• sudah tidak tersedia"}
                        </p>
                      )
                    ) : message.kind === "photo" && message.image_data ? (
                      <span className="photo-message">
                        <button
                          type="button"
                          className="photo-thumb"
                          aria-label="Lihat foto lebih besar"
                          onClick={() => setLightbox(message.image_data || "")}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={message.image_data} alt="Foto terkirim" loading="lazy" />
                        </button>
                        {message.body && message.body !== "📷 Foto" ? (
                          <p>{renderBody(message.body)}</p>
                        ) : null}
                      </span>
                    ) : message.kind === "voice" && message.audio_data ? (
                      <span className="voice-message">
                        <span aria-hidden="true">🎤</span>
                        <audio controls preload="metadata" src={message.audio_data} />
                        <small>{message.audio_duration || 0} dtk</small>
                      </span>
                    ) : (
                      <p>{renderBody(message.body)}</p>
                    )}
                    {reactionEntries.length > 0 ? (
                      <span className="reaction-row">
                        {reactionEntries.map(([emoji, names]) => (
                          <button
                            key={emoji}
                            type="button"
                            className={
                              names.includes(`${viewerName}|${viewerSession}`)
                                ? "reaction-chip mine"
                                : "reaction-chip"
                            }
                            title={names.map((name) => name.split("|")[0]).join(", ")}
                            onClick={() =>
                              toggleReaction(message, emoji, `${viewerName}|${viewerSession}`)
                            }
                          >
                            {emoji} {names.length}
                          </button>
                        ))}
                      </span>
                    ) : null}
                    <small className="tg-meta">
                      {timeLabel(message.created_at)}
                      {mine ? (
                        <span
                          className={readers.length > 0 ? "tg-ticks read" : "tg-ticks"}
                          title={readTitle}
                          aria-label={readTitle}
                        >
                          {readers.length > 0 ? "✓✓" : "✓"}
                        </span>
                      ) : null}
                    </small>
                    {mine && readers.length > 0 ? (
                      <small className="read-info" title={readTitle}>
                        Dibaca {dateTimeLabel(readers[readers.length - 1].at)}
                      </small>
                    ) : null}
                  </div>
                </div>
              </div>
            );
    });
  }

  function anonLeftSeparator(atMs: number) {
    return (
      <div className="tg-system-notice anon-left-separator" role="status">
        <span>
          Pengguna telah meninggalkan Anda • {dateTimeLabel(new Date(atMs).toISOString())}
        </span>
      </div>
    );
  }

  // Riwayat anonymous satu tampilan dengan chat sekarang: percakapan
  // lama di atas, dipisah penanda pengguna meninggalkan + tanggal jam.
  function renderAnonHistory(viewerName: string, scrollKey: string, viewerSession: string) {
    if (!anonymous || anonHistorySegments.length === 0) return null;
    return anonHistorySegments.map((segment) => (
      <div key={`anon-history-${segment.entry.code}`} className="anon-history-segment">
        {renderMessageList(
          segment.messages,
          viewerName,
          `${scrollKey}-history-${segment.entry.code}`,
          viewerSession,
          segment.entry,
        )}
        {anonLeftSeparator(segment.entry.leftAt || segment.entry.at)}
      </div>
    ));
  }

  function renderMessages(viewerName: string, scrollKey: string, viewerSession: string) {
    return (
      <div
        className="room-messages tg-messages"
        ref={(el) => {
          scrollRefs.current[scrollKey] = el;
        }}
      >
        {renderAnonHistory(viewerName, scrollKey, viewerSession)}
        {anonymous && anonNotice && messages.length <= 4 ? (
          <>
            <div className="tg-system-notice" role="status">
              <span>
                Pasangan ditemukan • online {flagEmoji(anonNotice.country)}{" "}
                {countryName(anonNotice.country)}
              </span>
            </div>
            {anonNotice.cross ? (
              <div className="tg-system-notice cross" role="status">
                <span>
                  {flagEmoji(profile.countryCode)} Lintas negara!{" "}
                  {countryName(profile.countryCode)} ↔ {countryName(anonNotice.country)}{" "}
                  {flagEmoji(anonNotice.country)}
                </span>
              </div>
            ) : null}
          </>
        ) : null}
        {messages.length === 0 && anonHistorySegments.length === 0 ? (
          <div className="room-empty">
            <strong>Belum ada pesan</strong>
            <p>{anonymous ? "Sapa pasanganmu. Nama & foto disembunyikan." : "Kirim pesan pertama."}</p>
          </div>
        ) : (
          renderMessageList(messages, viewerName, scrollKey, viewerSession)
        )}
        {anonymous && anonPartnerLeftAt ? anonLeftSeparator(anonPartnerLeftAt) : null}
        {typingNames.length > 0 ? (
          <div className="room-row theirs tg-row">
            <span className="avatar room-avatar" style={{ background: "#94a3b8" }}>
              …
            </span>
            <div className="room-bubble typing-bubble-wrap">
              <span className="typing-label">{typingNames.join(", ")} sedang mengetik</span>
              <span className="typing-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </div>
          </div>
        ) : null}
        {aiTyping ? (
          <div className="room-row theirs tg-row">
            <span className="avatar room-avatar" style={{ background: colorFor(aiName, aiName) }}>
              AI
            </span>
            <div className="room-bubble ai typing-bubble-wrap">
              <strong>{aiTypingName || aiName}<UserBadge kind="ai" /></strong>
              <span className="typing-dots" aria-label={`${aiTypingName || aiName} sedang mengetik`}>
                <i />
                <i />
                <i />
              </span>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  function composer(
    value: string,
    onChange: (value: string) => void,
    onSubmit: (event: FormEvent) => void,
    senderName: string,
    placeholder: string,
    senderSession = "",
    disabled = false,
  ) {
    const hasText = value.trim().length > 0;
    return (
      <div className="composer-wrap">
        {showEmoji && !disabled ? (
          <div className="emoji-picker" role="listbox" aria-label="Pilih emoji">
            {EMOJIS.map((emoji) => (
              <button key={emoji} type="button" onClick={() => onChange(`${value}${emoji}`)}>
                {emoji}
              </button>
            ))}
          </div>
        ) : null}
        {replyTo && !disabled ? (
          <div className="reply-bar">
            <span>↩ Membalas <strong>{replyTo.sender_name}</strong>: {(decrypted[replyTo.id]?.body || replyTo.body).slice(0, 80)}</span>
            <button type="button" aria-label="Batal balas" onClick={() => setReplyTo(null)}>✕</button>
          </div>
        ) : null}
        {(() => {
          const match = value.match(/@([a-z0-9_]*)$/i);
          if (!match || disabled || anonymous) return null;
          const q = match[1].toLowerCase();
          const candidates = [
            { username: "muse", name: `${aiName} (AI utama)` },
            { username: "ai", name: `${aiName} (AI utama)` },
            ...aiAccounts.map((a) => ({ username: a.username, name: `${a.name} (AI)` })),
            { username: "play", name: "Muse Bot musik" },
            ...online.filter((e) => e.username).map((e) => ({ username: e.username, name: e.name })),
            ...messages
              .filter((m) => m.sender_username && !aiUsernames.includes(m.sender_username))
              .map((m) => ({ username: m.sender_username || "", name: m.sender_name })),
          ].filter((c, i, arr) => c.username && c.username !== profile.username && c.username.startsWith(q) && arr.findIndex((x) => x.username === c.username) === i).slice(0, 8);
          if (!candidates.length) return null;
          return (
            <div className="mention-list" role="listbox" aria-label="Tag username">
              {candidates.map((c) => (
                <button key={c.username} type="button" onClick={() => onChange(value.replace(/@[a-z0-9_]*$/i, `@${c.username} `))}>
                  <strong>@{c.username}</strong><span>{c.name}</span>
                </button>
              ))}
            </div>
          );
        })()}
        <form className="wa-composer" onSubmit={onSubmit}>
          <div className="wa-input-pill">
            <button
              type="button"
              className="wa-icon-btn"
              aria-label="Emoji"
              disabled={disabled}
              onClick={() => setShowEmoji((prev) => !prev)}
            >
              😊
            </button>
            <input
              value={value}
              disabled={disabled}
              onChange={(event) => {
                onChange(event.target.value);
                notifyTyping();
              }}
              placeholder={placeholder}
              maxLength={1000}
              enterKeyHint="send"
            />
            {settings.photoSharingEnabled ? (
            <label
              className={disabled ? "wa-icon-btn disabled" : "wa-icon-btn"}
              aria-label="Kirim foto"
              title="Kirim foto"
            >
              📎
              <input
                type="file"
                accept="image/*"
                hidden
                disabled={disabled}
                onChange={(event) => {
                  const file = event.target.files?.[0] || null;
                  event.target.value = "";
                  if (!file) return;
                  if (settings.photoViewOnceEnabled) {
                    setPendingPhoto({
                      file,
                      senderName,
                      caption: value,
                      senderSession,
                      clearCaption: () => onChange(""),
                    });
                  } else {
                    void sendPhoto(file, senderName, value, senderSession).then(() =>
                      onChange(""),
                    );
                  }
                }}
              />
            </label>
            ) : null}
          </div>
          {hasText || !settings.voiceEnabled ? (
            <button
              type="submit"
              className="wa-send-btn"
              aria-label="Kirim"
              disabled={disabled || !hasText}
            >
              ➤
            </button>
          ) : (
            <button
              type="button"
              className={recording ? "wa-send-btn recording" : "wa-send-btn"}
              aria-label={recording ? "Berhenti merekam dan kirim suara" : "Rekam pesan suara"}
              title={
                recording
                  ? `Merekam ${recordSeconds} dtk, klik untuk kirim`
                  : `Rekam pesan suara (maks ${MAX_VOICE_SECONDS} dtk)`
              }
              disabled={disabled && !recording}
              onClick={() => void toggleRecording(senderName, senderSession)}
            >
              {recording ? `⏹${recordSeconds}` : "🎤"}
            </button>
          )}
        </form>
      </div>
    );
  }

  function profileForm() {
    return (
      <form onSubmit={handleSaveProfile} className="room-join-form profile-form">
        <div className="profile-head">
          {profileDraft.avatarData ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="avatar avatar-photo profile-photo" src={profileDraft.avatarData} alt="Foto profil" />
          ) : (
            <span className="avatar profile-photo" style={{ background: colorFor(profileDraft.displayName || "Akun") }}>
              {initials(profileDraft.displayName || "Akun")}
            </span>
          )}
          <label className="ghost-btn file-btn">
            Pilih foto profil
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => void handleAvatarChange(event.target.files?.[0] || null)}
            />
          </label>
          {profileDraft.avatarData ? (
            <button
              type="button"
              className="ghost-btn"
              onClick={() => setProfileDraft((prev) => ({ ...prev, avatarData: "" }))}
            >
              Hapus foto
            </button>
          ) : null}
        </div>
        <label>
          Username unik
          <input
            value={profileDraft.username}
            onChange={(event) =>
              setProfileDraft((prev) => ({ ...prev, username: cleanUsername(event.target.value) }))
            }
            placeholder="mis. dyxza"
            maxLength={24}
          />
        </label>
        <label>
          Nama tampilan
          <input
            value={profileDraft.displayName}
            onChange={(event) =>
              setProfileDraft((prev) => ({ ...prev, displayName: event.target.value }))
            }
            placeholder="Akun 1"
            maxLength={40}
          />
        </label>
        <label>
          Negara {flagEmoji(profileDraft.countryCode)}
          <select
            className="admin-select"
            value={profileDraft.countryCode}
            onChange={(event) =>
              setProfileDraft((prev) => ({ ...prev, countryCode: event.target.value }))
            }
          >
            {COUNTRIES.map((country) => (
              <option key={country.code} value={country.code}>
                {flagEmoji(country.code)} {country.name}
              </option>
            ))}
          </select>
          <span className="hint">Hanya negara, bukan lokasi presisi.</span>
        </label>
        <label>
          Kata sandi akun {profileHasPassword ? "(sudah aktif 🔐)" : "(opsional, untuk melindungi @username)"}
          <input
            type="password"
            value={profileCurrentPassword}
            onChange={(event) => setProfileCurrentPassword(event.target.value)}
            placeholder={
              profileHasPassword
                ? "Kata sandi saat ini (wajib bila ganti kata sandi)"
                : "Kata sandi saat ini (bila masuk sebagai username terdaftar)"
            }
            autoComplete="current-password"
            maxLength={128}
          />
          <input
            type="password"
            value={profileNewPassword}
            onChange={(event) => setProfileNewPassword(event.target.value)}
            placeholder={profileHasPassword ? "Kata sandi baru (kosongkan bila tidak ganti)" : "Buat kata sandi baru, min. 6 karakter"}
            autoComplete="new-password"
            maxLength={128}
          />
          <span className="hint">
            Tersimpan ter-hash di database, bukan teks biasa. Dengan kata sandi,
            @username kamu bisa dipakai lagi di browser/HP lain dan tidak bisa
            diklaim orang lain. Lupa kata sandi? Minta admin meresetnya.
          </span>
        </label>
        <button type="submit" className="primary-btn" disabled={busy}>
          Simpan profil
        </button>
        <p className="hint">Foto & @username tampil di room dan chat pribadi, disembunyikan di anonymous. @username tidak tampil di bubble pesan; tahan/klik pesan untuk info pengguna dan chat pribadi.</p>
      </form>
    );
  }

  const chatStatus = typingNames.length
    ? `${typingNames.join(", ")} mengetik...`
    : anonymous
      ? othersOnline > 0
        ? `online${anonPartnerCountry ? ` • ${flagEmoji(anonPartnerCountry)} ${countryName(anonPartnerCountry)}` : ""}`
        : "offline"
      : roomKind === "dm"
        ? othersOnline > 0
          ? "online"
          : "offline"
        : `${othersOnline + 1} online`;

  const themeButton = (
    <button
      type="button"
      className="wa-head-btn"
      aria-label={theme === "dark" ? "Mode terang" : "Mode gelap"}
      title={theme === "dark" ? "Mode terang" : "Mode gelap"}
      onClick={toggleTheme}
    >
      {theme === "dark" ? "☀️" : "🌙"}
    </button>
  );

  const lockPanel = lockPanelOpen && roomKind === "room" ? (
    <div className="wa-lock-panel">
      <strong>{roomLocked ? "🔒 Room terkunci" : "🔓 Kunci room ini"}</strong>
      {roomLocked ? (
        <input
          type="password"
          value={lockCurrent}
          onChange={(event) => setLockCurrent(event.target.value)}
          placeholder="Kata sandi saat ini"
          maxLength={64}
        />
      ) : null}
      <input
        type="password"
        value={lockNew}
        onChange={(event) => setLockNew(event.target.value)}
        placeholder={roomLocked ? "Kata sandi baru" : "Buat kata sandi room (min. 4)"}
        maxLength={64}
      />
      <div className="wa-lock-actions">
        <button type="button" className="primary-btn" disabled={busy} onClick={() => void applyLockSetting(false)}>
          {roomLocked ? "Ganti kata sandi" : "Kunci room"}
        </button>
        {roomLocked ? (
          <button type="button" className="ghost-btn danger-btn" disabled={busy} onClick={() => void applyLockSetting(true)}>
            Hapus kunci
          </button>
        ) : null}
        <button type="button" className="ghost-btn" onClick={() => setLockPanelOpen(false)}>
          Batal
        </button>
      </div>
      <p className="hint">Penghalang masuk lewat aplikasi, bukan enkripsi end-to-end.</p>
    </div>
  ) : null;

  const chatMenu = menuOpen ? (
    <div className="wa-menu" role="menu">
      {supabaseReady && !anonymous ? (
        <button type="button" onClick={() => { setOnlineOpen((prev) => !prev); setMenuOpen(false); }}>
          👥 Online ({online.length})
        </button>
      ) : null}
      {roomKind === "room" ? (
        <button type="button" onClick={() => { setMenuOpen(false); void copyRoomLink(); }}>
          🔗 Salin link room
        </button>
      ) : null}
      {roomKind === "room" ? (
        <button type="button" onClick={() => { setMenuOpen(false); setLockPanelOpen(true); }}>
          {roomLocked ? "🔒 Atur kunci room" : "🔓 Kunci room"}
        </button>
      ) : null}
      {anonymous ? (
        <button type="button" onClick={() => { setMenuOpen(false); void shareUsernameInAnon(); }}>
          🏷️ Bagikan @username saya
        </button>
      ) : null}
      {anonymous ? (
        <button type="button" onClick={() => { setMenuOpen(false); void skipAnonymous(); }}>
          ⏭️ Cari pasangan lain
        </button>
      ) : null}
      {isServiceRoom ? (
        <button type="button" onClick={() => { setMenuOpen(false); void restartServiceDesk(); }}>
          🔄 Mulai layanan baru (kembali ke lobi)
        </button>
      ) : null}
      <button type="button" onClick={() => { setMenuOpen(false); backupChat(); }}>
        ⬇ Backup chat (JSON)
      </button>
      <button type="button" onClick={() => { setMenuOpen(false); exportChatTxt(); }}>
        📄 Export chat (TXT)
      </button>
      <button type="button" onClick={() => { setMenuOpen(false); void enableNotifications(); }}>
        🔔 {notifPermission === "granted" ? "Notifikasi aktif" : "Aktifkan notifikasi"}
      </button>
      {!supabaseReady ? (
        <button type="button" onClick={() => { setMenuOpen(false); clearDemoRoom(); }}>
          🧹 Bersihkan pesan
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => {
          setMenuOpen(false);
          if (anonymous) void stopAnonymous();
          else leaveRoom();
        }}
      >
        🚪 {anonymous ? "Berhenti" : "Keluar room"}
      </button>
    </div>
  ) : null;

  const onlinePanel = onlineOpen && supabaseReady && !anonymous ? (
    <div className="wa-online-panel">
      <strong>Online sekarang</strong>
      <ul className="online-list">
        {(online.length > 0
          ? online
          : [{ name: joinedName, username: profile.username, country: profile.countryCode, anonymous }]
        ).map((entry, index) => (
          <li key={`${entry.name}-${entry.username}-${index}`}>
            <span className="avatar room-avatar small" style={{ background: colorFor(entry.name) }}>
              {initials(entry.name)}
            </span>
            <span className="online-name">
              {entry.name}
              {badgeFor(entry.username) ? <UserBadge kind={badgeFor(entry.username)!} /> : null}
              {entry.name === joinedName ? " (kamu)" : ""} {flagEmoji(entry.country)}
              {entry.username ? <span className="username-tag">@{entry.username}</span> : null}
            </span>
            {entry.username && entry.username !== profile.username ? (
              <button
                type="button"
                className="mini-btn"
                title={`Chat pribadi dengan @${entry.username}`}
                onClick={() => void startDm(entry.username)}
              >
                💬
              </button>
            ) : null}
            <span className="dot-online" aria-hidden="true" />
          </li>
        ))}
      </ul>
    </div>
  ) : null;

  function homeRow(
    icon: string,
    title: string,
    subtitle: string,
    onClick: () => void,
    active = false,
  ) {
    return (
      <button type="button" className={active ? "wa-row active" : "wa-row"} onClick={onClick}>
        <span className="wa-row-icon" aria-hidden="true">{icon}</span>
        <span className="wa-row-text">
          <strong>{title}</strong>
          <small>{subtitle}</small>
        </span>
        <span className="wa-row-chevron" aria-hidden="true">›</span>
      </button>
    );
  }

  return (
    <main className={joinedRoom ? "wa-shell in-chat" : "wa-shell"}>
      {status ? (
        <div className="center-popup-backdrop" onClick={() => setStatus("")}>
          <div className="center-popup" role="status" onClick={(event) => event.stopPropagation()}>
            <p>{status}</p>
            <button type="button" className="primary-btn" onClick={() => setStatus("")}>Oke</button>
          </div>
        </div>
      ) : null}

      {!joinedRoom && anonWaiting ? (
        <section className="wa-chat wa-anon-waiting">
          <header className="wa-chat-head">
            <button
              type="button"
              className="wa-head-btn"
              aria-label="Kembali"
              onClick={() => void stopAnonymous()}
            >
              ←
            </button>
            <span className="avatar room-avatar anon-avatar">?</span>
            <div className="wa-chat-title">
              <h2>Orang Asing</h2>
              <p>mencari pasangan...</p>
            </div>
            {themeButton}
          </header>
          <div
            className="room-messages tg-messages"
            ref={(el) => {
              scrollRefs.current["anon-waiting"] = el;
            }}
          >
            {renderAnonHistory("Orang Asing", "anon-waiting", anonSessionRef.current)}
            <div className="tg-system-notice" role="status">
              <span>
                🔍 Mencari pasangan online...
                {anonOnlineCount !== null ? ` 🟢 ${anonOnlineCount} online sekarang` : ""}
              </span>
            </div>
            {anonHistorySegments.length === 0 ? (
              <div className="room-empty">
                <strong>Menunggu pasangan</strong>
                <p>Nama & foto disembunyikan. Tetap di halaman ini, pasangan muncul otomatis.</p>
              </div>
            ) : null}
            <div className="anon-waiting-actions">
              <button type="button" className="ghost-btn" onClick={() => void stopAnonymous()}>
                Batal mencari
              </button>
            </div>
          </div>
          {composer("", () => undefined, (event) => event.preventDefault(), "Orang Asing", "Menunggu pasangan...", "", true)}
        </section>
      ) : !joinedRoom ? (
        <div className="wa-home">
          <section className="wa-home-main">
            <header className="wa-appbar">
              {profile.avatarData ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="avatar avatar-photo" src={profile.avatarData} alt="" />
              ) : (
                <span className="avatar" style={{ background: colorFor(myDisplayName) }}>
                  {initials(myDisplayName)}
                </span>
              )}
              <div className="wa-appbar-title">
                <h1>Muse Chat</h1>
                <p>
                  {profile.username ? (
                    <>
                      @{profile.username}
                      {badgeFor(profile.username) ? <UserBadge kind={badgeFor(profile.username)!} /> : null}{" "}
                      {flagEmoji(profile.countryCode)}
                    </>
                  ) : (
                    "Atur profilmu"
                  )}
                </p>
              </div>
              {themeButton}
            </header>

            <p className="wa-intro">
              Aplikasi chat room, anonymous, dan chat pribadi. Pesan hilang
              setelah {ttlLabel(settings.messageTtlHours)}.
            </p>
            {settings.announcement ? (
              <p className="wa-announcement">📢 {settings.announcement}</p>
            ) : null}

            <nav className="wa-list" aria-label="Menu chat">
              {homeRow(
                "🛡️",
                DEFAULT_ROOM_TITLE,
                "Baru di sini? Ngobrol bareng admin, tanpa kode",
                () => void joinDefaultRoom(),
              )}
              {homeRow(
                "🛎️",
                SERVICE_ROOM_TITLE,
                officeLayout && !officeLayout.serviceDesk.enabled
                  ? "Sedang ditutup admin"
                  : "Chat langsung dengan AI tanpa tag, diteruskan ke divisi terkait",
                () => void joinServiceDesk(),
              )}
              {recentRooms
                .filter((room) => room.code !== DEFAULT_ROOM_CODE && !room.code.startsWith(SERVICE_ROOM_PREFIX))
                .map((room) => (
                <div key={room.code}>
                  {homeRow(
                    room.locked ? "🔒" : "#",
                    `Room ${room.code}`,
                    room.locked ? "Terkunci • ketuk untuk masuk" : "Ketuk untuk masuk lagi",
                    () => void joinRecentRoom(room.code),
                  )}
                </div>
                ))}
              {homeRow("💬", "Room chat", "Kode sama = room sama", () =>
                setHomePanel(homePanel === "room" ? "" : "room"),
                homePanel === "room",
              )}
              {anonState === "searching" ? (
                <div className="wa-row searching-row">
                  <span className="wa-row-icon search-pulse" aria-hidden="true">🔍</span>
                  <span className="wa-row-text">
                    <strong>Mencari pasangan...</strong>
                    <small>
                      {anonOnlineCount !== null
                        ? `🟢 ${anonOnlineCount} online sekarang`
                        : "Anonymous acak"}
                    </small>
                  </span>
                  <button type="button" className="ghost-btn" onClick={() => void stopAnonymous()}>
                    Batal
                  </button>
                </div>
              ) : (
                homeRow(
                  "🎭",
                  "Chat anonymous",
                  !settings.anonymousEnabled
                    ? "Sedang ditutup admin"
                    : anonOnlineCount !== null
                      ? `🟢 ${anonOnlineCount} online sekarang • pasangan acak`
                      : "Pasangan acak, tanpa nama & foto",
                  () => void startAnonymous(),
                )
              )}
              {homeRow("✉️", "Chat pribadi", "Pakai @username teman", () =>
                setHomePanel(homePanel === "dm" ? "" : "dm"),
                homePanel === "dm",
              )}
              {homeRow("👤", "Profil", profile.username ? `@${profile.username}` : "Username, foto, negara", () =>
                setHomePanel(homePanel === "profile" ? "" : "profile"),
                homePanel === "profile",
              )}
              {homeRow("🔔", "Notifikasi", notifPermission === "granted" ? "Aktif, pesan masuk muncul & berbunyi" : "Aktifkan agar pesan masuk muncul & berbunyi", () => void enableNotifications())}
              {homeRow("🏢", "Kantor AI 3D", "Lihat AI agent bekerja per divisi", () => {
                window.location.href = `${BASE_PATH}/kantor`;
              })}
            </nav>

            {homePanel === "room" ? (
              <section className="wa-panel">
                <form onSubmit={joinRoom} className="room-join-form">
                  <label>
                    Nama
                    <input
                      value={accountName}
                      onChange={(event) => setAccountName(event.target.value)}
                      placeholder="Akun 1"
                      maxLength={40}
                    />
                  </label>
                  <label>
                    Kode room
                    <span className="room-code-row">
                      <input
                        value={roomCode}
                        onChange={(event) => setRoomCode(cleanRoomCode(event.target.value))}
                        placeholder="mis. KELAS12"
                        maxLength={24}
                      />
                      <button type="button" className="ghost-btn" onClick={() => setRoomCode(makeRoomCode())}>
                        Acak
                      </button>
                    </span>
                  </label>
                  <label>
                    Kata sandi room <span className="hint">(bila terkunci)</span>
                    <input
                      type="password"
                      value={roomPassword}
                      onChange={(event) => setRoomPassword(event.target.value)}
                      placeholder="Kosongkan bila tidak terkunci"
                      maxLength={64}
                    />
                    <span className="hint">Room baru + kata sandi = room terkunci.</span>
                  </label>
                  <button type="submit" className="primary-btn room-join-btn" disabled={busy}>
                    {busy ? "Masuk..." : "Masuk room"}
                  </button>
                </form>
              </section>
            ) : null}

            {homePanel === "dm" ? (
              <section className="wa-panel">
                <form
                  className="room-code-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void startDm(friendTag);
                  }}
                >
                  <input
                    className="friend-input"
                    value={friendTag}
                    onChange={(event) => setFriendTag(event.target.value)}
                    placeholder="@username teman"
                    maxLength={25}
                  />
                  <button type="submit" className="primary-btn" disabled={busy}>
                    Chat
                  </button>
                </form>
              </section>
            ) : null}

            {homePanel === "profile" ? (
              <section className="wa-panel">{profileForm()}</section>
            ) : null}

            <footer className="wa-foot">
              <p>🔐 Chat pribadi terenkripsi end-to-end. Room grup & anonymous bisa dilihat admin untuk moderasi.</p>
              <p>🔒 Pesan hilang setelah {ttlLabel(settings.messageTtlHours)}. Backup sebelum hilang.</p>
              <p className="wa-credit">Developers: sgtadwii</p>
            </footer>
          </section>

          <aside className="wa-welcome">
            <div className="wa-welcome-mark" aria-hidden="true">💬</div>
            <h2>Muse Chat</h2>
            <p>
              Aplikasi chat room, anonymous, dan chat pribadi. Pesan hilang
              setelah {ttlLabel(settings.messageTtlHours)}.
            </p>
            <p>Pilih menu di samping untuk mulai.</p>
            <p className="wa-credit">Developers: sgtadwii</p>
          </aside>
        </div>
      ) : supabaseReady ? (
        <section className="wa-chat">
          <header className="wa-chat-head">
            <button type="button" className="wa-head-btn" aria-label="Kembali" onClick={leaveRoom}>
              ←
            </button>
            {anonymous ? (
              <span className="avatar room-avatar anon-avatar">?</span>
            ) : roomKind === "dm" ? (
              <span className="avatar room-avatar" style={{ background: colorFor(roomTitle) }}>
                {initials(roomTitle.replace("Chat pribadi dengan @", ""))}
              </span>
            ) : (
              <span className="avatar room-avatar" style={{ background: colorFor(joinedRoom) }}>
                {roomLocked ? "🔒" : "#"}
              </span>
            )}
            <div className="wa-chat-title">
              <h2>
                {anonymous ? "Orang Asing" : roomTitle || `Room ${joinedRoom}`}
                {roomLocked ? " 🔒" : ""}
              </h2>
              <p>{chatStatus}</p>
            </div>
            {themeButton}
            <button
              type="button"
              className="wa-head-btn"
              aria-label="Menu"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              ⋮
            </button>
            {chatMenu}
          </header>
          {lockPanel}
          {onlinePanel}
          {anonymous && presenceReady && othersOnline === 0 ? (
            <div className="anon-find-bar">
              <span>Tidak ada pasangan online.</span>
              <button type="button" className="primary-btn" onClick={() => void skipAnonymous()}>
                🔍 Cari pasangan
              </button>
            </div>
          ) : null}
          {roomKind === "dm" ? (
            <div className="encryption-banner" role="status">
              {dmPeerPublicKey
                ? "🔐 Chat pribadi terenkripsi end-to-end. Hanya kamu dan lawanmu yang bisa membaca; admin tidak bisa."
                : "⚠️ Lawan belum punya kunci enkripsi. Minta dia membuka aplikasi dan menyimpan profil dulu. Pesan belum bisa dikirim."}
            </div>
          ) : isServiceRoom ? (
            <div className="encryption-banner muted" role="status">
              {csDivision
                ? `🛎️ Ditangani divisi ${csDivision.divisionIcon} ${csDivision.divisionName} • ${csDivision.agentName} @${csDivision.agentUsername}. Tulis saja tanpa tag; pertanyaan divisi lain akan diteruskan otomatis.`
                : "🛎️ Terhubung ke AI lobi. Ceritakan kebutuhanmu tanpa tag, nanti diteruskan ke divisi terkait."}
            </div>
          ) : roomKind === "room" ? (
            <div className="encryption-banner muted" role="status">
              Room grup tidak terenkripsi end-to-end, admin bisa melihat untuk moderasi.
            </div>
          ) : anonymous ? (
            <div className="encryption-banner muted" role="status">
              Chat anonymous tidak terenkripsi end-to-end, admin bisa melihat untuk moderasi.
            </div>
          ) : null}
          {renderMessages(joinedName, "supabase", anonSessionRef.current)}
          {composer(
            draft,
            setDraft,
            sendMessage,
            joinedName,
            canSend
              ? isServiceRoom ? "Tulis kebutuhanmu, tanpa tag…" : "Ketik pesan"
              : roomKind === "dm" && !dmPeerPublicKey
                ? "Menunggu kunci enkripsi lawan"
                : anonymous
                  ? "Pasangan sudah keluar"
                  : "Lawan sedang offline",
            anonSessionRef.current,
            !canSend,
          )}
        </section>
      ) : (
        <section className="wa-chat wa-demo">
          <header className="wa-chat-head">
            <button type="button" className="wa-head-btn" aria-label="Kembali" onClick={leaveRoom}>
              ←
            </button>
            <span className="avatar room-avatar" style={{ background: colorFor(joinedRoom) }}>
              {anonymous ? "?" : roomLocked ? "🔒" : "#"}
            </span>
            <div className="wa-chat-title">
              <h2>
                {anonymous ? "Chat Anonymous" : roomTitle || `Room ${joinedRoom}`}
                {roomLocked ? " 🔒" : ""}
              </h2>
              <p>2 online</p>
            </div>
            {themeButton}
            <button
              type="button"
              className="wa-head-btn"
              aria-label="Menu"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              ⋮
            </button>
            {chatMenu}
          </header>
          {lockPanel}
          <div className="room-demo-grid">
            {DEMO_ACCOUNTS.map((account) => {
              const viewerName = anonymous
                ? account.id === "akun-1"
                  ? "Orang Asing 1"
                  : "Orang Asing 2"
                : demoNames[account.id]?.trim() || account.name;
              return (
                <article key={account.id} className="room-panel wa-demo-panel">
                  <div className="room-account-head">
                    {anonymous ? (
                      <span className="avatar room-avatar anon-avatar">?</span>
                    ) : (
                      <span className="avatar room-avatar" style={{ background: account.color }}>
                        {initials(viewerName)}
                      </span>
                    )}
                    {anonymous ? (
                      <strong className="anon-label">
                        {viewerName} {flagEmoji(profile.countryCode)}
                      </strong>
                    ) : (
                      <label>
                        Nama akun
                        <input
                          value={demoNames[account.id]}
                          onChange={(event) =>
                            setDemoNames((prev) => ({ ...prev, [account.id]: event.target.value }))
                          }
                          maxLength={40}
                        />
                      </label>
                    )}
                    <span className="room-online">● Online</span>
                  </div>
                  {renderMessages(viewerName, account.id, account.id)}
                  {composer(
                    demoDrafts[account.id],
                    (value) => setDemoDrafts((prev) => ({ ...prev, [account.id]: value })),
                    (event) => {
                      event.preventDefault();
                      void sendDemoMessage(account);
                    },
                    viewerName,
                    "Ketik pesan",
                    account.id,
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {actionMenu ? (
        <div
          className="wa-popup-backdrop msg-menu-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Aksi pesan"
          onClick={() => setActionMenu(null)}
        >
          <div className="msg-menu" onClick={(event) => event.stopPropagation()}>
            {!anonymous ? (
              <div className="msg-menu-sender">
                {avatarFor(actionMenu.message, isAiSender(actionMenu.message))}
                <div>
                  <strong>
                    {actionMenu.message.sender_name}
                    {badgeFor(actionMenu.message.sender_username) ? (
                      <UserBadge kind={badgeFor(actionMenu.message.sender_username)!} />
                    ) : isAiSender(actionMenu.message) ? <UserBadge kind="ai" /> : null}
                  </strong>
                  <span>
                    {actionMenu.message.sender_username
                      ? `@${actionMenu.message.sender_username}`
                      : "tanpa username"}
                    {isAiSender(actionMenu.message)
                      ? " • AI, tag @username-nya untuk bertanya"
                      : ""}
                  </span>
                  {senderInfo && senderInfo.username === actionMenu.message.sender_username ? (
                    <span>
                      {senderInfo.displayName}
                      {senderInfo.country ? ` • ${flagEmoji(senderInfo.country)} ${countryName(senderInfo.country)}` : ""}
                      {senderInfo.lastSeen
                        ? ` • terakhir aktif ${dateTimeLabel(senderInfo.lastSeen)}`
                        : ""}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
            <p className="msg-menu-preview">
              {actionMenu.message.recalled
                ? "🚫 Pesan ini ditarik"
                : actionMenu.message.kind === "photo"
                  ? decrypted[actionMenu.message.id]?.body || "📷 Foto"
                  : actionMenu.message.kind === "voice"
                    ? "🎤 Pesan suara"
                    : decrypted[actionMenu.message.id]?.body ||
                      (isEncryptedValue(actionMenu.message.body)
                        ? "🔐 Pesan terenkripsi"
                        : actionMenu.message.body)}
            </p>
            <div className="msg-menu-reactions" aria-label="Reaksi emoji">
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Reaksi ${emoji}`}
                  onClick={() => {
                    toggleReaction(
                      actionMenu.message,
                      emoji,
                      `${actionMenu.viewerName}|${actionMenu.viewerSession}`,
                    );
                    setActionMenu(null);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="msg-menu-info">
              <span>
                Terkirim {dateTimeLabel(actionMenu.message.created_at)}
              </span>
              {actionMenu.mine ? (
                <span>
                  {(actionMenu.message.read_by || []).filter(
                    (mark) =>
                      !actionMenu.message.sender_session ||
                      mark.session !== actionMenu.message.sender_session,
                  ).length > 0
                    ? `Dibaca ${dateTimeLabel(
                        (actionMenu.message.read_by || [])[
                          (actionMenu.message.read_by || []).length - 1
                        ].at,
                      )}`
                    : "Belum dibaca"}
                </span>
              ) : null}
            </div>
            <div className="msg-menu-actions">
              {!anonymous && actionMenu.message.sender_username && !isAiSender(actionMenu.message) ? (
                <button
                  type="button"
                  onClick={() => void loadSenderInfo(actionMenu.message.sender_username || "")}
                >
                  👤 Info pengguna
                </button>
              ) : null}
              {!anonymous && !actionMenu.mine && roomKind !== "dm" &&
              actionMenu.message.sender_username &&
              actionMenu.message.sender_username !== profile.username &&
              !isAiSender(actionMenu.message) ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenu.message.sender_username || "";
                    setActionMenu(null);
                    void startDm(target);
                  }}
                >
                  💬 Chat pribadi @{actionMenu.message.sender_username}
                </button>
              ) : null}
              <button type="button" onClick={() => { setReplyTo(actionMenu.message); setActionMenu(null); }}>
                ↩ Balas pesan
              </button>
              {actionMenu.mine &&
              !actionMenu.message.recalled &&
              ((anonymous && settings.anonAllowRecall) ||
                (roomKind === "room" && settings.groupAllowRecall) ||
                roomKind === "dm") ? (
                <button
                  type="button"
                  onClick={() => void recallMessage(actionMenu.message)}
                >
                  ↩ Tarik pesan
                </button>
              ) : null}
              {actionMenu.mine &&
              ((anonymous && settings.anonAllowDelete) ||
                (roomKind === "room" && settings.groupAllowDelete) ||
                roomKind === "dm") ? (
                <button
                  type="button"
                  className="danger"
                  onClick={() => void deleteMessage(actionMenu.message)}
                >
                  🗑 Hapus pesan
                </button>
              ) : null}
              <button type="button" onClick={() => setActionMenu(null)}>
                Batal
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {peerLeftPopup && joinedRoom && supabaseReady && roomKind !== "room" ? (
        <div className="wa-popup-backdrop" role="alertdialog" aria-modal="true" aria-label="Lawan keluar">
          <div className="wa-popup">
            <div className="wa-popup-icon" aria-hidden="true">👋</div>
            <h2>{anonymous ? "Pasangan keluar" : "Lawan keluar"}</h2>
            <p>
              {anonymous
                ? settings.anonStayAfterPartnerLeaves
                  ? "Pasanganmu sudah keluar. Kamu bisa tetap di sini untuk membaca ulang chat, atau cari pasangan baru."
                  : "Pasanganmu sudah keluar dari room, jadi chat tidak bisa dilanjutkan."
                : "Lawanmu sedang offline, jadi pesan belum bisa dikirim."}
            </p>
            <div className="wa-popup-actions">
              {anonymous ? (
                <>
                  {settings.anonStayAfterPartnerLeaves ? (
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => {
                        // Tetap di room untuk membaca ulang; find tersedia
                        // di dalam room tanpa keluar halaman.
                        hadPeerRef.current = false;
                        setPeerLeftPopup(false);
                      }}
                    >
                      Tetap baca chat
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={settings.anonStayAfterPartnerLeaves ? "ghost-btn" : "primary-btn"}
                    onClick={() => void skipAnonymous()}
                  >
                    Cari pasangan baru
                  </button>
                  <button type="button" className="ghost-btn" onClick={() => void stopAnonymous()}>
                    Kembali
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      // Tetap di chat: kotak ketik aktif lagi otomatis
                      // begitu lawan online lagi.
                      hadPeerRef.current = false;
                      setPeerLeftPopup(false);
                    }}
                  >
                    Tunggu di sini
                  </button>
                  <button type="button" className="ghost-btn" onClick={leaveRoom}>
                    Kembali
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {pendingPhoto ? (
        <div className="wa-popup-backdrop" role="alertdialog" aria-modal="true" aria-label="Pilih jenis foto">
          <div className="wa-popup">
            <div className="wa-popup-icon" aria-hidden="true">📷</div>
            <h2>Kirim foto</h2>
            <p>
              Foto biasa tersimpan di chat. Foto sekali lihat dihapus dari
              database setelah penerima membukanya, jadi lebih hemat.
            </p>
            <div className="wa-popup-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  const pending = pendingPhoto;
                  setPendingPhoto(null);
                  void sendPhoto(
                    pending.file,
                    pending.senderName,
                    pending.caption,
                    pending.senderSession,
                    false,
                  ).then(() => pending.clearCaption());
                }}
              >
                Foto biasa
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  const pending = pendingPhoto;
                  setPendingPhoto(null);
                  void sendPhoto(
                    pending.file,
                    pending.senderName,
                    pending.caption,
                    pending.senderSession,
                    true,
                  ).then(() => pending.clearCaption());
                }}
              >
                👁 Sekali lihat
              </button>
              <button type="button" className="ghost-btn" onClick={() => setPendingPhoto(null)}>
                Batal
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {lightbox ? (
        <div className="wa-lightbox" role="dialog" aria-label="Foto" onClick={() => setLightbox("")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Foto terkirim" />
          <span className="wa-lightbox-close" aria-hidden="true">✕</span>
        </div>
      ) : null}
    </main>
  );
}
