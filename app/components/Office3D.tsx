"use client";

// Kantor AI 3D (rute /kantor, hanya dimuat saat dibuka).
// Dasbor gelap: panel kiri daftar tim AI agent (peran, divisi, status
// Bekerja/Siaga/Rehat), tengah lantai kantor isometrik besar dengan
// ruangan divisi berkarpet warna, meja komputer, ruang rapat, rak,
// papan, sofa, tanaman, karakter AI berlabel nama + balon chat tugas/
// kebutuhan, kanan atas statistik kantor dari data nyata (tugas,
// pemakaian AI, aktivitas diskusi), dan panel diskusi + meeting.
//
// Diskusi kantor memakai room chat biasa berkode KANTOR-AI ("Diskusi
// Kantor AI") yang dibuat otomatis: pesan yang sama persis dengan room
// chat utama (tabel cs_room_messages), bukan salinan terpisah. Tag
// @username/@muse/@ai di panel diskusi memanggil AI agent lewat jalur
// /api/ai yang sama, jawabannya masuk sebagai pesan room itu juga.
//
// Meeting: admin/pengguna memulai meeting dengan topik dan peserta AI
// pilihan; peserta berkumpul di ruang rapat (balon chat meeting),
// menanggapi topik bergiliran lewat /api/ai, diskusinya berjalan di
// room diskusi kantor, dan kesimpulan meeting disimpan sebagai pesan
// room + catatan di tabel cs_office_meeting_notes (bila SQL migrasi
// sudah dijalankan) + salinan lokal yang bisa diunduh. Peserta dan
// topik bawaan diatur admin di /admin bagian Kantor 3D.
//
// Gedung, divisi, ruangan, penempatan (termasuk merangkap 2 divisi),
// tugas AI, dan aturan pengarahan kantor pelayanan lobi -> divisi
// tetap diatur admin dari /admin, tersimpan di Supabase cs_office,
// berubah realtime di sini. Tampilan CSS isometrik orisinal ringan,
// tanpa Three.js/WebGL, agar andal di HP.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  OFFICE_AGENT_STATUS_LABEL,
  OFFICE_DISCUSSION_ROOM_CODE,
  OFFICE_DISCUSSION_ROOM_TITLE,
  OFFICE_TASK_STATUS_LABEL,
  agentBubbleLines,
  agentDisplayStatus,
  agentDivisions,
  agentStatus,
  fetchOfficeAgents,
  fetchOfficeLayout,
  findMeetingRoom,
  placeAgents,
  routeServiceRequest,
  subscribeOfficeLayout,
  tasksForAgent,
  type OfficeAiAgent,
  type OfficeLayout,
  type OfficeTask,
  type PlacedAgent,
} from "@/lib/office";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { loadProfile } from "@/lib/profile";

type Selection =
  | { kind: "agent"; placed: PlacedAgent }
  | { kind: "lobby"; agent: OfficeAiAgent }
  | { kind: "room"; buildingName: string; roomName: string; divisionName: string; floor: number; agents: PlacedAgent[] }
  | null;

type ChatMessage = {
  id: string;
  sender_name: string;
  sender_username?: string;
  sender_session?: string;
  body: string;
  kind?: string;
  recalled?: boolean;
  created_at: string;
};

type MeetingNote = {
  id: string;
  topic: string;
  conclusion: string;
  participants: string[];
  created_at: string;
};

type ActiveMeeting = {
  topic: string;
  participants: string[]; // username AI
  startedAt: string;
};

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const NOTES_STORAGE_KEY = "muse-office-meeting-notes-v1";

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("") || "AI";
}

function mentionsFrom(body: string): string[] {
  return Array.from(new Set(
    Array.from(body.matchAll(/@([a-z0-9_]{3,24})/gi)).map((m) => m[1].toLowerCase()),
  )).slice(0, 20);
}

function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return "belum ada";
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "belum ada";
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return "baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

function clockTime(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
    : "";
}

/** Meja kerja isometrik dengan monitor menyala dan keyboard. */
function Desk({ empty = false }: { empty?: boolean }) {
  return (
    <span className={`office-desk ${empty ? "empty" : ""}`} aria-hidden="true">
      <span className="office-monitor">
        <span className="office-screen">
          <i /><i /><i />
        </span>
        <span className="office-monitor-stand" />
      </span>
      <span className="office-keyboard" />
      <span className="office-desk-top" />
      <span className="office-desk-leg left" />
      <span className="office-desk-leg right" />
    </span>
  );
}

function AgentFigure({
  agent,
  color,
  role,
  bubble,
  divisionsCount = 1,
  highlighted = false,
  inMeeting = false,
  onSelect,
}: {
  agent: OfficeAiAgent;
  color: string;
  role?: string;
  bubble: string;
  divisionsCount?: number;
  highlighted?: boolean;
  inMeeting?: boolean;
  onSelect: () => void;
}) {
  const status = agentStatus(agent);
  return (
    <button
      type="button"
      data-office-agent={agent.username}
      className={`office-agent ${status} ${highlighted ? "highlighted" : ""} ${inMeeting ? "in-meeting" : ""}`}
      onClick={onSelect}
      title={`${agent.name} @${agent.username}${role ? ` • ${role}` : ""}`}
      aria-label={`${agent.name} @${agent.username}, ${status === "working" ? "sedang bekerja" : "siaga"}. ${bubble}`}
    >
      <span className="office-bubble" key={bubble}>{bubble}</span>
      <span className="office-name-label">
        <span className={`office-agent-dot ${status}`} aria-hidden="true" />
        {agent.name}
        {agent.isPrimary ? " ⭐" : ""}
      </span>
      <span className="office-agent-figure" aria-hidden="true">
        <span className="office-chair" />
        <span className="office-agent-head" style={{ background: color }}>
          {initials(agent.name)}
        </span>
        <span className="office-agent-body" style={{ background: color }} />
        <span className="office-agent-arm left" style={{ background: color }} />
        <span className="office-agent-arm right" style={{ background: color }} />
        {inMeeting ? null : <Desk />}
      </span>
      <span className="office-agent-plate">
        <small>@{agent.username}{agent.isPrimary ? " • utama" : ""}</small>
        {divisionsCount > 1 ? (
          <small className="office-merangkap">🔀 merangkap {divisionsCount} divisi</small>
        ) : null}
      </span>
    </button>
  );
}

/** Perabot ruangan: karpet, sofa, tanaman, sekat kaca, rak, papan. */
function RoomFurniture({ meeting = false }: { meeting?: boolean }) {
  return (
    <>
      <span className="office-carpet" aria-hidden="true" />
      <span className="office-board" aria-hidden="true"><i /><i /><i /></span>
      <span className="office-shelf" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
      {meeting ? (
        <span className="office-meeting-table" aria-hidden="true">
          <i className="chair top" /><i className="chair top" /><i className="chair top" />
          <i className="chair bottom" /><i className="chair bottom" /><i className="chair bottom" />
        </span>
      ) : (
        <span className="office-sofa" aria-hidden="true"><i /><i /></span>
      )}
      <span className="office-plant" aria-hidden="true"><i /><i /><i /></span>
      <span className="office-glass" aria-hidden="true" />
    </>
  );
}

function TaskList({ tasks }: { tasks: OfficeTask[] }) {
  if (tasks.length === 0) {
    return <p>Belum ada tugas dari admin untuk AI ini.</p>;
  }
  return (
    <ul className="office-task-list">
      {tasks.map((task) => (
        <li key={task.id} className={`office-task ${task.status}`}>
          <strong>{OFFICE_TASK_STATUS_LABEL[task.status]} — {task.title}</strong>
          {task.description ? <span>{task.description}</span> : null}
          {task.need ? <span className="office-task-need">🙏 Butuh: {task.need}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export default function Office3D() {
  const [layout, setLayout] = useState<OfficeLayout | null>(null);
  const [fromDatabase, setFromDatabase] = useState(false);
  const [agents, setAgents] = useState<OfficeAiAgent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [highlight, setHighlight] = useState("");
  const [rotateY, setRotateY] = useState(-6);
  const [tilt, setTilt] = useState(4);
  const [zoom, setZoom] = useState(1);
  const [bubbleTick, setBubbleTick] = useState(0);
  const [teamOpen, setTeamOpen] = useState(true);
  const dragRef = useRef<{ x: number; y: number; rotateY: number; tilt: number; moved: boolean } | null>(null);
  const draggedAtRef = useRef(0);

  // --- Diskusi kantor (room KANTOR-AI, pesan sama dengan chat room) ---
  const supabaseReady = isSupabaseConfigured();
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatName, setChatName] = useState("");
  const [chatUsername, setChatUsername] = useState("");
  const [chatError, setChatError] = useState("");
  const [chatReady, setChatReady] = useState(false);
  const [aiTypingName, setAiTypingName] = useState("");
  const chatSessionRef = useRef("");
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const chatMessagesRef = useRef<ChatMessage[]>([]);
  chatMessagesRef.current = chatMessages;

  // --- Meeting ruang rapat ---
  const [meetingTopic, setMeetingTopic] = useState("");
  const [meetingParticipants, setMeetingParticipants] = useState<string[]>([]);
  const [meetingDefaultsApplied, setMeetingDefaultsApplied] = useState(false);
  const [activeMeeting, setActiveMeeting] = useState<ActiveMeeting | null>(null);
  const [meetingBusy, setMeetingBusy] = useState("");
  const [meetingConclusion, setMeetingConclusion] = useState("");
  const [meetingNotes, setMeetingNotes] = useState<MeetingNote[]>([]);
  const [notesFromDatabase, setNotesFromDatabase] = useState(false);

  // --- Kantor pelayanan lobi -> divisi (tetap dipertahankan) ---
  const [serviceText, setServiceText] = useState("");
  const [serviceBusy, setServiceBusy] = useState(false);
  const [serviceStages, setServiceStages] = useState<string[]>([]);
  const [serviceAnswer, setServiceAnswer] = useState<string | null>(null);
  const [bubbleOverride, setBubbleOverride] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    void fetchOfficeLayout().then((result) => {
      if (cancelled) return;
      setLayout(result.layout);
      setFromDatabase(result.fromDatabase);
    });
    const loadAgents = () =>
      void fetchOfficeAgents().then((list) => {
        if (cancelled) return;
        setAgents(list);
        setLoaded(true);
      });
    loadAgents();
    const timer = setInterval(loadAgents, 30_000);
    const bubbleTimer = setInterval(() => setBubbleTick((tick) => tick + 1), 4_000);
    const unsubscribe = subscribeOfficeLayout((next) => {
      setLayout(next);
      setFromDatabase(true);
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearInterval(bubbleTimer);
      unsubscribe();
    };
  }, []);

  // Peserta + topik meeting bawaan dari admin, diterapkan sekali saat
  // tata letak dan daftar AI pertama kali terbaca.
  useEffect(() => {
    if (!layout || !loaded || meetingDefaultsApplied) return;
    setMeetingTopic(layout.meeting.topic);
    const defaults = layout.meeting.participantUsernames.filter((username) =>
      agents.some((agent) => agent.username === username),
    );
    setMeetingParticipants(defaults.length ? defaults : agents.map((agent) => agent.username));
    setMeetingDefaultsApplied(true);
  }, [layout, loaded, agents, meetingDefaultsApplied]);

  const { placed, lobby } = useMemo(
    () => (layout ? placeAgents(layout, agents) : { placed: [], lobby: [] }),
    [layout, agents],
  );
  const meetingRoom = useMemo(() => (layout ? findMeetingRoom(layout) : null), [layout]);
  const meetingUsernames = useMemo(
    () => new Set(activeMeeting?.participants || []),
    [activeMeeting],
  );

  const stats = useMemo(() => {
    const now = new Date();
    const doneToday = layout
      ? layout.tasks.filter((task) => {
          if (task.status !== "done" || !task.completedAt) return false;
          const at = new Date(task.completedAt);
          return at.getFullYear() === now.getFullYear()
            && at.getMonth() === now.getMonth()
            && at.getDate() === now.getDate();
        }).length
      : 0;
    const statuses = layout ? agents.map((agent) => agentDisplayStatus(layout, agent)) : [];
    const working = statuses.filter((status) => status === "working").length;
    const standby = statuses.filter((status) => status === "standby").length;
    const rest = statuses.filter((status) => status === "rest").length;
    const activityTimes = [
      ...agents.map((agent) => agent.lastUsedAt),
      chatMessages.length ? chatMessages[chatMessages.length - 1].created_at : null,
      ...(layout ? layout.tasks.map((task) => task.completedAt) : []),
    ].filter((value): value is string => Boolean(value && Number.isFinite(Date.parse(value))));
    const lastActivity = activityTimes.length
      ? activityTimes.sort((a, b) => Date.parse(b) - Date.parse(a))[0]
      : null;
    return { doneToday, working, standby, rest, lastActivity };
  }, [layout, agents, chatMessages]);

  function bubbleFor(agent: OfficeAiAgent, index: number): string {
    const override = bubbleOverride[agent.username];
    if (override) return override;
    if (activeMeeting && meetingUsernames.has(agent.username)) {
      return `🤝 Meeting: ${activeMeeting.topic.slice(0, 60)}`;
    }
    if (!layout) return "🟡 Siaga, siap ditag 👋";
    const lines = agentBubbleLines(layout, agent);
    return lines[(bubbleTick + index) % lines.length];
  }

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  // --- Chat diskusi kantor ---
  const appendChat = useCallback((message: ChatMessage) => {
    setChatMessages((current) =>
      current.some((item) => item.id === message.id)
        ? current
        : [...current, message].slice(-120),
    );
  }, []);

  useEffect(() => {
    const profile = loadProfile();
    setChatUsername(profile.username);
    setChatName(
      profile.displayName || localStorage.getItem("cs-muse-room-name") || "Tamu Kantor",
    );
    chatSessionRef.current =
      sessionStorage.getItem("muse-anon-session") || crypto.randomUUID();
    sessionStorage.setItem("muse-anon-session", chatSessionRef.current);
    // Catatan meeting lokal (cadangan bila tabel catatan belum ada).
    try {
      const raw = localStorage.getItem(NOTES_STORAGE_KEY);
      if (raw) setMeetingNotes(JSON.parse(raw) as MeetingNote[]);
    } catch { /* abaikan */ }

    if (!supabaseReady) {
      setChatReady(true);
      return;
    }
    const supabase = getSupabase();
    if (!supabase) return;
    let cancelled = false;
    void (async () => {
      // Room diskusi kantor dibuat otomatis bila belum ada.
      const { data: existing } = await supabase
        .from("cs_rooms")
        .select("code, password_salt")
        .eq("code", OFFICE_DISCUSSION_ROOM_CODE)
        .maybeSingle();
      if (!existing) {
        await supabase.from("cs_rooms").insert({
          code: OFFICE_DISCUSSION_ROOM_CODE,
          name: OFFICE_DISCUSSION_ROOM_TITLE,
        });
      } else if (existing.password_salt) {
        if (!cancelled) {
          setChatError(
            `Room diskusi ${OFFICE_DISCUSSION_ROOM_CODE} sedang terkunci kata sandi. ` +
            "Buka lewat chat room utama untuk memasukkan kata sandinya.",
          );
        }
      }
      const columns =
        "id, sender_name, sender_username, sender_session, body, kind, recalled, created_at";
      let { data, error } = await supabase
        .from("cs_room_messages")
        .select(columns)
        .eq("room_code", OFFICE_DISCUSSION_ROOM_CODE)
        .order("created_at", { ascending: false })
        .limit(60);
      if (error) {
        const legacy = await supabase
          .from("cs_room_messages")
          .select("id, sender_name, sender_username, body, kind, created_at")
          .eq("room_code", OFFICE_DISCUSSION_ROOM_CODE)
          .order("created_at", { ascending: false })
          .limit(60);
        data = legacy.data as typeof data;
        error = legacy.error;
      }
      if (cancelled) return;
      if (error) {
        setChatError("Diskusi kantor belum bisa dimuat. Coba muat ulang halaman.");
      } else if (data) {
        setChatMessages((data as ChatMessage[]).slice().reverse());
      }
      setChatReady(true);
      // Catatan meeting bersama dari database bila tabelnya sudah ada.
      const notes = await supabase
        .from("cs_office_meeting_notes")
        .select("id, topic, conclusion, participants, created_at")
        .order("created_at", { ascending: false })
        .limit(10);
      if (!cancelled && !notes.error && notes.data) {
        setMeetingNotes(notes.data as MeetingNote[]);
        setNotesFromDatabase(true);
      }
    })();
    const channel = supabase
      .channel("muse-office-discussion")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "cs_room_messages",
          filter: `room_code=eq.${OFFICE_DISCUSSION_ROOM_CODE}`,
        },
        (payload) => appendChat(payload.new as ChatMessage),
      )
      .subscribe();
    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [supabaseReady, appendChat]);

  useEffect(() => {
    const list = chatListRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [chatMessages, aiTypingName]);

  const postChat = useCallback(async (
    body: string,
    sender?: { name: string; username?: string; session?: string },
  ): Promise<ChatMessage | null> => {
    const senderName = sender?.name || chatName.trim() || "Tamu Kantor";
    const senderUsername = sender?.username ?? chatUsername;
    const senderSession = sender?.session || chatSessionRef.current;
    if (!supabaseReady) {
      const message: ChatMessage = {
        id: crypto.randomUUID(),
        sender_name: senderName,
        sender_username: senderUsername,
        sender_session: senderSession,
        body,
        kind: "text",
        created_at: new Date().toISOString(),
      };
      appendChat(message);
      return message;
    }
    const supabase = getSupabase();
    if (!supabase) return null;
    const base = {
      room_code: OFFICE_DISCUSSION_ROOM_CODE,
      sender_name: senderName,
      sender_username: senderUsername,
      body,
      mentions: mentionsFrom(body),
      kind: "text",
    };
    let { data, error } = await supabase
      .from("cs_room_messages")
      .insert({ ...base, sender_session: senderSession })
      .select("id, sender_name, sender_username, sender_session, body, kind, recalled, created_at")
      .single();
    if (error) {
      const legacy = await supabase
        .from("cs_room_messages")
        .insert(base)
        .select("id, sender_name, sender_username, body, kind, created_at")
        .single();
      data = legacy.data as typeof data;
      error = legacy.error;
    }
    if (error || !data) {
      setChatError("Pesan gagal terkirim. Coba lagi.");
      return null;
    }
    appendChat(data as ChatMessage);
    return data as ChatMessage;
  }, [appendChat, chatName, chatUsername, supabaseReady]);

  /** Panggil satu AI agent lewat /api/ai; kembalikan teks jawabannya. */
  const callAi = useCallback(async (
    agent: OfficeAiAgent,
    question: string,
    context?: string,
  ): Promise<string> => {
    const history = chatMessagesRef.current.slice(-12).map((message) => ({
      role: message.sender_session?.startsWith("ai") ? ("assistant" as const) : ("user" as const),
      content: message.kind && message.kind !== "text" ? `(${message.kind})` : message.body,
      name: message.sender_name,
    }));
    const response = await fetch(`${BASE_PATH}/api/ai`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, history, tag: agent.username, context }),
    });
    const data = (await response.json().catch(() => null)) as {
      reply?: string; error?: string;
    } | null;
    if (!response.ok || !data?.reply) {
      throw new Error(data?.error || "AI belum bisa menjawab. Coba lagi sebentar.");
    }
    return data.reply;
  }, []);

  /** AI menjawab di room diskusi sebagai dirinya sendiri. */
  const aiReplyInChat = useCallback(async (
    agent: OfficeAiAgent,
    question: string,
    context?: string,
  ): Promise<string> => {
    setAiTypingName(agent.name);
    setBubbleOverride((current) => ({ ...current, [agent.username]: "💬 Menjawab di diskusi kantor…" }));
    try {
      const reply = await callAi(agent, question, context);
      await postChat(reply.slice(0, 1500), {
        name: agent.name,
        username: agent.username,
        session: `ai:${agent.username}`,
      });
      void fetchOfficeAgents().then(setAgents);
      return reply;
    } finally {
      setAiTypingName("");
      setTimeout(() => setBubbleOverride({}), 5000);
    }
  }, [callAi, postChat]);

  async function sendChat() {
    const body = chatDraft.trim();
    if (!body || aiTypingName) return;
    localStorage.setItem("cs-muse-room-name", chatName.trim() || "Tamu Kantor");
    setChatDraft("");
    setChatError("");
    const sent = await postChat(body);
    if (!sent) {
      setChatDraft(body);
      return;
    }
    // Tag @muse/@ai/@username memanggil AI agent itu di diskusi.
    const tags = ["muse", "ai", ...agents.map((agent) => agent.username)];
    const match = body.match(new RegExp(`@(${tags.join("|")})\\b`, "i"));
    if (!match) return;
    const tag = match[1].toLowerCase();
    const agent =
      agents.find((item) => item.username === tag)
      || agents.find((item) => item.isPrimary)
      || agents[0];
    if (!agent) {
      setChatError("Belum ada AI agent aktif yang bisa ditag. Admin mengaktifkan AI di halaman admin.");
      return;
    }
    const question = body.replace(match[0], "").replace(/\s+/g, " ").trim()
      || "Halo, perkenalkan dirimu singkat dan tanyakan apa yang bisa kamu bantu.";
    try {
      await aiReplyInChat(
        agent,
        question,
        activeMeeting && meetingUsernames.has(agent.username)
          ? `kamu sedang meeting di ruang rapat kantor. Topik meeting: ${activeMeeting.topic}. Jawab sebagai peserta meeting.`
          : "kamu AI agent di kantor Muse, sedang diskusi di room Diskusi Kantor AI.",
      );
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "AI gagal menjawab.");
    }
  }

  // --- Meeting ---
  function toggleParticipant(username: string) {
    setMeetingParticipants((current) =>
      current.includes(username)
        ? current.filter((item) => item !== username)
        : [...current, username],
    );
  }

  async function startMeeting() {
    const topic = meetingTopic.trim();
    const participants = agents.filter((agent) => meetingParticipants.includes(agent.username));
    if (!topic || participants.length === 0 || meetingBusy) return;
    setMeetingConclusion("");
    setChatError("");
    const meeting: ActiveMeeting = {
      topic,
      participants: participants.map((agent) => agent.username),
      startedAt: new Date().toISOString(),
    };
    setActiveMeeting(meeting);
    setMeetingBusy("Peserta berkumpul di ruang rapat…");
    await postChat(
      `🤝 Meeting dimulai di ${meetingRoom?.room.name || "ruang rapat"} — Topik: ${topic} • ` +
      `Peserta: ${participants.map((agent) => `@${agent.username}`).join(" ")}`,
    );
    await wait(900);
    // Peserta menanggapi topik bergiliran; pendapat sebelumnya ikut
    // terbaca lewat riwayat diskusi yang dikirim ke /api/ai.
    for (const agent of participants) {
      setMeetingBusy(`${agent.name} menyampaikan pendapat…`);
      setBubbleOverride({ [agent.username]: "🤝 Menyampaikan pendapat di meeting…" });
      const divisions = layout ? agentDivisions(layout, placed, agent) : [];
      try {
        await aiReplyInChat(
          agent,
          `Meeting topik: ${topic}. Sampaikan pendapatmu singkat (maksimal 4 kalimat) ` +
          "dari sudut pandang divisimu, tanggapi pendapat peserta sebelumnya bila ada, " +
          "dan usulkan satu langkah konkret.",
          `kamu peserta meeting kantor Muse${divisions.length ? ` dari divisi ${divisions.map((d) => d.name).join(" + ")}` : ""}. ` +
          "Diskusi meeting berjalan di room Diskusi Kantor AI.",
        );
      } catch (error) {
        await postChat(
          `⚠️ ${agent.name} gagal menanggapi: ${error instanceof Error ? error.message : "AI error"}`,
        );
      }
      await wait(500);
    }
    setBubbleOverride({});
    setMeetingBusy("");
  }

  async function concludeMeeting() {
    if (!activeMeeting || meetingBusy) return;
    const participants = agents.filter((agent) => activeMeeting.participants.includes(agent.username));
    const notulis = participants.find((agent) => agent.isPrimary) || participants[0] || agents[0];
    if (!notulis) return;
    setMeetingBusy(`${notulis.name} menyusun kesimpulan…`);
    try {
      const sinceStart = chatMessagesRef.current
        .filter((message) => message.created_at >= activeMeeting.startedAt)
        .map((message) => `${message.sender_name}: ${message.body}`)
        .join("\n")
        .slice(-6000);
      const conclusion = await callAi(
        notulis,
        `Buat kesimpulan meeting topik "${activeMeeting.topic}" dari transkrip diskusi berikut. ` +
        "Format: ringkasan 2-3 kalimat, lalu daftar keputusan/langkah berikutnya bernomor. " +
        `Transkrip:\n${sinceStart || "(belum ada diskusi)"}`,
        "kamu notulis meeting kantor Muse. Tulis kesimpulan yang jujur hanya dari transkrip.",
      );
      setMeetingConclusion(conclusion);
      await postChat(`📝 Kesimpulan meeting "${activeMeeting.topic}":\n${conclusion.slice(0, 1400)}`, {
        name: notulis.name,
        username: notulis.username,
        session: `ai:${notulis.username}`,
      });
      const note: MeetingNote = {
        id: crypto.randomUUID(),
        topic: activeMeeting.topic,
        conclusion,
        participants: activeMeeting.participants,
        created_at: new Date().toISOString(),
      };
      let savedToDatabase = false;
      if (supabaseReady) {
        const supabase = getSupabase();
        if (supabase) {
          const { error } = await supabase.from("cs_office_meeting_notes").insert({
            topic: note.topic,
            conclusion: note.conclusion,
            participants: note.participants,
          });
          savedToDatabase = !error;
        }
      }
      setMeetingNotes((current) => {
        const next = [note, ...current].slice(0, 10);
        try { localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(next)); } catch { /* abaikan */ }
        return next;
      });
      setNotesFromDatabase((current) => current || savedToDatabase);
      if (!savedToDatabase && supabaseReady) {
        setChatError(
          "Kesimpulan tersimpan di room diskusi dan browser ini. Agar catatan meeting " +
          "tersimpan bersama di database, admin menjalankan supabase/update-2026-12-17-kantor-dasbor.sql.",
        );
      }
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Gagal menyusun kesimpulan meeting.");
    } finally {
      setMeetingBusy("");
    }
  }

  async function endMeeting() {
    if (!activeMeeting) return;
    await postChat(`🏁 Meeting "${activeMeeting.topic}" selesai. Peserta kembali ke meja masing-masing.`);
    setActiveMeeting(null);
    setMeetingBusy("");
    setBubbleOverride({});
  }

  function downloadNote(note: MeetingNote) {
    const text =
      `Catatan Meeting Kantor AI\nTopik: ${note.topic}\n` +
      `Peserta: ${note.participants.map((name) => `@${name}`).join(", ")}\n` +
      `Waktu: ${new Date(note.created_at).toLocaleString("id-ID")}\n\n${note.conclusion}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `catatan-meeting-${note.created_at.slice(0, 10)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // --- Kantor pelayanan ---
  async function submitService() {
    const text = serviceText.trim();
    if (!text || !layout || serviceBusy) return;
    setServiceBusy(true);
    setServiceAnswer(null);
    setServiceStages([]);
    const lobbyOfficer = agents.find((agent) => agent.isPrimary) || agents[0] || null;
    const route = routeServiceRequest(layout, placed, text);
    const handler = route.agent || lobbyOfficer;
    const stages: string[] = [];
    const pushStage = (stage: string) => {
      stages.push(stage);
      setServiceStages([...stages]);
    };
    try {
      if (lobbyOfficer) {
        setBubbleOverride({ [lobbyOfficer.username]: "📥 Permintaan diterima, sebentar ya…" });
      }
      pushStage(
        `📥 Lobi menerima permintaan${lobbyOfficer ? ` (disambut ${lobbyOfficer.name} @${lobbyOfficer.username})` : ""}.`,
      );
      await wait(1100);
      if (lobbyOfficer) {
        setBubbleOverride({
          [lobbyOfficer.username]: `➡️ Ini urusan ${route.division.icon} ${route.division.name}, saya teruskan ya`,
        });
      }
      pushStage(
        `🧭 Diklasifikasi sebagai "${route.ruleLabel}"${route.matchedKeyword ? ` (kata kunci: ${route.matchedKeyword})` : ""} → diteruskan ke divisi ${route.division.icon} ${route.division.name}.`,
      );
      await wait(1100);
      if (!handler) {
        pushStage("⚠️ Belum ada AI agent aktif yang bisa menangani. Admin mengaktifkan AI di halaman admin.");
        setServiceAnswer("Maaf, kantor pelayanan belum bisa menangani karena belum ada AI agent aktif.");
        return;
      }
      setBubbleOverride({
        [handler.username]: `🔨 ${route.division.name} menangani permintaanmu…`,
      });
      pushStage(
        route.agent
          ? `🔨 Ditangani ${handler.name} @${handler.username} dari divisi ${route.division.name}.`
          : `🔨 Divisi ${route.division.name} belum punya AI bertugas, ditangani petugas lobi ${handler.name} @${handler.username}.`,
      );
      const response = await fetch(`${BASE_PATH}/api/ai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: text,
          tag: handler.username,
          context:
            `kamu petugas divisi ${route.division.name} di kantor pelayanan Muse. ` +
            `Permintaan pengguna masuk lewat lobi dan diteruskan ke divisimu (${route.ruleLabel}). ` +
            "Sambut singkat sebagai petugas divisi itu, lalu bantu atau jawab permintaannya.",
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        reply?: string; error?: string;
      } | null;
      if (!response.ok || !data?.reply) {
        const message = data?.error || "AI divisi gagal menjawab. Coba lagi sebentar.";
        setBubbleOverride({ [handler.username]: "⚠️ Gagal menangani, coba lagi ya" });
        pushStage(`⚠️ Penanganan gagal: ${message}`);
        setServiceAnswer(message);
        return;
      }
      setBubbleOverride({ [handler.username]: "✅ Selesai! Silakan cek jawabannya" });
      pushStage(`✅ Selesai ditangani divisi ${route.division.name}.`);
      setServiceAnswer(data.reply);
      setServiceText("");
      void fetchOfficeAgents().then(setAgents);
    } catch {
      pushStage("⚠️ Gagal menghubungi server AI. Coba lagi sebentar.");
      setServiceAnswer("Gagal menghubungi server AI. Coba lagi sebentar.");
    } finally {
      setServiceBusy(false);
      setTimeout(() => setBubbleOverride({}), 6000);
    }
  }

  function guardClick(action: () => void) {
    if (Date.now() - draggedAtRef.current < 250) return;
    action();
  }

  function selectAgent(agent: OfficeAiAgent) {
    setHighlight(agent.username);
    const item = placed.find((entry) => entry.agent.username === agent.username);
    setSelection(item ? { kind: "agent", placed: item } : { kind: "lobby", agent });
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-office-agent="${agent.username}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    });
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    dragRef.current = { x: event.clientX, y: event.clientY, rotateY, tilt, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
    if (!drag.moved) return;
    setRotateY(Math.max(-24, Math.min(24, drag.rotateY + dx * 0.18)));
    setTilt(Math.max(0, Math.min(18, drag.tilt - dy * 0.12)));
  }
  function onPointerUp() {
    if (dragRef.current?.moved) draggedAtRef.current = Date.now();
    dragRef.current = null;
  }

  const selectedAgent =
    selection?.kind === "agent" ? selection.placed.agent
    : selection?.kind === "lobby" ? selection.agent
    : null;
  const selectedTasks = layout && selectedAgent ? tasksForAgent(layout, selectedAgent) : [];

  function agentRoleLine(agent: OfficeAiAgent): string {
    const mine = placed.filter((item) => item.agent.username === agent.username);
    if (mine.length === 0) return "Lobi";
    const role = mine.find((item) => item.role)?.role;
    const divisions = layout ? agentDivisions(layout, placed, agent) : [];
    return [role, divisions.map((d) => d.name).join(" + ")].filter(Boolean).join(" • ");
  }

  function agentColor(agent: OfficeAiAgent): string {
    return placed.find((item) => item.agent.username === agent.username)?.division.color || "#64748b";
  }

  return (
    <main className="office-page office-dashboard">
      <header className="office-dash-head">
        <div>
          <p className="office-dash-eyebrow">KANTOR AI 3D</p>
          <h1>{layout?.title || "Kantor AI"}</h1>
        </div>
        <div className="office-dash-head-actions">
          <span className="office-live-dot" aria-hidden="true" />
          <span>{loaded ? `${agents.length} agent aktif` : "Memuat…"}</span>
          <Link className="room-back-link" href="/">← Ke chat room</Link>
        </div>
      </header>

      <div className="office-dash-grid">
        {/* Panel kiri: tim agent */}
        <aside className="office-team" aria-label="Tim AI agent">
          <button
            type="button"
            className="office-team-head"
            aria-expanded={teamOpen}
            onClick={() => setTeamOpen((open) => !open)}
          >
            <span>TIM AGENT</span>
            <small>{agents.length} agent {teamOpen ? "▾" : "▸"}</small>
          </button>
          {teamOpen ? (
            <div className="office-team-list">
              {!loaded ? <p className="office-team-empty">Memuat tim…</p> : null}
              {loaded && agents.length === 0 ? (
                <p className="office-team-empty">
                  Belum ada AI agent aktif. Admin mengaktifkan AI di halaman admin.
                </p>
              ) : null}
              {agents.map((agent) => {
                const status = layout ? agentDisplayStatus(layout, agent) : "rest";
                const inMeeting = meetingUsernames.has(agent.username);
                return (
                  <button
                    key={agent.username}
                    type="button"
                    className={`office-team-item ${highlight === agent.username ? "selected" : ""}`}
                    onClick={() => selectAgent(agent)}
                  >
                    <span className="office-team-avatar" style={{ background: agentColor(agent) }}>
                      {initials(agent.name)}
                      <i className={`office-agent-dot ${status === "working" ? "working" : status}`} />
                    </span>
                    <span className="office-team-meta">
                      <strong>{agent.name}{agent.isPrimary ? " ⭐" : ""}</strong>
                      <small>{agentRoleLine(agent)}</small>
                      <small>@{agent.username}</small>
                    </span>
                    <span className={`office-status-pill ${status}`}>
                      {inMeeting ? "🤝 Meeting" : OFFICE_AGENT_STATUS_LABEL[status]}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {layout ? (
            <div className="office-team-legend" aria-label="Divisi">
              {layout.divisions.map((division) => (
                <span key={division.id}>
                  <i style={{ background: division.color }} aria-hidden="true" />
                  {division.icon} {division.name}
                </span>
              ))}
            </div>
          ) : null}
        </aside>

        {/* Tengah: lantai kantor isometrik */}
        <section className="office-stage" aria-label="Lantai kantor">
          <div className="office-stage-bar">
            <span>
              {activeMeeting
                ? `🤝 Meeting berlangsung di ${meetingRoom?.room.name || "ruang rapat"}: ${activeMeeting.topic}`
                : "Seret untuk memutar • klik agent atau ruangan untuk info"}
            </span>
            <span className="office-stage-controls">
              <button type="button" className="mini-btn" onClick={() => setRotateY((v) => Math.max(-24, v - 8))}>⟲</button>
              <button type="button" className="mini-btn" onClick={() => setRotateY((v) => Math.min(24, v + 8))}>⟳</button>
              <button type="button" className="mini-btn" onClick={() => setZoom((v) => Math.max(0.6, +(v - 0.12).toFixed(2)))}>−</button>
              <button type="button" className="mini-btn" onClick={() => setZoom((v) => Math.min(1.4, +(v + 0.12).toFixed(2)))}>+</button>
              <button
                type="button"
                className="mini-btn"
                onClick={() => { setRotateY(-6); setTilt(4); setZoom(1); }}
              >
                Reset
              </button>
            </span>
          </div>

          {!layout ? (
            <p className="hint office-loading">Membangun kantor...</p>
          ) : (
            <div
              className="office-viewport"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              <div
                className="office-world"
                style={{ transform: `rotateX(${tilt}deg) rotateY(${rotateY}deg) scale(${zoom})` }}
              >
                <div className="office-floorplan">
                  {layout.buildings.map((building) => (
                    <section key={building.id} className="office-wing" aria-label={building.name}>
                      <div className="office-wing-head">
                        <strong>{building.name}</strong>
                        <small>{building.floors} lantai • {building.rooms.length} ruangan</small>
                      </div>
                      <div className="office-rooms">
                        {building.rooms.map((room) => {
                          const division =
                            layout.divisions.find((d) => d.id === room.divisionId) ||
                            layout.divisions[0];
                          const isMeetingRoom =
                            meetingRoom?.building.id === building.id
                            && meetingRoom?.room.id === room.id;
                          const roomAgents = placed.filter(
                            (item) =>
                              item.building.id === building.id
                              && item.room.id === room.id
                              // Peserta meeting berkumpul di ruang rapat.
                              && !(activeMeeting && meetingUsernames.has(item.agent.username)),
                          );
                          const meetingAgents = isMeetingRoom && activeMeeting
                            ? agents.filter((agent) => meetingUsernames.has(agent.username))
                            : [];
                          return (
                            <div
                              key={room.id}
                              className={`office-room ${isMeetingRoom ? "meeting-room" : ""} ${meetingAgents.length ? "meeting-live" : ""}`}
                              style={{ ["--division" as string]: division.color }}
                            >
                              <RoomFurniture meeting={isMeetingRoom} />
                              <button
                                type="button"
                                className="office-room-head"
                                onClick={() =>
                                  guardClick(() =>
                                    setSelection({
                                      kind: "room",
                                      buildingName: building.name,
                                      roomName: room.name,
                                      divisionName: division.name,
                                      floor: room.floor,
                                      agents: placed.filter(
                                        (item) => item.building.id === building.id && item.room.id === room.id,
                                      ),
                                    }),
                                  )
                                }
                              >
                                <span aria-hidden="true">{isMeetingRoom ? "🤝" : division.icon}</span>
                                <span className="office-room-name">{room.name}</span>
                                <small>{division.name} • L{room.floor}</small>
                              </button>
                              <div className="office-room-agents">
                                {meetingAgents.map((agent, index) => (
                                  <AgentFigure
                                    key={`meeting-${agent.username}`}
                                    agent={agent}
                                    color={agentColor(agent)}
                                    bubble={bubbleFor(agent, index)}
                                    divisionsCount={agentDivisions(layout, placed, agent).length}
                                    highlighted={highlight === agent.username}
                                    inMeeting
                                    onSelect={() => guardClick(() => selectAgent(agent))}
                                  />
                                ))}
                                {roomAgents.map((item, index) => (
                                  <AgentFigure
                                    key={item.agent.username}
                                    agent={item.agent}
                                    color={division.color}
                                    role={item.role}
                                    bubble={bubbleFor(item.agent, index)}
                                    divisionsCount={agentDivisions(layout, placed, item.agent).length}
                                    highlighted={highlight === item.agent.username}
                                    onSelect={() =>
                                      guardClick(() => {
                                        setHighlight(item.agent.username);
                                        setSelection({ kind: "agent", placed: item });
                                      })
                                    }
                                  />
                                ))}
                                {meetingAgents.length === 0 && roomAgents.length === 0 ? (
                                  <span className="office-empty-desk" aria-hidden="true">
                                    {isMeetingRoom ? (
                                      <small>Meja rapat siap dipakai meeting</small>
                                    ) : (
                                      <>
                                        <Desk empty />
                                        <small>Meja kosong</small>
                                      </>
                                    )}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}

                  {lobby.some((agent) => !(activeMeeting && meetingUsernames.has(agent.username))) ? (
                    <section className="office-wing office-lobby-wing" aria-label="Lobi">
                      <div className="office-wing-head">
                        <strong>🛋️ Lobi</strong>
                        <small>AI aktif belum ditempatkan admin</small>
                      </div>
                      <div className="office-lobby-agents">
                        {lobby
                          .filter((agent) => !(activeMeeting && meetingUsernames.has(agent.username)))
                          .map((agent, index) => (
                            <AgentFigure
                              key={agent.username}
                              agent={agent}
                              color="#64748b"
                              bubble={bubbleFor(agent, index + 1)}
                              highlighted={highlight === agent.username}
                              onSelect={() => guardClick(() => selectAgent(agent))}
                            />
                          ))}
                      </div>
                    </section>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {selection ? (
            <section className="office-info" aria-live="polite">
              <button type="button" className="office-info-close" aria-label="Tutup info" onClick={() => setSelection(null)}>✕</button>
              {selectedAgent ? (
                <>
                  <h2>
                    {selectedAgent.name}{" "}
                    <span className="office-info-username">@{selectedAgent.username}</span>
                  </h2>
                  <p>
                    {layout
                      ? `${OFFICE_AGENT_STATUS_LABEL[agentDisplayStatus(layout, selectedAgent)]} • ${agentRoleLine(selectedAgent)}`
                      : ""}
                    {selectedAgent.isPrimary ? " • AI utama, menjawab @muse dan @ai." : ""}
                    {meetingUsernames.has(selectedAgent.username) ? " • Sedang meeting di ruang rapat." : ""}
                  </p>
                  <h3 className="office-info-tasks-title">Tugas dari admin</h3>
                  <TaskList tasks={selectedTasks} />
                  <div className="office-info-actions">
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => {
                        setChatDraft(`@${selectedAgent.username} `);
                        chatInputRef.current?.focus();
                      }}
                    >
                      💬 Tag @{selectedAgent.username} di diskusi kantor
                    </button>
                    <Link
                      className="ghost-btn office-tag-btn"
                      href={`/?room=${OFFICE_DISCUSSION_ROOM_CODE}`}
                    >
                      Buka room {OFFICE_DISCUSSION_ROOM_CODE} di chat utama
                    </Link>
                  </div>
                </>
              ) : selection.kind === "room" ? (
                <>
                  <h2>{selection.roomName}</h2>
                  <p>
                    {selection.buildingName} lantai {selection.floor} • Divisi {selection.divisionName} •{" "}
                    {selection.agents.length
                      ? `${selection.agents.length} AI agent bertugas di sini: ${selection.agents.map((a) => `@${a.agent.username}`).join(", ")}`
                      : "belum ada AI agent ditempatkan di ruangan ini."}
                  </p>
                  {selection.agents.map((item) => (
                    <div key={item.agent.username}>
                      <h3 className="office-info-tasks-title">
                        {item.agent.name} <span className="office-info-username">@{item.agent.username}</span>
                      </h3>
                      <TaskList tasks={layout ? tasksForAgent(layout, item.agent) : []} />
                    </div>
                  ))}
                </>
              ) : null}
            </section>
          ) : (
            <p className="office-tip">
              Klik agent di panel tim atau di lantai kantor untuk menyorot dan melihat tugasnya.
              Balon chat menunjukkan tugas dan kebutuhan AI, diatur admin.
              {!fromDatabase && loaded
                ? " Tata letak bawaan ditampilkan; admin menjalankan SQL kantor terbaru lalu mengatur dari halaman admin."
                : ""}
            </p>
          )}
        </section>

        {/* Kanan: statistik, meeting, diskusi, pelayanan */}
        <div className="office-side">
          <section className="office-stats" aria-label="Statistik kantor">
            <div>
              <strong>{stats.doneToday}</strong>
              <small>tugas selesai hari ini</small>
            </div>
            <div>
              <strong>{stats.working}</strong>
              <small>agent bekerja</small>
            </div>
            <div>
              <strong>{stats.standby + stats.rest}</strong>
              <small>siaga / rehat</small>
            </div>
            <div>
              <strong>{relativeTime(stats.lastActivity)}</strong>
              <small>aktivitas terakhir</small>
            </div>
          </section>

          <section className="office-panel office-meeting" aria-label="Meeting ruang rapat">
            <h2>🤝 Meeting {meetingRoom ? `di ${meetingRoom.room.name}` : "ruang rapat"}</h2>
            {!activeMeeting ? (
              <>
                <input
                  value={meetingTopic}
                  maxLength={160}
                  placeholder="Topik meeting, mis. Rencana fitur minggu ini"
                  aria-label="Topik meeting"
                  onChange={(event) => setMeetingTopic(event.target.value)}
                />
                <div className="office-meeting-participants" aria-label="Peserta meeting">
                  {agents.map((agent) => (
                    <label key={agent.username}>
                      <input
                        type="checkbox"
                        checked={meetingParticipants.includes(agent.username)}
                        onChange={() => toggleParticipant(agent.username)}
                      />
                      <span style={{ background: agentColor(agent) }}>{initials(agent.name)}</span>
                      {agent.name}
                    </label>
                  ))}
                  {agents.length === 0 ? <small>Belum ada AI agent aktif.</small> : null}
                </div>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={!meetingTopic.trim() || meetingParticipants.length === 0 || Boolean(meetingBusy)}
                  onClick={() => void startMeeting()}
                >
                  Mulai meeting
                </button>
                <p className="office-panel-hint">
                  Peserta berkumpul di ruang rapat dan menanggapi topik bergiliran;
                  diskusinya berjalan di panel diskusi kantor di bawah.
                </p>
              </>
            ) : (
              <>
                <p className="office-meeting-live">
                  <strong>Topik:</strong> {activeMeeting.topic}
                  <br />
                  <small>
                    Peserta: {activeMeeting.participants.map((name) => `@${name}`).join(", ")} •
                    mulai {clockTime(activeMeeting.startedAt)}
                  </small>
                </p>
                {meetingBusy ? <p className="office-panel-hint" aria-live="polite">⏳ {meetingBusy}</p> : null}
                {meetingConclusion ? (
                  <div className="office-meeting-conclusion">
                    <strong>📝 Kesimpulan</strong>
                    <p>{meetingConclusion}</p>
                  </div>
                ) : null}
                <div className="office-meeting-actions">
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={Boolean(meetingBusy)}
                    onClick={() => void concludeMeeting()}
                  >
                    📝 Buat & simpan kesimpulan
                  </button>
                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={Boolean(meetingBusy)}
                    onClick={() => void endMeeting()}
                  >
                    🏁 Selesai meeting
                  </button>
                </div>
                <p className="office-panel-hint">
                  Ikut diskusi lewat panel diskusi di bawah, tag peserta dengan @username
                  untuk meminta tanggapannya.
                </p>
              </>
            )}
            {meetingNotes.length > 0 ? (
              <div className="office-meeting-notes">
                <h3>Catatan meeting {notesFromDatabase ? "(tersimpan di database)" : "(tersimpan di browser ini)"}</h3>
                {meetingNotes.slice(0, 3).map((note) => (
                  <article key={note.id}>
                    <strong>{note.topic}</strong>
                    <small>
                      {new Date(note.created_at).toLocaleString("id-ID")} •{" "}
                      {note.participants.map((name) => `@${name}`).join(", ")}
                    </small>
                    <p>{note.conclusion}</p>
                    <button type="button" className="mini-btn" onClick={() => downloadNote(note)}>
                      ⬇ Unduh catatan (TXT)
                    </button>
                  </article>
                ))}
              </div>
            ) : null}
          </section>

          <section className="office-panel office-discussion" aria-label="Diskusi kantor via chat room">
            <h2>💬 {OFFICE_DISCUSSION_ROOM_TITLE}</h2>
            <p className="office-panel-hint">
              Room chat <code>{OFFICE_DISCUSSION_ROOM_CODE}</code>, pesan yang sama dengan
              chat room utama. Tag @muse, @ai, atau @username AI untuk memanggil agent.
              {!supabaseReady ? " Mode demo lokal: pesan hanya di browser ini." : ""}
            </p>
            <div className="office-chat-list" ref={chatListRef} aria-live="polite">
              {!chatReady ? <p className="office-chat-empty">Memuat diskusi…</p> : null}
              {chatReady && chatMessages.length === 0 ? (
                <p className="office-chat-empty">
                  Belum ada pesan. Mulai diskusi, atau tag @{agents[0]?.username || "muse"} untuk menyapa AI.
                </p>
              ) : null}
              {chatMessages.map((message) => {
                const mine = message.sender_session === chatSessionRef.current;
                const fromAi = message.sender_session?.startsWith("ai");
                return (
                  <div key={message.id} className={`office-chat-msg ${mine ? "mine" : ""} ${fromAi ? "ai" : ""}`}>
                    <small>
                      <strong>{message.sender_name}</strong>
                      {message.sender_username ? ` @${message.sender_username}` : ""}
                      {" • "}{clockTime(message.created_at)}
                    </small>
                    <p>{message.recalled ? "Pesan ditarik." : message.body}</p>
                  </div>
                );
              })}
              {aiTypingName ? (
                <p className="office-chat-typing">{aiTypingName} sedang mengetik…</p>
              ) : null}
            </div>
            {chatError ? <p className="office-chat-error" role="alert">{chatError}</p> : null}
            <div className="office-chat-form">
              <input
                className="office-chat-name"
                value={chatName}
                maxLength={40}
                aria-label="Nama kamu di diskusi"
                placeholder="Nama kamu"
                onChange={(event) => setChatName(event.target.value)}
              />
              <input
                ref={chatInputRef}
                value={chatDraft}
                maxLength={1000}
                aria-label="Pesan diskusi kantor"
                placeholder="Tulis pesan, tag @username AI…"
                onChange={(event) => setChatDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void sendChat();
                }}
              />
              <button
                type="button"
                className="primary-btn"
                disabled={!chatDraft.trim() || Boolean(aiTypingName)}
                onClick={() => void sendChat()}
              >
                Kirim
              </button>
            </div>
            <div className="office-chat-tags" aria-label="Tag AI agent">
              {agents.map((agent) => (
                <button
                  key={agent.username}
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    setChatDraft(`@${agent.username} `);
                    chatInputRef.current?.focus();
                  }}
                >
                  @{agent.username}
                </button>
              ))}
            </div>
          </section>

          <details className="office-panel office-service">
            <summary>🛎️ Kantor Pelayanan (lobi → divisi)</summary>
            <p>
              Tulis permintaanmu: masuk ke <strong>lobi</strong> dulu, diklasifikasi, lalu
              diteruskan ke <strong>divisi terkait</strong> dan ditangani AI agent divisi itu.
            </p>
            <div className="office-service-form">
              <input
                value={serviceText}
                maxLength={500}
                placeholder="Mis. tolong buatkan poster acara"
                aria-label="Permintaan layanan"
                onChange={(event) => setServiceText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void submitService();
                }}
              />
              <button
                type="button"
                className="primary-btn"
                disabled={serviceBusy || !serviceText.trim() || !layout}
                onClick={() => void submitService()}
              >
                {serviceBusy ? "Memproses…" : "Kirim ke lobi"}
              </button>
            </div>
            {serviceStages.length > 0 ? (
              <ol className="office-service-stages">
                {serviceStages.map((stage, index) => (
                  <li key={index}>{stage}</li>
                ))}
              </ol>
            ) : null}
            {serviceAnswer ? (
              <div className="office-service-answer" aria-live="polite">
                <strong>Jawaban petugas:</strong>
                <p>{serviceAnswer}</p>
              </div>
            ) : null}
          </details>
        </div>
      </div>
    </main>
  );
}
