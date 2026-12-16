"use client";

import Link from "next/link";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  AI_ACCOUNTS_STORAGE_KEY,
  DEFAULT_AI_NAME,
  activeAiAccount,
  callAiFromBrowser,
  loadAiAccounts,
  type AiAccount,
} from "@/lib/ai-config";
import {
  COUNTRIES,
  cleanUsername,
  countryName,
  flagEmoji,
  loadProfile,
  resizeAvatarFile,
  saveProfile,
  type UserProfile,
} from "@/lib/profile";

// Muse Chat Room: room chat real-time + AI agent + chat anonymous acak +
// chat pribadi @username, dengan gaya Telegram (animasi pesan, centang
// terkirim/dibaca + waktu dibaca, indikator mengetik, reaksi emoji,
// pesan suara).
//
// Mode Supabase (env NEXT_PUBLIC_SUPABASE_* terisi): chat antar perangkat
// lewat cs_rooms + cs_room_messages, profil di cs_profiles, pencocokan
// anonymous lewat cs_anon_queue, presence untuk daftar online/mengetik.
// Mode demo lokal (env kosong): dua panel akun di browser yang sama,
// pesan di localStorage, sinkron antar-tab. Anonymous demo memakai dua
// panel yang sama sebagai dua orang asing tanpa foto profil.
//
// Pesan berumur lebih dari 12 jam dibersihkan dari sisi klien setiap ada
// pengguna membuka room (tombol Backup mengunduh riwayat sebelum hilang).
// Pembersihan server sesungguhnya butuh pg_cron, contohnya ada di
// supabase/schema.sql.
//
// AI agent dipanggil dengan "@ai ..." atau tombol Tanya AI. Nama AI + API
// key multi akun diatur admin di /admin (localStorage browser admin);
// pemakaian token hanya tampil di /admin. Cadangan env server /api/ai.
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const MESSAGE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_VOICE_SECONDS = 60;
const MAX_VOICE_DATA_LENGTH = 950_000;
const EMOJIS = ["😀", "😂", "🥰", "😎", "🤔", "👍", "👏", "🙏", "🔥", "❤️", "🎉", "😢", "😮", "👋", "💯", "✨"];
const REACTION_EMOJIS = ["❤️", "👍", "😂", "😮", "😢", "🔥"];

type ReadMark = { name: string; at: string };

type RoomMessage = {
  id: string;
  room_code: string;
  sender_name: string;
  sender_username?: string;
  body: string;
  kind?: "text" | "voice";
  audio_data?: string | null;
  audio_duration?: number;
  reactions?: Record<string, string[]>;
  read_by?: ReadMark[];
  created_at: string;
};

type RoomKind = "room" | "anon" | "dm";

type PresenceEntry = {
  name: string;
  username: string;
  country: string;
  anonymous: boolean;
};

type DemoAccount = { id: "akun-1" | "akun-2"; name: string; color: string };

const DEMO_ACCOUNTS: DemoAccount[] = [
  { id: "akun-1", name: "Akun 1", color: "#2563eb" },
  { id: "akun-2", name: "Akun 2", color: "#db2777" },
];

const COLORS = ["#2563eb", "#db2777", "#059669", "#d97706", "#7c3aed", "#0891b2"];
type AiState = "checking" | "ready" | "off";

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

function isExpired(message: RoomMessage) {
  return Date.now() - new Date(message.created_at).getTime() > MESSAGE_TTL_MS;
}

function demoStorageKey(roomCode: string) {
  return `cs-muse-room-demo-${roomCode}`;
}

function loadDemoMessages(roomCode: string): RoomMessage[] {
  try {
    const raw = localStorage.getItem(demoStorageKey(roomCode));
    const parsed = raw ? (JSON.parse(raw) as RoomMessage[]) : [];
    const fresh = parsed.filter((message) => !isExpired(message));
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

function aiQuestionFrom(body: string): string | null {
  const match = body.match(/@ai\b/i);
  if (!match || match.index === undefined) return null;
  const question = (body.slice(0, match.index) + body.slice(match.index + match[0].length))
    .replace(/\s+/g, " ")
    .trim();
  return question || "Halo, perkenalkan dirimu singkat dan tanyakan apa yang bisa kamu bantu.";
}

function dmRoomCode(a: string, b: string) {
  const [first, second] = [a, b].sort();
  return `DM-${first}-${second}`.toUpperCase().slice(0, 64);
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
  const [roomCode, setRoomCode] = useState("MUSE01");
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
  const [aiState, setAiState] = useState<AiState>("checking");
  const [aiAccount, setAiAccount] = useState<AiAccount | null>(null);
  const [serverAiReady, setServerAiReady] = useState(false);
  const [aiTyping, setAiTyping] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [reactionFor, setReactionFor] = useState<string>("");
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [anonState, setAnonState] = useState<"idle" | "searching" | "matched">("idle");
  const [anonPartnerCountry, setAnonPartnerCountry] = useState("");
  const [crossCountry, setCrossCountry] = useState(false);
  const [friendTag, setFriendTag] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const aiName = aiAccount?.name || DEFAULT_AI_NAME;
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

  const roomLink = useMemo(() => {
    if (!joinedRoom || typeof window === "undefined" || roomKind !== "room") return "";
    return `${window.location.origin}${BASE_PATH}/?room=${encodeURIComponent(joinedRoom)}`;
  }, [joinedRoom, roomKind]);

  const myDisplayName = profile.displayName || accountName;
  const anonymous = roomKind === "anon";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = cleanRoomCode(params.get("room") || "");
    if (fromUrl) setRoomCode(fromUrl);
    const savedName = localStorage.getItem("cs-muse-room-name");
    if (savedName) setAccountName(savedName);
    const loaded = loadProfile();
    setProfile(loaded);
    setProfileDraft(loaded);
    if (loaded.displayName) setAccountName(loaded.displayName);
    anonSessionRef.current =
      sessionStorage.getItem("muse-anon-session") || crypto.randomUUID();
    sessionStorage.setItem("muse-anon-session", anonSessionRef.current);
  }, []);

  useEffect(() => {
    const refresh = () => setAiAccount(activeAiAccount(loadAiAccounts()));
    refresh();
    const onStorage = (event: StorageEvent) => {
      if (event.key === AI_ACCOUNTS_STORAGE_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`${BASE_PATH}/api/ai`)
      .then(async (response) => {
        if (!response.ok) throw new Error("unavailable");
        return (await response.json()) as { configured?: boolean };
      })
      .then((data) => {
        if (!cancelled) setServerAiReady(Boolean(data.configured));
      })
      .catch(() => {
        if (!cancelled) setServerAiReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setAiState(aiAccount?.apiKey || serverAiReady ? "ready" : "off");
  }, [aiAccount?.apiKey, serverAiReady]);

  useEffect(() => {
    for (const el of Object.values(scrollRefs.current)) {
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, joinedRoom, aiTyping, typingNames]);

  const appendMessage = useCallback((message: RoomMessage) => {
    if (isExpired(message)) return;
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
            setStatus(
              `Username @${username} sudah dipakai${existing.display_name ? ` oleh ${existing.display_name}` : ""}. Pilih username lain.`,
            );
            return;
          }
          const { error } = await supabase.from("cs_profiles").upsert(
            {
              username,
              display_name: next.displayName,
              avatar_data: next.avatarData,
              country_code: next.countryCode,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "username" },
          );
          if (error) {
            setStatus(
              `Profil tersimpan lokal, tapi gagal ke Supabase: ${error.message}. Pastikan SQL terbaru di supabase/schema.sql sudah dijalankan.`,
            );
          } else {
            setStatus(`Profil @${username} tersimpan. Foto profil tampil di room biasa, tidak di chat anonymous.`);
          }
        }
      } else {
        setStatus(`Profil @${username} tersimpan di browser ini (mode demo lokal).`);
      }
      const saved = saveProfile(next);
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

  async function handleAvatarChange(file: File | null) {
    if (!file) return;
    try {
      const avatarData = await resizeAvatarFile(file);
      setProfileDraft((prev) => ({ ...prev, avatarData }));
      setStatus("Foto profil siap, klik Simpan profil untuk menerapkannya.");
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

  // --- Masuk/keluar room generik (room biasa, anonymous, DM) ---
  const joinSpecificRoom = useCallback(
    async (code: string, kind: RoomKind, title: string, displayName: string) => {
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) throw new Error("Supabase belum terkonfigurasi.");
        const { error } = await supabase
          .from("cs_rooms")
          .upsert({ code, name: title }, { onConflict: "code" });
        if (error) {
          throw new Error(
            `${error.message}. Pastikan SQL terbaru di supabase/schema.sql sudah dijalankan di Supabase SQL Editor.`,
          );
        }
        // Pembersihan 12 jam dari sisi klien untuk room ini.
        const cutoff = new Date(Date.now() - MESSAGE_TTL_MS).toISOString();
        void supabase
          .from("cs_room_messages")
          .delete()
          .eq("room_code", code)
          .lt("created_at", cutoff)
          .then(() => undefined);
      }
      readMarkedRef.current = new Set();
      setRoomKind(kind);
      setRoomTitle(title);
      setJoinedName(displayName);
      setJoinedRoom(code);
      setMessages(supabaseReady ? [] : loadDemoMessages(code));
      setOnline([]);
      setTypingNames([]);
    },
    [supabaseReady],
  );

  async function joinRoom(event: FormEvent) {
    event.preventDefault();
    const name = (profile.displayName || accountName).trim() || "Akun 1";
    const code = cleanRoomCode(roomCode) || makeRoomCode();
    setBusy(true);
    setStatus("");
    try {
      await joinSpecificRoom(code, "room", `Room ${code}`, name);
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

  function leaveRoom() {
    void stopAnonSearch();
    setAnonState("idle");
    setCrossCountry(false);
    setJoinedRoom("");
    setJoinedName("");
    setMessages([]);
    setOnline([]);
    setTypingNames([]);
    setStatus("");
    window.history.replaceState(null, "", window.location.pathname);
  }

  // --- Chat anonymous acak ---
  const startAnonymous = useCallback(async () => {
    setStatus("");
    setCrossCountry(false);
    const myCountry = profile.countryCode || "XX";
    if (!supabaseReady) {
      // Demo lokal: dua panel sebagai dua orang asing, tanpa foto profil.
      const code = `ANON-DEMO-${makeRoomCode()}`;
      await joinSpecificRoom(code, "anon", "Chat Anonymous (demo lokal)", "Orang Asing 1");
      setAnonState("matched");
      setAnonPartnerCountry(myCountry);
      setStatus(
        "Mode demo lokal: panel Akun 1 dan Akun 2 berperan sebagai dua orang asing. Untuk pasangan acak sungguhan antar perangkat, aktifkan Supabase.",
      );
      return;
    }
    const supabase = getSupabase();
    if (!supabase) return;
    setAnonState("searching");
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
      setCrossCountry(partner.country_code !== myCountry);
      setAnonState("matched");
      await joinSpecificRoom(code, "anon", "Chat Anonymous", "Orang Asing");
      setStatus(
        `Terhubung dengan orang asing ${flagEmoji(partner.country_code)} ${countryName(partner.country_code)}. Foto profil dan nama tidak ditampilkan.`,
      );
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
        setStatus(
          `Gagal masuk antrean anonymous: ${error.message}. Pastikan SQL terbaru di supabase/schema.sql sudah dijalankan.`,
        );
        return;
      }
      setStatus("Mencari pasangan anonymous yang online...");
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
          setCrossCountry((mine.partner_country || "XX") !== myCountry);
          setAnonState("matched");
          await joinSpecificRoom(mine.room_code, "anon", "Chat Anonymous", "Orang Asing");
          setStatus(
            `Terhubung dengan orang asing ${flagEmoji(mine.partner_country || "XX")} ${countryName(mine.partner_country || "XX")}. Foto profil dan nama tidak ditampilkan.`,
          );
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
      setStatus(error instanceof Error ? error.message : "Gagal mencari pasangan anonymous.");
    }
  }, [joinSpecificRoom, profile.countryCode, profile.username, supabaseReady]);

  async function skipAnonymous() {
    await stopAnonSearch();
    setJoinedRoom("");
    setMessages([]);
    setCrossCountry(false);
    void startAnonymous();
  }

  async function stopAnonymous() {
    await stopAnonSearch();
    setAnonState("idle");
    leaveRoom();
  }

  // --- Chat pribadi lewat @username ---
  async function startDm(rawUsername: string) {
    const target = cleanUsername(rawUsername);
    if (!profile.username) {
      setStatus("Buat profil dengan username dulu di formulir profil, baru bisa chat pribadi.");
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
          const { data } = await supabase
            .from("cs_profiles")
            .select("username, display_name, avatar_data")
            .eq("username", target)
            .maybeSingle();
          if (!data) {
            setStatus(`Username @${target} belum ditemukan. Pastikan dia sudah membuat profil.`);
            return;
          }
          if (data.avatar_data) {
            setAvatars((prev) => ({ ...prev, [target]: data.avatar_data }));
          }
        }
      }
      await stopAnonSearch();
      setAnonState("idle");
      await joinSpecificRoom(
        dmRoomCode(profile.username, target),
        "dm",
        `Chat pribadi dengan @${target}`,
        profile.displayName || profile.username,
      );
      setStatus(`Chat pribadi dengan @${target}. Pesan tetap dibersihkan setelah 12 jam, gunakan Backup bila perlu.`);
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
      const { data, error } = await supabase!
        .from("cs_room_messages")
        .select(
          "id, room_code, sender_name, sender_username, body, kind, audio_data, audio_duration, reactions, read_by, created_at",
        )
        .eq("room_code", joinedRoom)
        .gte("created_at", new Date(Date.now() - MESSAGE_TTL_MS).toISOString())
        .order("created_at", { ascending: true })
        .limit(200);
      if (cancelled) return;
      if (error) {
        setStatus(
          `Gagal memuat pesan: ${error.message}. Pastikan SQL terbaru di supabase/schema.sql sudah dijalankan di Supabase SQL Editor.`,
        );
        return;
      }
      setMessages(((data || []) as RoomMessage[]).filter((message) => !isExpired(message)));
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
        (payload) => appendMessage(payload.new as RoomMessage),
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
        const entries = Object.values(state).flat();
        const unique = new Map<string, PresenceEntry>();
        for (const entry of entries) unique.set(`${entry.name}|${entry.username}`, entry);
        setOnline(Array.from(unique.values()));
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
    setMessages(loadDemoMessages(joinedRoom));
    const onStorage = (event: StorageEvent) => {
      if (event.key === demoStorageKey(joinedRoom)) setMessages(loadDemoMessages(joinedRoom));
    };
    window.addEventListener("storage", onStorage);
    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(`cs-muse-room-${joinedRoom}`);
      channel.onmessage = () => setMessages(loadDemoMessages(joinedRoom));
    }
    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, [joinedRoom, supabaseReady]);

  const updateMessage = useCallback(
    async (message: RoomMessage, patch: Partial<RoomMessage>) => {
      const next = { ...message, ...patch };
      appendMessage(next);
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) return;
        const { error } = await supabase
          .from("cs_room_messages")
          .update(patch)
          .eq("id", message.id);
        if (error) {
          setStatus(
            `Gagal memperbarui pesan: ${error.message}. Pastikan SQL terbaru sudah dijalankan.`,
          );
        }
      } else if (joinedRoom) {
        const all = loadDemoMessages(joinedRoom).map((item) =>
          item.id === message.id ? next : item,
        );
        storeDemoMessages(joinedRoom, all);
        setMessages(all);
      }
    },
    [appendMessage, joinedRoom, supabaseReady],
  );

  // Tandai pesan orang lain sebagai dibaca (centang dua + waktu dibaca).
  useEffect(() => {
    if (!joinedRoom) return;
    const viewers = supabaseReady
      ? [joinedName]
      : DEMO_ACCOUNTS.map((account) => demoNames[account.id]?.trim() || account.name);
    for (const message of messages) {
      for (const viewer of viewers) {
        if (!viewer || message.sender_name === viewer) continue;
        if ((message.read_by || []).some((mark) => mark.name === viewer)) continue;
        const key = `${message.id}|${viewer}`;
        if (readMarkedRef.current.has(key)) continue;
        readMarkedRef.current.add(key);
        const readBy = [...(message.read_by || []), { name: viewer, at: new Date().toISOString() }];
        void updateMessage(message, { read_by: readBy });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, joinedRoom, joinedName, supabaseReady]);

  const postMessage = useCallback(
    async (
      senderName: string,
      body: string,
      extra?: Partial<RoomMessage>,
    ): Promise<RoomMessage | null> => {
      if (!joinedRoom) return null;
      const senderUsername = anonymous ? "" : profile.username;
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) return null;
        const { data, error } = await supabase
          .from("cs_room_messages")
          .insert({
            room_code: joinedRoom,
            sender_name: senderName,
            sender_username: senderUsername,
            body,
            kind: extra?.kind || "text",
            audio_data: extra?.audio_data || null,
            audio_duration: extra?.audio_duration || 0,
          })
          .select(
            "id, room_code, sender_name, sender_username, body, kind, audio_data, audio_duration, reactions, read_by, created_at",
          )
          .single();
        if (error) {
          setStatus(
            `Gagal mengirim pesan: ${error.message}. Bila soal kolom/tabel, jalankan SQL terbaru di supabase/schema.sql.`,
          );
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
        body,
        kind: extra?.kind || "text",
        audio_data: extra?.audio_data || null,
        audio_duration: extra?.audio_duration || 0,
        reactions: {},
        read_by: [],
        created_at: new Date().toISOString(),
      };
      const all = [...loadDemoMessages(joinedRoom), message];
      storeDemoMessages(joinedRoom, all);
      setMessages(all);
      return message;
    },
    [anonymous, appendMessage, joinedRoom, profile.username, supabaseReady],
  );

  const askAi = useCallback(
    async (question: string) => {
      if (aiTyping) return;
      const account = activeAiAccount(loadAiAccounts());
      setAiAccount(account);
      const history = messagesRef.current.slice(-12).map((message) => ({
        role:
          message.sender_name === account.name || message.sender_name === DEFAULT_AI_NAME
            ? ("assistant" as const)
            : ("user" as const),
        content: message.kind === "voice" ? "(pesan suara)" : message.body,
        name: message.sender_name,
      }));

      if (account.apiKey) {
        setAiTyping(true);
        try {
          const { reply } = await callAiFromBrowser(account, question, history);
          setAiState("ready");
          await postMessage(account.name, reply);
        } catch (error) {
          setStatus(error instanceof Error ? error.message : "AI gagal menjawab.");
        } finally {
          setAiTyping(false);
        }
        return;
      }

      if (!serverAiReady) {
        setAiState("off");
        setStatus(
          "AI belum dikonfigurasi di browser ini, jadi belum bisa menjawab. Buka halaman Admin AI (/admin) untuk mengisi nama AI dan API key, lalu coba lagi.",
        );
        return;
      }

      setAiTyping(true);
      try {
        const response = await fetch(`${BASE_PATH}/api/ai`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question, history }),
        });
        const data = (await response.json().catch(() => null)) as {
          configured?: boolean;
          reply?: string;
          error?: string;
        } | null;
        if (!response.ok || !data?.reply) {
          if (data && data.configured === false) setServerAiReady(false);
          setStatus(
            data?.error ||
              "AI tidak bisa dihubungi. Isi API key lewat halaman Admin AI (/admin), atau periksa env server AI_API_KEY di Vercel.",
          );
          return;
        }
        setAiState("ready");
        await postMessage(account.name, data.reply.slice(0, 1000));
      } catch {
        setStatus(
          "AI tidak bisa dihubungi. Isi API key lewat halaman Admin AI (/admin), atau periksa env server AI_API_KEY di Vercel.",
        );
      } finally {
        setAiTyping(false);
      }
    },
    [aiTyping, postMessage, serverAiReady],
  );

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
    const sent = await postMessage(joinedName, body);
    if (!sent) {
      setDraft(body);
      return;
    }
    const question = aiQuestionFrom(body);
    if (question) void askAi(question);
  }

  async function askAiFromDraft() {
    const body = draft.trim();
    if (!body) {
      setStatus('Tulis pertanyaanmu dulu, lalu klik Tanya AI — atau tulis "@ai pertanyaanmu" lalu Kirim.');
      return;
    }
    setDraft("");
    const sent = await postMessage(joinedName, body);
    if (!sent) {
      setDraft(body);
      return;
    }
    void askAi(aiQuestionFrom(body) || body);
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
    const sent = await postMessage(senderName, body);
    if (!sent) return;
    const question = aiQuestionFrom(body);
    if (question) void askAi(question);
    else if (forceAi) void askAi(body);
  }

  // --- Pesan suara ---
  async function toggleRecording(senderName: string) {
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

  function toggleReaction(message: RoomMessage, emoji: string, viewerName: string) {
    const reactions = { ...(message.reactions || {}) };
    const names = reactions[emoji] || [];
    reactions[emoji] = names.includes(viewerName)
      ? names.filter((name) => name !== viewerName)
      : [...names, viewerName];
    if (reactions[emoji].length === 0) delete reactions[emoji];
    setReactionFor("");
    void updateMessage(message, { reactions });
  }

  function backupChat() {
    if (!joinedRoom) return;
    const payload = {
      room: joinedRoom,
      kind: roomKind,
      title: roomTitle,
      exportedAt: new Date().toISOString(),
      note: "Backup riwayat chat Muse Chat Room. Pesan suara disertakan sebagai data URL audio.",
      messages: messages.map((message) => ({
        sender: message.sender_name,
        username: message.sender_username || "",
        body: message.body,
        kind: message.kind || "text",
        audioData: message.audio_data || null,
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
    setStatus("Backup riwayat chat terunduh sebagai file JSON.");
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
      setStatus("Link room disalin. Kirim ke akun lain, lalu masuk dengan kode room yang sama.");
    } catch {
      setStatus(`Salin link ini manual: ${roomLink}`);
    }
  }

  async function shareUsernameInAnon() {
    if (!profile.username) {
      setStatus("Buat profil dengan username dulu agar bisa dibagikan ke pasangan anonymous.");
      return;
    }
    await postMessage(joinedName, `Username saya @${profile.username}, tag saya untuk chat pribadi ya.`);
  }

  const aiBadge =
    aiState === "ready"
      ? `${aiName} aktif${aiAccount?.model ? ` • ${aiAccount.model}` : ""}`
      : `${aiName} belum dikonfigurasi`;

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
      if (/^@[a-z0-9_]{3,24}$/i.test(part) && part.toLowerCase() !== "@ai") {
        const username = part.slice(1).toLowerCase();
        return (
          <button
            key={index}
            type="button"
            className="mention-link"
            title={`Chat pribadi dengan @${username}`}
            onClick={() => void startDm(username)}
          >
            {part}
          </button>
        );
      }
      return <span key={index}>{part}</span>;
    });
  }

  function renderMessages(viewerName: string, scrollKey: string) {
    let lastDay = "";
    return (
      <div
        className="room-messages tg-messages"
        ref={(el) => {
          scrollRefs.current[scrollKey] = el;
        }}
      >
        {messages.length === 0 ? (
          <div className="room-empty">
            <strong>Belum ada pesan</strong>
            <p>
              {anonymous
                ? "Sapa pasangan anonymous-mu. Nama dan foto profil tidak ditampilkan di sini."
                : "Kirim pesan pertama, misalnya “Halo, ini Akun 1”. Panggil AI dengan menulis “@ai halo”."}
            </p>
          </div>
        ) : (
          messages.map((message) => {
            const mine = message.sender_name === viewerName;
            const isAi = message.sender_name === aiName || message.sender_name === DEFAULT_AI_NAME;
            const day = dayLabel(message.created_at);
            const showDay = day !== lastDay;
            lastDay = day;
            const readers = (message.read_by || []).filter((mark) => mark.name !== message.sender_name);
            const readTitle = readers.length
              ? `Dibaca oleh ${readers.map((mark) => `${mark.name} (${dateTimeLabel(mark.at)})`).join(", ")}`
              : "Belum dibaca";
            const reactionEntries = Object.entries(message.reactions || {}).filter(
              ([, names]) => names.length > 0,
            );
            return (
              <div key={`${scrollKey}-${message.id}`} className="tg-message-wrap">
                {showDay ? (
                  <div className="tg-day-divider">
                    <span>{day}</span>
                  </div>
                ) : null}
                <div className={mine ? "room-row mine tg-row" : "room-row tg-row"}>
                  {!mine ? avatarFor(message, isAi) : null}
                  <div className={mine ? "room-bubble mine tg-bubble" : isAi ? "room-bubble ai tg-bubble" : "room-bubble tg-bubble"}>
                    {!mine ? (
                      <strong>
                        {anonymous && !isAi ? "Orang Asing" : message.sender_name}
                        {!anonymous && message.sender_username ? (
                          <span className="username-tag">@{message.sender_username}</span>
                        ) : null}
                        {isAi ? <em className="ai-tag">AI agent</em> : null}
                      </strong>
                    ) : null}
                    {message.kind === "voice" && message.audio_data ? (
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
                            className={names.includes(viewerName) ? "reaction-chip mine" : "reaction-chip"}
                            title={names.join(", ")}
                            onClick={() => toggleReaction(message, emoji, viewerName)}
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
                    <button
                      type="button"
                      className="reaction-add"
                      aria-label="Beri reaksi emoji"
                      onClick={() =>
                        setReactionFor(reactionFor === `${scrollKey}-${message.id}` ? "" : `${scrollKey}-${message.id}`)
                      }
                    >
                      😊+
                    </button>
                    {reactionFor === `${scrollKey}-${message.id}` ? (
                      <span className="reaction-picker">
                        {REACTION_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => toggleReaction(message, emoji, viewerName)}
                          >
                            {emoji}
                          </button>
                        ))}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })
        )}
        {typingNames.length > 0 ? (
          <div className="room-row tg-row">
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
          <div className="room-row tg-row">
            <span className="avatar room-avatar" style={{ background: colorFor(aiName, aiName) }}>
              AI
            </span>
            <div className="room-bubble ai typing-bubble-wrap">
              <strong>
                {aiName}
                <em className="ai-tag">AI agent</em>
              </strong>
              <span className="typing-dots" aria-label={`${aiName} sedang mengetik`}>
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
    onAskAi: () => void,
    placeholder: string,
  ) {
    return (
      <div className="composer-wrap">
        {showEmoji ? (
          <div className="emoji-picker" role="listbox" aria-label="Pilih emoji">
            {EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onChange(`${value}${emoji}`)}
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : null}
        <form className="room-composer tg-composer" onSubmit={onSubmit}>
          <button
            type="button"
            className="icon-btn"
            aria-label="Emoji"
            onClick={() => setShowEmoji((prev) => !prev)}
          >
            😊
          </button>
          <input
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
              notifyTyping();
            }}
            placeholder={placeholder}
            maxLength={1000}
          />
          <button
            type="button"
            className={recording ? "icon-btn recording" : "icon-btn"}
            aria-label={recording ? "Berhenti merekam dan kirim suara" : "Rekam pesan suara"}
            title={
              recording
                ? `Merekam ${recordSeconds} dtk, klik untuk kirim`
                : `Rekam pesan suara (maks ${MAX_VOICE_SECONDS} dtk)`
            }
            onClick={() => void toggleRecording(senderName)}
          >
            {recording ? `⏹ ${recordSeconds}` : "🎤"}
          </button>
          <button type="button" className="ghost-btn ai-btn" onClick={onAskAi} disabled={aiTyping}>
            Tanya AI
          </button>
          <button type="submit" className="primary-btn send-btn" disabled={!value.trim()} aria-label="Kirim">
            ➤
          </button>
        </form>
      </div>
    );
  }

  function aiHint() {
    if (aiState === "ready") {
      return (
        <p className="hint">
          {aiName} ikut di room ini. Panggil dengan menulis <strong>@ai</strong> di pesan, atau
          tulis pertanyaan lalu klik <strong>Tanya AI</strong>.
        </p>
      );
    }
    return (
      <p className="hint">
        {aiName} belum dikonfigurasi di browser ini, jadi belum bisa menjawab. Buka{" "}
        <Link href="/admin">
          <strong>halaman Admin AI</strong>
        </Link>{" "}
        untuk mengisi nama AI dan API key, lalu kembali ke room ini.
      </p>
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
          <span className="hint">
            Terdeteksi dari zona waktu/bahasa browser, hanya negara, bukan lokasi presisi. Bisa
            diganti manual.
          </span>
        </label>
        <button type="submit" className="primary-btn" disabled={busy}>
          Simpan profil
        </button>
        <p className="hint">
          Foto profil dan @username tampil di room biasa dan chat pribadi. Di chat anonymous foto
          profil <strong>tidak</strong> ditampilkan. Ini akun sederhana tanpa kata sandi, bukan
          pengganti login aman.
        </p>
      </form>
    );
  }

  return (
    <main className="app-shell room-shell">
      <header className="topbar room-topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.5 8.5 0 1 1 16.1-3.8Z" />
            </svg>
          </div>
          <div>
            <h1>Muse Chat Room</h1>
            <p>Room chat, anonymous acak, chat pribadi, dan AI agent dalam 1 web</p>
          </div>
        </div>
        <div className="room-head-actions">
          <span className={supabaseReady ? "room-mode on" : "room-mode off"}>
            {supabaseReady ? "Supabase Realtime" : "Demo lokal"}
          </span>
          <span className={aiState === "ready" ? "room-mode on" : "room-mode off"}>{aiBadge}</span>
          <Link className="room-back-link" href="/admin">
            Admin AI
          </Link>
        </div>
      </header>

      {status ? (
        <div className="notice" role="status">
          {status}
        </div>
      ) : null}

      {crossCountry && anonymous ? (
        <div className="cross-country-banner" role="status">
          <span className="flag-wave">{flagEmoji(profile.countryCode)}</span>
          <strong>
            Terhubung lintas negara! Kamu dari {countryName(profile.countryCode)}, pasanganmu dari{" "}
            {countryName(anonPartnerCountry)}.
          </strong>
          <span className="flag-wave delay">{flagEmoji(anonPartnerCountry)}</span>
          <span className="confetti" aria-hidden="true">
            🎉✨🌏✨🎉
          </span>
        </div>
      ) : null}

      {!joinedRoom ? (
        <div className="join-grid">
          <section className="room-join card join-card">
            <h2>Masuk room chat</h2>
            <p className="hint">
              {supabaseReady
                ? "Mode Supabase aktif: akun lain bisa masuk dari perangkat atau browser berbeda, cukup pakai kode room yang sama. Pesan muncul real-time dan dibersihkan setelah 12 jam."
                : "Mode demo lokal: dua panel Akun 1 dan Akun 2 berdampingan di browser ini. Untuk beda perangkat, isi env Supabase dan jalankan SQL terbaru."}
            </p>
            {aiHint()}
            <form onSubmit={joinRoom} className="room-join-form">
              <label>
                Nama akun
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
                    placeholder="MUSE01"
                    maxLength={24}
                  />
                  <button type="button" className="ghost-btn" onClick={() => setRoomCode(makeRoomCode())}>
                    Acak
                  </button>
                </span>
              </label>
              <button type="submit" className="primary-btn room-join-btn" disabled={busy}>
                {busy ? "Masuk..." : "Buat / masuk room"}
              </button>
            </form>

            <div className="join-actions">
              <h3>🎭 Chat anonymous acak</h3>
              <p className="hint">
                Dipasangkan acak dengan pengguna lain yang online. Tanpa nama dan foto profil,
                hanya bendera negara {flagEmoji(profile.countryCode)} {countryName(profile.countryCode)}.
              </p>
              {anonState === "searching" ? (
                <div className="searching-box">
                  <span className="search-pulse" aria-hidden="true">
                    🔍
                  </span>
                  Mencari pasangan online...
                  <button type="button" className="ghost-btn" onClick={() => void stopAnonymous()}>
                    Batal
                  </button>
                </div>
              ) : (
                <button type="button" className="primary-btn" onClick={() => void startAnonymous()}>
                  Cari pasangan anonymous
                </button>
              )}
            </div>

            <div className="join-actions">
              <h3>💬 Chat pribadi @username</h3>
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
                <button type="submit" className="ghost-btn" disabled={busy}>
                  Chat pribadi
                </button>
              </form>
              <p className="hint">
                Dari chat anonymous, bagikan @username kamu atau klik @username pasangan untuk
                lanjut chat pribadi.
              </p>
            </div>
          </section>

          <section className="room-join card join-card">
            <h2>Profil akun</h2>
            {profileForm()}
          </section>
        </div>
      ) : supabaseReady ? (
        <section className="chat-layout">
          <aside className="chat-sidebar card">
            <div className="sidebar-room">
              {anonymous ? (
                <span className="avatar room-avatar anon-avatar">?</span>
              ) : profile.avatarData ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="avatar room-avatar avatar-photo" src={profile.avatarData} alt="" />
              ) : (
                <span className="avatar room-avatar" style={{ background: colorFor(joinedName) }}>
                  {initials(joinedName)}
                </span>
              )}
              <div>
                <h2>{roomTitle || `Room ${joinedRoom}`}</h2>
                <p>
                  Masuk sebagai <strong>{anonymous ? "Orang Asing" : joinedName}</strong>
                  {!anonymous && profile.username ? <> (@{profile.username})</> : null}{" "}
                  {flagEmoji(profile.countryCode)}
                </p>
              </div>
            </div>

            <h3>Online sekarang</h3>
            <ul className="online-list">
              {(online.length > 0
                ? online
                : [{ name: joinedName, username: profile.username, country: profile.countryCode, anonymous }]
              ).map((entry, index) => (
                <li key={`${entry.name}-${entry.username}-${index}`}>
                  <span className="avatar room-avatar small" style={{ background: colorFor(entry.name) }}>
                    {entry.anonymous ? "?" : initials(entry.name)}
                  </span>
                  <span className="online-name">
                    {entry.anonymous ? "Orang Asing" : entry.name}
                    {entry.name === joinedName ? " (kamu)" : ""} {flagEmoji(entry.country)}
                    {!entry.anonymous && entry.username ? (
                      <span className="username-tag">@{entry.username}</span>
                    ) : null}
                  </span>
                  {!entry.anonymous && entry.username && entry.username !== profile.username ? (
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
              <li>
                <span className="avatar room-avatar small" style={{ background: colorFor(aiName, aiName) }}>
                  AI
                </span>
                <span className="online-name">
                  {aiName}
                  <em className="ai-tag">AI agent</em>
                </span>
                <span className={aiState === "ready" ? "dot-online" : "dot-offline"} aria-hidden="true" />
              </li>
            </ul>

            {aiHint()}
            <p className="hint">
              ⏳ Pesan dibersihkan otomatis setelah 12 jam agar database tidak penuh. Klik{" "}
              <strong>Backup</strong> untuk mengunduh riwayat sebelum hilang.
            </p>

            <div className="sidebar-actions">
              {roomKind === "room" ? (
                <button type="button" className="ghost-btn" onClick={copyRoomLink}>
                  Salin link room
                </button>
              ) : null}
              {anonymous ? (
                <>
                  <button type="button" className="ghost-btn" onClick={() => void shareUsernameInAnon()}>
                    Bagikan @username saya
                  </button>
                  <button type="button" className="ghost-btn" onClick={() => void skipAnonymous()}>
                    Lewati, cari pasangan lain
                  </button>
                  <button type="button" className="ghost-btn danger-btn" onClick={() => void stopAnonymous()}>
                    Berhenti anonymous
                  </button>
                </>
              ) : null}
              <button type="button" className="ghost-btn" onClick={backupChat}>
                ⬇ Backup riwayat chat
              </button>
              <button type="button" className="ghost-btn" onClick={leaveRoom}>
                Keluar
              </button>
            </div>
          </aside>

          <article className="room-panel card chat-main">
            <div className="room-panel-head">
              <div>
                <h2>
                  {roomTitle || `Room ${joinedRoom}`}
                  {anonymous && anonPartnerCountry
                    ? ` ${flagEmoji(anonPartnerCountry)}`
                    : ""}
                </h2>
                <p>
                  {typingNames.length > 0
                    ? `${typingNames.join(", ")} sedang mengetik...`
                    : online.length > 0
                      ? `Online: ${online.map((entry) => (entry.anonymous ? "Orang Asing" : entry.name)).join(", ")}`
                      : "Menghubungkan..."}
                </p>
              </div>
            </div>
            {renderMessages(joinedName, "supabase")}
            {composer(
              draft,
              setDraft,
              sendMessage,
              joinedName,
              () => void askAiFromDraft(),
              anonymous
                ? "Tulis pesan anonymous... (@ai untuk panggil AI)"
                : `Tulis pesan sebagai ${joinedName}... (@ai untuk panggil AI)`,
            )}
          </article>
        </section>
      ) : (
        <section className="room-demo-wrap">
          <div className="room-panel-head card room-demo-head">
            <div>
              <h2>
                {roomTitle || `Room ${joinedRoom}`} — Demo lokal
              </h2>
              <p>
                {anonymous
                  ? "Dua panel berperan sebagai orang asing, foto profil tidak ditampilkan."
                  : "Dua panel akun berbeda dalam 1 web dan browser yang sama."}{" "}
                Pesan dibersihkan setelah 12 jam, gunakan Backup untuk menyimpan riwayat.
              </p>
              {aiHint()}
            </div>
            <div className="room-panel-actions">
              {roomKind === "room" ? (
                <button type="button" className="ghost-btn" onClick={copyRoomLink}>
                  Salin link room
                </button>
              ) : null}
              <button type="button" className="ghost-btn" onClick={backupChat}>
                ⬇ Backup
              </button>
              <button type="button" className="ghost-btn" onClick={clearDemoRoom}>
                Bersihkan pesan
              </button>
              {anonymous ? (
                <button type="button" className="ghost-btn" onClick={() => void skipAnonymous()}>
                  Lewati pasangan
                </button>
              ) : null}
              <button type="button" className="ghost-btn" onClick={leaveRoom}>
                Keluar
              </button>
            </div>
          </div>
          <div className="room-demo-grid">
            {DEMO_ACCOUNTS.map((account) => {
              const viewerName = anonymous
                ? account.id === "akun-1"
                  ? "Orang Asing 1"
                  : "Orang Asing 2"
                : demoNames[account.id]?.trim() || account.name;
              return (
                <article key={account.id} className="room-panel card">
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
                  {renderMessages(viewerName, account.id)}
                  {composer(
                    demoDrafts[account.id],
                    (value) => setDemoDrafts((prev) => ({ ...prev, [account.id]: value })),
                    (event) => {
                      event.preventDefault();
                      void sendDemoMessage(account);
                    },
                    viewerName,
                    () => void sendDemoMessage(account, true),
                    `Tulis pesan sebagai ${viewerName}... (@ai untuk panggil AI)`,
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
