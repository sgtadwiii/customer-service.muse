"use client";

// Kantor AI 3D (rute /kantor): dunia mini perusahaan virtual yang
// selalu hidup, dibangun dengan Three.js (lihat office3d/).
// Kamera isometrik ortografik, gedung cutaway tanpa atap, sepuluh
// area departemen terhubung koridor, NPC berjalan antar ruangan
// dengan navigasi waypoint, duduk mengetik, berpikir, berbicara,
// meeting, dan istirahat kopi.
//
// NPC adalah wujud AI agent itu sendiri, bukan karakter terpisah:
// sebagian NPC dikendalikan AI agent asli dari admin (dipilih admin
// di /admin bagian Kendali NPC), memakai nama, username, peran,
// divisi, tugas, dan status aslinya, bisa ditag dan diinstruksikan.
// Sebagian lain NPC simulasi dengan rutinitas otomatis, ditandai
// jujur sebagai simulasi. Menambah/menonaktifkan/mengubah AI agent
// di admin mengubah NPC-nya di kantor secara realtime.
//
// Pemilik memberi instruksi ke CEO Agent; CEO membagikan pekerjaan
// ke NPC tim (memakai AI asli bila tersedia, simulasi jujur bila
// belum). Diskusi kantor memakai room KANTOR-AI yang sama dengan
// chat room utama, meeting berjalan di ruang rapat, dan kantor
// pelayanan lobi -> divisi tetap dipertahankan.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  OFFICE_DISCUSSION_ROOM_CODE,
  OFFICE_DISCUSSION_ROOM_TITLE,
  OFFICE_TASK_STATUS_LABEL,
  agentDivisions,
  fetchOfficeAgents,
  fetchOfficeLayout,
  findMeetingRoom,
  lobbyAgent,
  placeAgents,
  routeServiceRequest,
  subscribeOfficeLayout,
  tasksForAgent,
  type OfficeAiAgent,
  type OfficeLayout,
} from "@/lib/office";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { loadProfile } from "@/lib/profile";
import {
  AREA_BY_ID,
  WORK_STATUS_COLOR,
  WORK_STATUS_LABEL,
  buildNpcDefs,
  npcByUsername,
  type NpcDef,
} from "./office3d/model";
import OfficeWorld, { type OfficeWorldHandle } from "./office3d/OfficeWorld";
import type { SimSnapshot } from "./office3d/simulation";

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

type ActiveMeeting = { topic: string; participants: string[]; startedAt: string };
type LogEntry = { at: string; icon: string; text: string };
type PanelTab = "log" | "ceo" | "diskusi" | "meeting" | "pelayanan";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const NOTES_STORAGE_KEY = "muse-office-meeting-notes-v1";

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "").join("") || "AI";
}

function mentionsFrom(body: string): string[] {
  return Array.from(new Set(
    Array.from(body.matchAll(/@([a-z0-9_]{3,24})/gi)).map((m) => m[1].toLowerCase()),
  )).slice(0, 20);
}

function clockTime(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
    : "";
}

function simClock(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Pembagian tugas cadangan berbasis kata kunci (simulasi jujur). */
function distributeByKeywords(
  instruction: string,
  defs: NpcDef[],
): Array<{ npcId: string; title: string }> {
  const text = instruction.toLowerCase();
  const rules: Array<[RegExp, string, string]> = [
    [/desain|poster|logo|gambar|tampilan|ui\b/, "Designer", "Desain materi untuk instruksi pemilik"],
    [/frontend|halaman|layout|animasi/, "Frontend Developer", "Kerjakan bagian frontend instruksi pemilik"],
    [/backend|api|database|supabase|server/, "Backend Developer", "Kerjakan bagian backend instruksi pemilik"],
    [/kode|fitur|bug|error|aplikasi|website/, "Developer", "Implementasikan instruksi pemilik"],
    [/riset|research|tren|banding/, "Research", "Riset pendukung instruksi pemilik"],
    [/data|analisis|statistik|laporan/, "Data Analyst", "Analisis data untuk instruksi pemilik"],
    [/marketing|promosi|iklan|pengguna baru/, "Marketing", "Promosikan hasil instruksi pemilik"],
    [/konten|video|naskah/, "Content Creator", "Buat konten untuk instruksi pemilik"],
    [/tulis|artikel|dokumentasi|pengumuman/, "Writer", "Tulis materi instruksi pemilik"],
    [/aman|keamanan|security|audit/, "Security", "Periksa keamanan instruksi pemilik"],
    [/jadwal|rencana|proyek|sprint/, "Project Manager", "Susun rencana kerja instruksi pemilik"],
  ];
  const assignments: Array<{ npcId: string; title: string }> = [];
  for (const [pattern, role, title] of rules) {
    if (!pattern.test(text)) continue;
    const npc = defs.find((def) => def.role === role);
    if (npc && !assignments.some((item) => item.npcId === npc.id)) {
      assignments.push({ npcId: npc.id, title: `${title}: ${instruction.slice(0, 80)}` });
    }
    if (assignments.length >= 5) break;
  }
  if (assignments.length === 0) {
    for (const role of ["Project Manager", "Developer", "Designer"]) {
      const npc = defs.find((def) => def.role === role);
      if (npc) {
        assignments.push({
          npcId: npc.id,
          title: `Tindak lanjuti instruksi pemilik: ${instruction.slice(0, 80)}`,
        });
      }
    }
  }
  return assignments;
}

export default function Office3D() {
  const [layout, setLayout] = useState<OfficeLayout | null>(null);
  const [fromDatabase, setFromDatabase] = useState(false);
  const [agents, setAgents] = useState<OfficeAiAgent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tab, setTab] = useState<PanelTab>("log");
  const [sessionLog, setSessionLog] = useState<LogEntry[]>([]);
  const worldRef = useRef<OfficeWorldHandle | null>(null);

  // --- Instruksi pemilik ke CEO ---
  const [instruction, setInstruction] = useState("");
  const [instructionBusy, setInstructionBusy] = useState(false);
  const [instructionPlan, setInstructionPlan] = useState<string[]>([]);
  const [directTask, setDirectTask] = useState("");

  // --- Diskusi kantor (room KANTOR-AI) ---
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

  // --- Kantor pelayanan lobi -> divisi ---
  const [serviceText, setServiceText] = useState("");
  const [serviceBusy, setServiceBusy] = useState(false);
  const [serviceStages, setServiceStages] = useState<string[]>([]);
  const [serviceAnswer, setServiceAnswer] = useState<string | null>(null);

  const pushLog = useCallback((icon: string, text: string) => {
    setSessionLog((current) =>
      [{ at: new Date().toISOString(), icon, text }, ...current].slice(0, 40));
  }, []);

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
    const unsubscribe = subscribeOfficeLayout((next) => {
      setLayout(next);
      setFromDatabase(true);
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!layout || !loaded || meetingDefaultsApplied) return;
    setMeetingTopic(layout.meeting.topic);
    const defaults = layout.meeting.participantUsernames.filter((username) =>
      agents.some((agent) => agent.username === username));
    setMeetingParticipants(defaults.length ? defaults : agents.map((a) => a.username));
    setMeetingDefaultsApplied(true);
  }, [layout, loaded, agents, meetingDefaultsApplied]);

  const defs = useMemo(() => buildNpcDefs(layout, agents), [layout, agents]);
  const { placed } = useMemo(
    () => (layout ? placeAgents(layout, agents) : { placed: [] }),
    [layout, agents],
  );
  const meetingRoom = useMemo(() => (layout ? findMeetingRoom(layout) : null), [layout]);
  const selected = defs.find((def) => def.id === selectedId) || null;
  const selectedSnap = selected ? snapshot?.npcs[selected.id] : undefined;
  const selectedAgent = selected?.username
    ? agents.find((agent) => agent.username === selected.username) || null
    : null;
  const ceoDef = defs.find((def) => def.role === "CEO") || defs[0] || null;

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
    return {
      totalNpc: defs.length,
      realAgents: agents.length,
      simNpc: defs.filter((def) => !def.real).length,
      active: snapshot?.agentsActive ?? 0,
      done: doneToday + (snapshot?.tasksDoneSession ?? 0),
      running: snapshot?.tasksRunning ?? 0,
      clock: simClock(snapshot?.clockMinutes ?? 8 * 60 + 5),
    };
  }, [layout, defs, agents, snapshot]);

  const logEntries = useMemo<LogEntry[]>(() => {
    const entries: LogEntry[] = [...sessionLog];
    for (const message of chatMessages.slice(-10)) {
      entries.push({
        at: message.created_at,
        icon: message.sender_session?.startsWith("ai") ? "🤖" : "💬",
        text: `${message.sender_name}: ${message.recalled ? "pesan ditarik" : message.body.slice(0, 90)}`,
      });
    }
    for (const note of meetingNotes.slice(0, 3)) {
      entries.push({ at: note.created_at, icon: "📝", text: `Kesimpulan meeting: ${note.topic}` });
    }
    return entries
      .filter((entry) => Number.isFinite(Date.parse(entry.at)))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 30);
  }, [sessionLog, chatMessages, meetingNotes]);

  function selectNpc(npcId: string, focus = true) {
    setSelectedId(npcId);
    if (focus) worldRef.current?.focusNpc(npcId);
  }

  // --- Chat diskusi kantor ---
  const appendChat = useCallback((message: ChatMessage) => {
    setChatMessages((current) =>
      current.some((item) => item.id === message.id)
        ? current
        : [...current, message].slice(-120));
  }, []);

  useEffect(() => {
    const profile = loadProfile();
    setChatUsername(profile.username);
    setChatName(profile.displayName || localStorage.getItem("cs-muse-room-name") || "Pemilik Kantor");
    chatSessionRef.current = sessionStorage.getItem("muse-anon-session") || crypto.randomUUID();
    sessionStorage.setItem("muse-anon-session", chatSessionRef.current);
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
      } else if (existing.password_salt && !cancelled) {
        setChatError(
          `Room diskusi ${OFFICE_DISCUSSION_ROOM_CODE} sedang terkunci kata sandi. ` +
          "Buka lewat chat room utama untuk memasukkan kata sandinya.",
        );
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
      if (error) setChatError("Diskusi kantor belum bisa dimuat. Coba muat ulang halaman.");
      else if (data) setChatMessages((data as ChatMessage[]).slice().reverse());
      setChatReady(true);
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
  }, [chatMessages, aiTypingName, tab]);

  const postChat = useCallback(async (
    body: string,
    sender?: { name: string; username?: string; session?: string },
  ): Promise<ChatMessage | null> => {
    const senderName = sender?.name || chatName.trim() || "Pemilik Kantor";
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

  /** Panggil satu AI agent asli lewat /api/ai. */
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

  /** AI asli menjawab di room diskusi; NPC-nya berstatus berkomunikasi. */
  const aiReplyInChat = useCallback(async (
    agent: OfficeAiAgent,
    question: string,
    context?: string,
  ): Promise<string> => {
    setAiTypingName(agent.name);
    worldRef.current?.setExternal(
      agent.username, "💬 Menjawab di diskusi kantor…", "COMMUNICATING", 20,
    );
    try {
      const reply = await callAi(agent, question, context);
      await postChat(reply.slice(0, 1500), {
        name: agent.name,
        username: agent.username,
        session: `ai:${agent.username}`,
      });
      worldRef.current?.setExternal(agent.username, "✅ Selesai menjawab", "COMPLETED", 4);
      void fetchOfficeAgents().then(setAgents);
      return reply;
    } catch (error) {
      worldRef.current?.setExternal(
        agent.username,
        `⚠️ ${error instanceof Error ? error.message.slice(0, 60) : "AI error"}`,
        "ERROR", 6,
      );
      throw error;
    } finally {
      setAiTypingName("");
    }
  }, [callAi, postChat]);

  async function sendChat() {
    const body = chatDraft.trim();
    if (!body || aiTypingName) return;
    localStorage.setItem("cs-muse-room-name", chatName.trim() || "Pemilik Kantor");
    setChatDraft("");
    setChatError("");
    const sent = await postChat(body);
    if (!sent) {
      setChatDraft(body);
      return;
    }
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
        activeMeeting && activeMeeting.participants.includes(agent.username)
          ? `kamu sedang meeting di ruang rapat kantor. Topik meeting: ${activeMeeting.topic}. Jawab sebagai peserta meeting.`
          : "kamu AI agent di kantor Muse, sedang diskusi di room Diskusi Kantor AI.",
      );
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "AI gagal menjawab.");
    }
  }

  // --- Instruksi pemilik ke CEO ---
  async function sendOwnerInstruction() {
    const text = instruction.trim();
    if (!text || instructionBusy || !ceoDef) return;
    setInstructionBusy(true);
    setInstructionPlan([]);
    setChatError("");
    pushLog("👑", `Instruksi pemilik ke CEO: ${text.slice(0, 90)}`);
    await postChat(`👑 Instruksi pemilik untuk CEO: ${text}`);
    worldRef.current?.setExternal(ceoDef.id, "👑 Menerima instruksi pemilik…", "THINKING", 8);
    selectNpc(ceoDef.id);

    let assignments: Array<{ npcId: string; title: string }> = [];
    let planSource = "";
    const ceoAgent = ceoDef.username
      ? agents.find((agent) => agent.username === ceoDef.username) || null
      : null;
    if (ceoAgent) {
      try {
        const team = defs
          .filter((def) => def.id !== ceoDef.id)
          .map((def) => `${def.role} (${def.name}${def.real ? ` @${def.username}, AI asli` : ", simulasi"})`)
          .join("; ");
        const reply = await callAi(
          ceoAgent,
          `Pemilik kantor memberi instruksi: "${text}". Kamu CEO Agent. ` +
          `Bagikan pekerjaan ke tim berikut: ${team}. ` +
          "Jawab HANYA baris-baris format persis: Peran | tugas singkat. " +
          "Maksimal 6 baris, peran harus persis dari daftar tim, tugas konkret dalam bahasa Indonesia.",
          "kamu CEO Agent kantor Muse yang membagikan pekerjaan pemilik ke NPC agent tim.",
        );
        for (const line of reply.split("\n")) {
          const [rolePart, ...rest] = line.split("|");
          const role = rolePart.replace(/^[-*\d.\s]+/, "").trim();
          const title = rest.join("|").trim();
          const npc = defs.find(
            (def) => def.role.toLowerCase() === role.toLowerCase() && def.id !== ceoDef.id,
          );
          if (npc && title && !assignments.some((item) => item.npcId === npc.id)) {
            assignments.push({ npcId: npc.id, title: title.slice(0, 120) });
          }
        }
        if (assignments.length > 0) planSource = `dibagikan ${ceoAgent.name} @${ceoAgent.username} (AI asli)`;
      } catch {
        assignments = [];
      }
    }
    if (assignments.length === 0) {
      assignments = distributeByKeywords(text, defs);
      planSource = ceoAgent
        ? "pembagian cadangan berbasis kata kunci (CEO AI tidak memberi format yang terbaca)"
        : "simulasi pembagian tugas (CEO belum dikendalikan AI asli; admin bisa memilihnya di /admin)";
    }

    const planLines = assignments.map((assignment) => {
      const npc = defs.find((def) => def.id === assignment.npcId);
      return `${npc?.role || assignment.npcId} — ${npc?.name || ""}${npc?.real ? ` @${npc.username}` : " (simulasi)"}: ${assignment.title}`;
    });
    setInstructionPlan([`Rencana ${planSource}:`, ...planLines]);
    await postChat(
      `📋 Pembagian tugas CEO (${planSource}):\n${planLines.join("\n")}`,
      ceoAgent
        ? { name: ceoAgent.name, username: ceoAgent.username, session: `ai:${ceoAgent.username}` }
        : undefined,
    );
    worldRef.current?.distributeFromCeo(assignments);
    setInstruction("");
    setInstructionBusy(false);

    // NPC berkendali AI asli benar-benar mengerjakan tugasnya dan
    // melaporkan hasil ke diskusi kantor (maksimal 3 agar hemat token).
    const realAssignments = assignments
      .map((assignment) => ({
        assignment,
        npc: defs.find((def) => def.id === assignment.npcId),
      }))
      .filter((item) => item.npc?.real && item.npc.username)
      .slice(0, 3);
    for (const { assignment, npc } of realAssignments) {
      if (!npc?.username) continue;
      const agent = agents.find((item) => item.username === npc.username);
      if (!agent) continue;
      try {
        await aiReplyInChat(
          agent,
          `Tugasmu dari CEO untuk instruksi pemilik "${text}": ${assignment.title}. ` +
          "Kerjakan sekarang dan laporkan hasilnya ringkas (maksimal 5 kalimat), " +
          "sebutkan langkah konkret yang kamu lakukan atau hasilkan.",
          `kamu ${npc.role} di kantor Muse, menerima tugas dari CEO Agent.`,
        );
      } catch {
        // Error sudah tampil sebagai status ERROR di NPC + log.
      }
    }
  }

  /** Instruksi langsung ke NPC terpilih. */
  async function sendDirectTask() {
    const text = directTask.trim();
    if (!text || !selected) return;
    setDirectTask("");
    worldRef.current?.assignTask(selected.id, text);
    pushLog("📋", `Instruksi langsung ke ${selected.name} (${selected.role}): ${text.slice(0, 80)}`);
    if (selectedAgent) {
      try {
        await aiReplyInChat(
          selectedAgent,
          `Instruksi langsung untukmu sebagai ${selected.role}: ${text}. ` +
          "Kerjakan dan laporkan hasilnya ringkas.",
          `kamu ${selected.role} di kantor Muse.`,
        );
      } catch (error) {
        setChatError(error instanceof Error ? error.message : "AI gagal menjawab.");
      }
    }
  }

  // --- Meeting ---
  function toggleParticipant(username: string) {
    setMeetingParticipants((current) =>
      current.includes(username)
        ? current.filter((item) => item !== username)
        : [...current, username]);
  }

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
    // NPC peserta berjalan berkumpul ke ruang rapat.
    worldRef.current?.setMeeting(participants.map((agent) => agent.username), topic);
    pushLog("🤝", `Meeting dimulai: ${topic} (${participants.length} peserta)`);
    setMeetingBusy("Peserta berjalan ke ruang rapat…");
    await postChat(
      `🤝 Meeting dimulai di Meeting Room — Topik: ${topic} • ` +
      `Peserta: ${participants.map((agent) => `@${agent.username}`).join(" ")}`,
    );
    await wait(2600);
    for (const agent of participants) {
      setMeetingBusy(`${agent.name} menyampaikan pendapat…`);
      const divisions = layout ? agentDivisions(layout, placed, agent) : [];
      try {
        await aiReplyInChat(
          agent,
          `Meeting topik: ${topic}. Sampaikan pendapatmu singkat (maksimal 4 kalimat) ` +
          "dari sudut pandang divisimu, tanggapi pendapat peserta sebelumnya bila ada, " +
          "dan usulkan satu langkah konkret.",
          `kamu peserta meeting kantor Muse${divisions.length ? ` dari divisi ${divisions.map((d) => d.name).join(" + ")}` : ""}.`,
        );
      } catch (error) {
        await postChat(
          `⚠️ ${agent.name} gagal menanggapi: ${error instanceof Error ? error.message : "AI error"}`,
        );
      }
      await wait(500);
    }
    setMeetingBusy("");
  }

  async function concludeMeeting() {
    if (!activeMeeting || meetingBusy) return;
    const participants = agents.filter((agent) =>
      activeMeeting.participants.includes(agent.username));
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
      pushLog("📝", `Kesimpulan meeting disimpan: ${note.topic}`);
      if (!savedToDatabase && supabaseReady) {
        setChatError(
          "Kesimpulan tersimpan di room diskusi dan browser ini. Agar catatan meeting " +
          "tersimpan bersama di database, admin menjalankan supabase/update-2026-12-17-kantor-cs.sql.",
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
    pushLog("🏁", `Meeting selesai: ${activeMeeting.topic}`);
    worldRef.current?.endMeeting();
    setActiveMeeting(null);
    setMeetingBusy("");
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
    const lobbyOfficer = lobbyAgent(layout, agents);
    const route = routeServiceRequest(layout, placed, text);
    const handler = route.agent || lobbyOfficer;
    const stages: string[] = [];
    const pushStage = (stage: string) => {
      stages.push(stage);
      setServiceStages([...stages]);
    };
    const npcIdOf = (agent: OfficeAiAgent | null) =>
      agent ? npcByUsername(defs, agent.username)?.id : undefined;
    try {
      const lobbyNpc = npcIdOf(lobbyOfficer);
      if (lobbyNpc) {
        worldRef.current?.setExternal(lobbyNpc, "📥 Permintaan diterima, sebentar ya…", "COMMUNICATING", 8);
        selectNpc(lobbyNpc);
      }
      pushStage(
        `📥 Lobi menerima permintaan${lobbyOfficer ? ` (disambut ${lobbyOfficer.name} @${lobbyOfficer.username})` : ""}.`,
      );
      pushLog("📥", `Permintaan pelayanan masuk ke lobi: ${text.slice(0, 70)}`);
      await wait(1100);
      if (lobbyNpc) {
        worldRef.current?.setExternal(
          lobbyNpc,
          `➡️ Ini urusan ${route.division.icon} ${route.division.name}, saya teruskan ya`,
          "COMMUNICATING", 8,
        );
      }
      pushStage(
        `🧭 Diklasifikasi sebagai "${route.ruleLabel}"${route.matchedKeyword ? ` (kata kunci: ${route.matchedKeyword})` : ""} → diteruskan ke divisi ${route.division.icon} ${route.division.name}.`,
      );
      pushLog("➡️", `Diteruskan ke divisi ${route.division.name} (${route.ruleLabel})`);
      await wait(1100);
      if (!handler) {
        pushStage("⚠️ Belum ada AI agent aktif yang bisa menangani. Admin mengaktifkan AI di halaman admin.");
        setServiceAnswer("Maaf, kantor pelayanan belum bisa menangani karena belum ada AI agent aktif.");
        return;
      }
      const handlerNpc = npcIdOf(handler);
      if (handlerNpc) {
        worldRef.current?.assignTask(handlerNpc, `Pelayanan ${route.division.name}: ${text.slice(0, 70)}`);
        selectNpc(handlerNpc);
      }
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
        if (handlerNpc) {
          worldRef.current?.setExternal(handlerNpc, "⚠️ Gagal menangani, coba lagi ya", "ERROR", 6);
        }
        pushStage(`⚠️ Penanganan gagal: ${message}`);
        setServiceAnswer(message);
        return;
      }
      if (handlerNpc) {
        worldRef.current?.setExternal(handlerNpc, "✅ Selesai! Silakan cek jawabannya", "COMPLETED", 5);
      }
      pushStage(`✅ Selesai ditangani divisi ${route.division.name}.`);
      pushLog("✅", `Permintaan selesai ditangani divisi ${route.division.name}`);
      setServiceAnswer(data.reply);
      setServiceText("");
      void fetchOfficeAgents().then(setAgents);
    } catch {
      pushStage("⚠️ Gagal menghubungi server AI. Coba lagi sebentar.");
      setServiceAnswer("Gagal menghubungi server AI. Coba lagi sebentar.");
    } finally {
      setServiceBusy(false);
    }
  }

  const selectedTasks = layout && selectedAgent ? tasksForAgent(layout, selectedAgent) : [];

  return (
    <main className="office-page office-world-page">
      {/* Dasbor atas */}
      <header className="office3d-dashboard">
        <div className="office3d-brand">
          <span className="office3d-logo" aria-hidden="true">🏢</span>
          <div>
            <h1>{layout?.title || "Kantor AI"}</h1>
            <p>
              Kantor AI 3D • {stats.realAgents} NPC dikendalikan AI asli •{" "}
              {stats.simNpc} NPC simulasi
            </p>
          </div>
        </div>
        <div className="office3d-stats" aria-label="Statistik kantor">
          <div><strong>{stats.totalNpc}</strong><small>total agent</small></div>
          <div><strong>{stats.active}</strong><small>agent aktif</small></div>
          <div><strong>{stats.done}</strong><small>tugas selesai</small></div>
          <div><strong>{stats.running}</strong><small>tugas berjalan</small></div>
          <div><strong>{stats.clock}</strong><small>waktu simulasi</small></div>
        </div>
        <div className="office3d-controls">
          <button type="button" onClick={() => setPaused((value) => !value)}>
            {paused ? "▶️ Lanjut" : "⏸️ Jeda"}
          </button>
          <button
            type="button"
            onClick={() => setSpeed((value) => (value >= 4 ? 1 : value * 2))}
            aria-label="Kecepatan simulasi"
          >
            ⏩ {speed}x
          </button>
          <button type="button" onClick={() => worldRef.current?.zoomBy(1.2)} aria-label="Perbesar kamera">＋</button>
          <button type="button" onClick={() => worldRef.current?.zoomBy(0.83)} aria-label="Perkecil kamera">－</button>
          <button type="button" onClick={() => worldRef.current?.resetCamera()}>⟳ Kamera</button>
          <Link className="office3d-home-link" href="/">← Chat room</Link>
        </div>
      </header>

      <div className="office3d-main">
        {/* Sidebar kiri: daftar AI agent / NPC */}
        <aside className="office3d-sidebar" aria-label="Daftar AI agent kantor">
          <h2>Tim Agent</h2>
          <div className="office3d-agent-list">
            {defs.map((def) => {
              const snap = snapshot?.npcs[def.id];
              const status = snap?.status || "IDLE";
              return (
                <button
                  key={def.id}
                  type="button"
                  className={`office3d-agent ${selectedId === def.id ? "selected" : ""} ${def.real ? "real" : "sim"}`}
                  onClick={() => selectNpc(def.id)}
                >
                  <span className="office3d-avatar" style={{ background: def.shirt }}>
                    {initials(def.name)}
                    <i style={{ background: WORK_STATUS_COLOR[status] }} />
                  </span>
                  <span className="office3d-agent-meta">
                    <strong>
                      {def.name}{def.isPrimary ? " ⭐" : ""}
                      <em className={def.real ? "badge-real" : "badge-sim"}>
                        {def.real ? "AI asli" : "simulasi"}
                      </em>
                    </strong>
                    <small>
                      {def.role}
                      {def.username ? ` • @${def.username}` : ""}
                      {" • "}{WORK_STATUS_LABEL[status]}
                    </small>
                    <small className="office3d-agent-task">
                      {snap?.taskTitle || snap?.activity || "Siaga di kantor"}
                    </small>
                  </span>
                </button>
              );
            })}
            {!loaded ? <p className="office3d-side-hint">Memuat AI agent…</p> : null}
            {loaded && agents.length === 0 ? (
              <p className="office3d-side-hint">
                Belum ada AI agent aktif; semua NPC masih simulasi. Admin menambah dan
                mengaktifkan AI di /admin, lalu memilih NPC mana yang dikendalikan AI.
              </p>
            ) : null}
          </div>
          <p className="office3d-side-hint">
            Seret untuk memutar kamera, roda/pinch untuk zoom, Shift+seret untuk geser,
            klik NPC untuk memeriksa.
            {!fromDatabase && loaded
              ? " Tata letak bawaan ditampilkan; admin menjalankan SQL kantor terbaru lalu mengatur dari /admin."
              : ""}
          </p>
        </aside>

        {/* Tengah: dunia 3D */}
        <section className="office3d-viewport" aria-label="Kantor AI 3D">
          <OfficeWorld
            ref={worldRef}
            defs={defs}
            layout={layout}
            selectedId={selectedId}
            paused={paused}
            speed={speed}
            onSelect={(npcId) => selectNpc(npcId, false)}
            onSnapshot={setSnapshot}
            onLog={pushLog}
          />
          {activeMeeting ? (
            <div className="office3d-meeting-banner">
              🤝 Meeting: {activeMeeting.topic}
            </div>
          ) : null}
          {selected ? (
            <section className="office3d-info" aria-live="polite">
              <button
                type="button"
                className="office3d-info-close"
                aria-label="Tutup info"
                onClick={() => setSelectedId("")}
              >
                ✕
              </button>
              <h2>
                <span className="office3d-avatar" style={{ background: selected.shirt }}>
                  {initials(selected.name)}
                </span>
                {selected.name}
                <em className={selected.real ? "badge-real" : "badge-sim"}>
                  {selected.real ? "dikendalikan AI asli" : "NPC simulasi"}
                </em>
              </h2>
              <p>
                {selected.role}
                {selected.username ? ` • @${selected.username}` : ""}
                {" • "}{selected.divisionName}
                {selected.altAreaId
                  ? ` • merangkap ${AREA_BY_ID.get(selected.altAreaId)?.name}`
                  : ""}
                {selected.isPrimary ? " • AI utama (@muse/@ai)" : ""}
              </p>
              <p>
                <i
                  className="office3d-status-dot-inline"
                  style={{ background: WORK_STATUS_COLOR[selectedSnap?.status || "IDLE"] }}
                />
                {WORK_STATUS_LABEL[selectedSnap?.status || "IDLE"]}
                {" — "}{selectedSnap?.activity || "Siaga"}
                {selectedSnap ? ` • di ${AREA_BY_ID.get(selectedSnap.areaId)?.name}` : ""}
              </p>
              {selectedTasks.length > 0 ? (
                <ul className="office3d-info-tasks">
                  {selectedTasks.map((task) => (
                    <li key={task.id}>
                      {OFFICE_TASK_STATUS_LABEL[task.status]} — {task.title}
                      {task.need ? ` • 🙏 Butuh: ${task.need}` : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
              {selectedSnap && selectedSnap.history.length > 0 ? (
                <details className="office3d-info-history">
                  <summary>Riwayat aktivitas</summary>
                  <ul>
                    {selectedSnap.history.map((entry, index) => (
                      <li key={index}>{entry}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <div className="office3d-info-actions">
                {selected.username ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTab("diskusi");
                      setChatDraft(`@${selected.username} `);
                      setTimeout(() => chatInputRef.current?.focus(), 60);
                    }}
                  >
                    💬 Tag @{selected.username}
                  </button>
                ) : (
                  <span className="office3d-side-hint">
                    NPC simulasi: admin bisa menugaskan AI asli mengendalikan peran ini di /admin.
                  </span>
                )}
              </div>
              <div className="office3d-direct">
                <input
                  value={directTask}
                  maxLength={300}
                  placeholder={`Instruksikan ${selected.name}…`}
                  aria-label={`Instruksi untuk ${selected.name}`}
                  onChange={(event) => setDirectTask(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void sendDirectTask();
                  }}
                />
                <button
                  type="button"
                  disabled={!directTask.trim()}
                  onClick={() => void sendDirectTask()}
                >
                  Beri tugas
                </button>
              </div>
            </section>
          ) : null}
        </section>
      </div>

      {/* Panel bawah: log, instruksi CEO, diskusi, meeting, pelayanan */}
      <section className="office3d-bottom" aria-label="Panel kantor">
        <div className="office3d-tabs" role="tablist">
          {([
            ["log", "📜 Log aktivitas"],
            ["ceo", "👑 Instruksi ke CEO"],
            ["diskusi", "💬 Diskusi kantor"],
            ["meeting", "🤝 Meeting"],
            ["pelayanan", "🛎️ Pelayanan"],
          ] as Array<[PanelTab, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? "active" : ""}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "log" ? (
          <ol className="office3d-log">
            {logEntries.length === 0 ? <li><small>Belum ada aktivitas tercatat.</small></li> : null}
            {logEntries.map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <span aria-hidden="true">{entry.icon}</span>
                <span>{entry.text}</span>
                <time>{clockTime(entry.at)}</time>
              </li>
            ))}
          </ol>
        ) : null}

        {tab === "ceo" ? (
          <div className="office3d-panel">
            <p>
              Kamu pemilik kantor. Beri instruksi ke <strong>CEO Agent</strong>
              {ceoDef ? ` (${ceoDef.name}${ceoDef.real ? ` @${ceoDef.username}, AI asli` : ", masih simulasi"})` : ""},
              CEO membagikan pekerjaan ke NPC tim sesuai peran. NPC berkendali AI asli
              mengerjakan dan melaporkan hasilnya di diskusi kantor.
            </p>
            <div className="office3d-form-row">
              <input
                value={instruction}
                maxLength={500}
                placeholder="Mis. buat fitur poster acara dan promosikan ke pengguna baru"
                aria-label="Instruksi pemilik untuk CEO"
                onChange={(event) => setInstruction(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void sendOwnerInstruction();
                }}
              />
              <button
                type="button"
                className="primary-btn"
                disabled={!instruction.trim() || instructionBusy}
                onClick={() => void sendOwnerInstruction()}
              >
                {instructionBusy ? "CEO membagikan…" : "👑 Kirim ke CEO"}
              </button>
            </div>
            {instructionPlan.length > 0 ? (
              <ul className="office3d-plan">
                {instructionPlan.map((line, index) => (
                  <li key={index}>{index === 0 ? <strong>{line}</strong> : line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {tab === "diskusi" ? (
          <div className="office3d-panel office3d-discussion">
            <p className="office3d-panel-hint">
              Room chat <code>{OFFICE_DISCUSSION_ROOM_CODE}</code>, pesan yang sama dengan
              chat room utama. Tag @muse, @ai, atau @username AI asli untuk memanggil agent.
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
              {aiTypingName ? <p className="office-chat-typing">{aiTypingName} sedang mengetik…</p> : null}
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
          </div>
        ) : null}

        {tab === "meeting" ? (
          <div className="office3d-panel">
            <p className="office3d-panel-hint">
              Meeting di Meeting Room{meetingRoom ? ` (${meetingRoom.room.name})` : ""}:
              NPC peserta berjalan berkumpul ke ruang rapat dan menanggapi topik bergiliran;
              diskusinya di tab Diskusi kantor.
            </p>
            {!activeMeeting ? (
              <>
                <div className="office3d-form-row">
                  <input
                    value={meetingTopic}
                    maxLength={160}
                    placeholder="Topik meeting, mis. Rencana fitur minggu ini"
                    aria-label="Topik meeting"
                    onChange={(event) => setMeetingTopic(event.target.value)}
                  />
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={!meetingTopic.trim() || meetingParticipants.length === 0 || Boolean(meetingBusy)}
                    onClick={() => void startMeeting()}
                  >
                    Mulai meeting
                  </button>
                </div>
                <div className="office-meeting-participants" aria-label="Peserta meeting">
                  {agents.map((agent) => (
                    <label key={agent.username}>
                      <input
                        type="checkbox"
                        checked={meetingParticipants.includes(agent.username)}
                        onChange={() => toggleParticipant(agent.username)}
                      />
                      <span style={{ background: npcByUsername(defs, agent.username)?.shirt || "#64748b" }}>
                        {initials(agent.name)}
                      </span>
                      {agent.name} @{agent.username}
                    </label>
                  ))}
                  {agents.length === 0 ? <small>Belum ada AI agent aktif untuk meeting.</small> : null}
                </div>
              </>
            ) : (
              <>
                <p>
                  <strong>Topik:</strong> {activeMeeting.topic}
                  <br />
                  <small>
                    Peserta: {activeMeeting.participants.map((name) => `@${name}`).join(", ")} •
                    mulai {clockTime(activeMeeting.startedAt)}
                  </small>
                </p>
                {meetingBusy ? <p className="office3d-panel-hint" aria-live="polite">⏳ {meetingBusy}</p> : null}
                {meetingConclusion ? (
                  <div className="office-meeting-conclusion">
                    <strong>📝 Kesimpulan</strong>
                    <p>{meetingConclusion}</p>
                  </div>
                ) : null}
                <div className="office3d-form-row">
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
          </div>
        ) : null}

        {tab === "pelayanan" ? (
          <div className="office3d-panel">
            <p>
              Tulis permintaanmu: masuk ke <strong>Main Reception (lobi)</strong> dulu,
              diklasifikasi, lalu diteruskan ke <strong>divisi terkait</strong> dan
              ditangani NPC AI agent divisi itu. Di chat room juga ada menu Layanan
              Pelanggan AI tanpa tag.
            </p>
            <div className="office3d-form-row">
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
                {serviceStages.map((stage, index) => <li key={index}>{stage}</li>)}
              </ol>
            ) : null}
            {serviceAnswer ? (
              <div className="office-service-answer" aria-live="polite">
                <strong>Jawaban petugas:</strong>
                <p>{serviceAnswer}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </main>
  );
}
