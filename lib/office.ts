// Kantor 3D AI agent: gedung bertingkat berisi ruangan per divisi,
// AI agent aktif tampil bekerja di ruangan penempatannya.
//
// Tata letak (gedung, lantai, ruangan, divisi, penempatan AI) diatur
// admin dari /admin dan disimpan sebagai satu dokumen JSON di tabel
// cs_office Supabase (kunci "global"). Publik hanya bisa membaca;
// penulisan lewat RPC cs_admin_office_save yang wajib sesi admin.
// Bila tabel belum dibuat (SQL migrasi belum dijalankan) atau Supabase
// belum dikonfigurasi, dipakai tata letak bawaan di bawah agar halaman
// kantor tetap tampil, dan AI aktif yang belum ditempatkan otomatis
// tampil di lobi.
//
// Teknologi tampilan: CSS 3D isometrik (transform rotateX/rotateZ +
// preserve-3d), bukan Three.js/WebGL. Alasannya: tanpa dependensi
// baru, ringan di HP, label nama dan klik karakter memakai tombol
// HTML biasa (aksesibel), dan tidak gagal di browser tanpa WebGL.
// Kode kantor hanya dimuat di rute /kantor, halaman utama tetap ringan.

import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export type OfficeDivision = {
  id: string;
  name: string;
  /** Warna aksen ruangan divisi ini, hex #rrggbb. */
  color: string;
  icon: string;
};

export type OfficeRoom = {
  id: string;
  name: string;
  divisionId: string;
  /** Lantai, 1 = paling bawah. */
  floor: number;
};

export type OfficeBuilding = {
  id: string;
  name: string;
  floors: number;
  rooms: OfficeRoom[];
};

export type OfficePlacement = {
  /** Id akun AI di cs_ai_accounts. */
  aiId: string;
  /** Username AI saat ditempatkan; cadangan pencocokan bila id berubah. */
  aiUsername: string;
  buildingId: string;
  roomId: string;
  /** Jabatan/peran tampil, mis. "Kepala divisi". Boleh kosong. */
  role: string;
};

export type OfficeTaskStatus = "todo" | "doing" | "waiting" | "done";

/** Tugas satu AI agent, diatur admin; tampil di balon chat kantor. */
export type OfficeTask = {
  id: string;
  /** Id akun AI di cs_ai_accounts. */
  aiId: string;
  /** Username AI pemilik tugas; cadangan pencocokan bila id berubah. */
  aiUsername: string;
  title: string;
  description: string;
  status: OfficeTaskStatus;
  /** Kebutuhan/permintaan AI untuk tugas ini, mis. "Butuh API key baru". */
  need: string;
  /** Kapan tugas ditandai selesai (ISO); null untuk data lama. */
  completedAt: string | null;
};

export const OFFICE_TASK_STATUS_LABEL: Record<OfficeTaskStatus, string> = {
  todo: "📋 Antre",
  doing: "🔨 Sedang dikerjakan",
  waiting: "⏳ Menunggu / butuh sesuatu",
  done: "✅ Selesai",
};

/** Aturan pengarahan pelayanan: kata kunci permintaan -> divisi. */
export type OfficeServiceRule = {
  id: string;
  divisionId: string;
  /** Nama layanan tampil, mis. "Bantuan akun". */
  label: string;
  keywords: string[];
};

/**
 * Customer service chat room tanpa tag: AI pertama (lobi) menyambut
 * dan bertanya kebutuhan pelanggan, lalu pertanyaan diteruskan ke AI
 * agent divisi terkait menurut aturan pengarahan (serviceRules).
 * Diatur admin di /admin bagian Kantor 3D.
 */
export type OfficeServiceDesk = {
  enabled: boolean;
  /** Username AI lobi/AI pertama; kosong = AI utama. */
  lobbyUsername: string;
  /** Sambutan awal AI lobi. {nama} dan {divisi} diganti otomatis. */
  greeting: string;
  /** Pertanyaan klarifikasi bila kebutuhan pelanggan belum jelas. */
  clarify: string;
};

export const DEFAULT_SERVICE_DESK: OfficeServiceDesk = {
  enabled: true,
  lobbyUsername: "",
  greeting:
    "Halo, selamat datang di layanan pelanggan 👋 Saya {nama}, petugas lobi. " +
    "Silakan ceritakan kebutuhan atau pertanyaanmu, nanti saya teruskan ke divisi yang tepat ({divisi}) " +
    "dan dijawab langsung oleh AI agent divisi itu. Tidak perlu men-tag siapa pun, tulis saja di sini.",
  clarify:
    "Boleh dijelaskan sedikit lagi kebutuhanmu? Misalnya soal akun/bantuan, error aplikasi, " +
    "desain/konten, atau kerja sama, supaya saya teruskan ke divisi yang tepat.",
};

/** Pengaturan meeting bawaan dari admin (peserta + topik awal). */
export type OfficeMeetingDefaults = {
  topic: string;
  /** Username AI peserta bawaan; kosong = semua AI aktif. */
  participantUsernames: string[];
};

/**
 * Kendali NPC kantor: peran NPC mana yang dikendalikan AI agent asli
 * dan agent mana yang mengendalikannya, dipilih admin di /admin.
 * Tidak semua NPC harus dikendalikan AI asli: sebagian NPC
 * dikendalikan AI agent asli, sebagian lain NPC simulasi dengan
 * perilaku otomatis. Entri tanpa aiUsername = peran itu dipaksa
 * simulasi. Peran tanpa entri memakai pemetaan bawaan (AI utama
 * menjadi CEO, AI aktif lain mengikuti divisinya, sisanya simulasi).
 */
export type OfficeNpcControl = {
  /** Nama peran NPC, mis. "CEO", "Developer", "Designer". */
  role: string;
  /** Username AI pengendali; kosong = NPC simulasi. */
  aiUsername: string;
};

export type OfficeLayout = {
  title: string;
  buildings: OfficeBuilding[];
  divisions: OfficeDivision[];
  placements: OfficePlacement[];
  tasks: OfficeTask[];
  serviceRules: OfficeServiceRule[];
  meeting: OfficeMeetingDefaults;
  serviceDesk: OfficeServiceDesk;
  npcControl: OfficeNpcControl[];
};

/** Kode room chat diskusi kantor (room biasa, dibuat otomatis). */
export const OFFICE_DISCUSSION_ROOM_CODE = "KANTOR-AI";
export const OFFICE_DISCUSSION_ROOM_TITLE = "Diskusi Kantor AI";

/** AI aktif dari /api/ai (publik: tanpa API key). */
export type OfficeAiAgent = {
  id: string;
  username: string;
  name: string;
  isPrimary: boolean;
  lastUsedAt: string | null;
};

export const OFFICE_COLORS = [
  "#00a884", "#53bdeb", "#a78bfa", "#f59e0b",
  "#f472b6", "#34d399", "#f87171", "#60a5fa",
];

export const DEFAULT_OFFICE_LAYOUT: OfficeLayout = {
  title: "Kantor AI Muse",
  divisions: [
    { id: "div-utama", name: "Direksi", color: "#a78bfa", icon: "👑" },
    { id: "div-layanan", name: "Layanan Pengguna", color: "#00a884", icon: "💬" },
    { id: "div-teknik", name: "Teknik", color: "#53bdeb", icon: "🛠️" },
    { id: "div-kreatif", name: "Kreatif", color: "#f59e0b", icon: "🎨" },
  ],
  buildings: [
    {
      id: "gedung-a",
      name: "Gedung A",
      floors: 3,
      rooms: [
        { id: "ruang-direksi", name: "Ruang Direksi", divisionId: "div-utama", floor: 3 },
        { id: "ruang-layanan", name: "Ruang Layanan", divisionId: "div-layanan", floor: 2 },
        { id: "ruang-teknik", name: "Ruang Teknik", divisionId: "div-teknik", floor: 2 },
        { id: "ruang-kreatif", name: "Studio Kreatif", divisionId: "div-kreatif", floor: 1 },
        { id: "ruang-rapat", name: "Ruang Rapat", divisionId: "div-utama", floor: 1 },
      ],
    },
    {
      id: "gedung-b",
      name: "Gedung B",
      floors: 2,
      rooms: [
        { id: "ruang-riset", name: "Lab Riset AI", divisionId: "div-teknik", floor: 2 },
        { id: "ruang-konten", name: "Ruang Konten", divisionId: "div-kreatif", floor: 1 },
        { id: "ruang-bantuan", name: "Meja Bantuan", divisionId: "div-layanan", floor: 1 },
      ],
    },
  ],
  placements: [],
  tasks: [],
  npcControl: [],
  meeting: { topic: "", participantUsernames: [] },
  serviceDesk: { ...DEFAULT_SERVICE_DESK },
  serviceRules: [
    { id: "layanan-umum", divisionId: "div-layanan", label: "Bantuan & akun pengguna",
      keywords: ["halo", "bantuan", "akun", "login", "password", "daftar", "username"] },
    { id: "layanan-teknik", divisionId: "div-teknik", label: "Teknik & aplikasi",
      keywords: ["error", "bug", "rusak", "website", "aplikasi", "kode", "server", "tidak bisa", "gagal"] },
    { id: "layanan-kreatif", divisionId: "div-kreatif", label: "Desain & konten",
      keywords: ["desain", "gambar", "poster", "konten", "video", "logo", "edit foto"] },
    { id: "layanan-direksi", divisionId: "div-utama", label: "Kerja sama & bisnis",
      keywords: ["kerja sama", "kerjasama", "proposal", "bisnis", "investasi", "sponsor"] },
  ],
};

function cleanId(value: unknown, fallback: string): string {
  const id = String(value ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  return id || fallback;
}

function cleanText(value: unknown, fallback: string, max = 60): string {
  const text = typeof value === "string" ? value.trim().slice(0, max) : "";
  return text || fallback;
}

function cleanColor(value: unknown, fallback: string): string {
  const color = typeof value === "string" ? value.trim() : "";
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : fallback;
}

/** Rapikan tata letak dari database/form admin; data rusak tidak crash. */
export function normalizeOfficeLayout(raw: unknown): OfficeLayout {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<OfficeLayout>;
  const divisionsRaw = Array.isArray(value.divisions) ? value.divisions : [];
  const divisions: OfficeDivision[] = [];
  const divisionIds = new Set<string>();
  divisionsRaw.slice(0, 24).forEach((item, index) => {
    const div = (item || {}) as Partial<OfficeDivision>;
    let id = cleanId(div.id, `div-${index + 1}`);
    while (divisionIds.has(id)) id = `${id}-${index + 1}`;
    divisionIds.add(id);
    divisions.push({
      id,
      name: cleanText(div.name, `Divisi ${index + 1}`),
      color: cleanColor(div.color, OFFICE_COLORS[index % OFFICE_COLORS.length]),
      icon: cleanText(div.icon, "🏢", 4),
    });
  });
  if (divisions.length === 0) divisions.push(...DEFAULT_OFFICE_LAYOUT.divisions);

  const buildingsRaw = Array.isArray(value.buildings) ? value.buildings : [];
  const buildings: OfficeBuilding[] = [];
  const buildingIds = new Set<string>();
  buildingsRaw.slice(0, 8).forEach((item, bIndex) => {
    const building = (item || {}) as Partial<OfficeBuilding>;
    let id = cleanId(building.id, `gedung-${bIndex + 1}`);
    while (buildingIds.has(id)) id = `${id}-${bIndex + 1}`;
    buildingIds.add(id);
    const floors = Math.min(8, Math.max(1, Math.round(Number(building.floors) || 1)));
    const roomsRaw = Array.isArray(building.rooms) ? building.rooms : [];
    const roomIds = new Set<string>();
    const rooms: OfficeRoom[] = [];
    roomsRaw.slice(0, 40).forEach((roomItem, rIndex) => {
      const room = (roomItem || {}) as Partial<OfficeRoom>;
      let roomId = cleanId(room.id, `ruang-${rIndex + 1}`);
      while (roomIds.has(roomId)) roomId = `${roomId}-${rIndex + 1}`;
      roomIds.add(roomId);
      rooms.push({
        id: roomId,
        name: cleanText(room.name, `Ruangan ${rIndex + 1}`),
        divisionId: divisionIds.has(String(room.divisionId))
          ? String(room.divisionId)
          : divisions[0].id,
        floor: Math.min(floors, Math.max(1, Math.round(Number(room.floor) || 1))),
      });
    });
    buildings.push({
      id,
      name: cleanText(building.name, `Gedung ${bIndex + 1}`),
      floors,
      rooms,
    });
  });
  if (buildings.length === 0) {
    return normalizeOfficeLayout({ ...DEFAULT_OFFICE_LAYOUT, title: value.title });
  }

  const placementsRaw = Array.isArray(value.placements) ? value.placements : [];
  const placements: OfficePlacement[] = [];
  const placedAi = new Set<string>();
  placementsRaw.slice(0, 64).forEach((item) => {
    const placement = (item || {}) as Partial<OfficePlacement>;
    const aiId = String(placement.aiId ?? "").slice(0, 80);
    const aiUsername = String(placement.aiUsername ?? "")
      .toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
    const aiKey = aiId || aiUsername;
    if (!aiKey) return;
    const building = buildings.find((b) => b.id === placement.buildingId);
    const room = building?.rooms.find((r) => r.id === placement.roomId);
    if (!building || !room) return;
    // Satu AI boleh merangkap beberapa ruangan/divisi sekaligus;
    // yang didedupe hanya penempatan persis sama.
    const key = `${aiKey}@${building.id}/${room.id}`;
    if (placedAi.has(key)) return;
    placedAi.add(key);
    placements.push({
      aiId,
      aiUsername,
      buildingId: building.id,
      roomId: room.id,
      role: cleanText(placement.role, "", 40),
    });
  });

  const tasksRaw = Array.isArray(value.tasks) ? value.tasks : [];
  const tasks: OfficeTask[] = [];
  const taskIds = new Set<string>();
  tasksRaw.slice(0, 200).forEach((item, index) => {
    const task = (item || {}) as Partial<OfficeTask>;
    const aiId = String(task.aiId ?? "").slice(0, 80);
    const aiUsername = String(task.aiUsername ?? "")
      .toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
    if (!aiId && !aiUsername) return;
    let id = cleanId(task.id, `tugas-${index + 1}`);
    while (taskIds.has(id)) id = `${id}-${index + 1}`;
    taskIds.add(id);
    const status: OfficeTaskStatus =
      task.status === "doing" || task.status === "waiting" || task.status === "done"
        ? task.status
        : "todo";
    tasks.push({
      id,
      aiId,
      aiUsername,
      title: cleanText(task.title, `Tugas ${index + 1}`, 80),
      description: cleanText(task.description, "", 240),
      status,
      need: cleanText(task.need, "", 120),
      completedAt:
        status === "done" && typeof task.completedAt === "string" &&
        Number.isFinite(Date.parse(task.completedAt))
          ? new Date(task.completedAt).toISOString()
          : null,
    });
  });

  const rulesRaw = Array.isArray(value.serviceRules) ? value.serviceRules : null;
  const serviceRules: OfficeServiceRule[] = [];
  if (rulesRaw) {
    const ruleIds = new Set<string>();
    rulesRaw.slice(0, 40).forEach((item, index) => {
      const rule = (item || {}) as Partial<OfficeServiceRule>;
      let id = cleanId(rule.id, `layanan-${index + 1}`);
      while (ruleIds.has(id)) id = `${id}-${index + 1}`;
      ruleIds.add(id);
      const keywords = (Array.isArray(rule.keywords) ? rule.keywords : [])
        .map((word) => String(word).toLowerCase().trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 30);
      serviceRules.push({
        id,
        divisionId: divisionIds.has(String(rule.divisionId))
          ? String(rule.divisionId)
          : divisions[0].id,
        label: cleanText(rule.label, `Layanan ${index + 1}`, 60),
        keywords,
      });
    });
  }

  const meetingRaw = (value.meeting && typeof value.meeting === "object"
    ? value.meeting
    : {}) as Partial<OfficeMeetingDefaults>;
  const meeting: OfficeMeetingDefaults = {
    topic: cleanText(meetingRaw.topic, "", 160),
    participantUsernames: Array.from(new Set(
      (Array.isArray(meetingRaw.participantUsernames)
        ? meetingRaw.participantUsernames
        : [])
        .map((name) => String(name).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24))
        .filter(Boolean),
    )).slice(0, 24),
  };

  const deskRaw = (value.serviceDesk && typeof value.serviceDesk === "object"
    ? value.serviceDesk
    : {}) as Partial<OfficeServiceDesk>;
  const serviceDesk: OfficeServiceDesk = {
    enabled: deskRaw.enabled !== false,
    lobbyUsername: String(deskRaw.lobbyUsername ?? "")
      .toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24),
    greeting: cleanText(deskRaw.greeting, DEFAULT_SERVICE_DESK.greeting, 600),
    clarify: cleanText(deskRaw.clarify, DEFAULT_SERVICE_DESK.clarify, 400),
  };

  const npcControlRaw = Array.isArray(value.npcControl) ? value.npcControl : [];
  const npcControl: OfficeNpcControl[] = [];
  const npcRolesSeen = new Set<string>();
  const npcAgentsSeen = new Set<string>();
  npcControlRaw.slice(0, 32).forEach((item) => {
    const entry = (item || {}) as Partial<OfficeNpcControl>;
    const role = cleanText(entry.role, "", 40);
    if (!role || npcRolesSeen.has(role)) return;
    const aiUsername = String(entry.aiUsername ?? "")
      .toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
    // Satu AI mengendalikan satu NPC peran; entri ganda diabaikan.
    if (aiUsername && npcAgentsSeen.has(aiUsername)) return;
    npcRolesSeen.add(role);
    if (aiUsername) npcAgentsSeen.add(aiUsername);
    npcControl.push({ role, aiUsername });
  });

  return {
    title: cleanText(value.title, DEFAULT_OFFICE_LAYOUT.title),
    buildings,
    divisions,
    placements,
    tasks,
    // Data lama tanpa aturan memakai aturan bawaan yang dipetakan ke
    // divisi yang ada; admin bisa mengubahnya di /admin.
    serviceRules: rulesRaw
      ? serviceRules
      : DEFAULT_OFFICE_LAYOUT.serviceRules
          .filter((rule) => divisionIds.has(rule.divisionId))
          .map((rule) => ({ ...rule, keywords: [...rule.keywords] })),
    meeting,
    serviceDesk,
    npcControl,
  };
}

export function newOfficeId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

/** Ambil tata letak dari Supabase; gagal/belum ada tabel = bawaan. */
export async function fetchOfficeLayout(): Promise<{
  layout: OfficeLayout;
  /** true bila berasal dari database (SQL migrasi sudah dijalankan). */
  fromDatabase: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return { layout: normalizeOfficeLayout(DEFAULT_OFFICE_LAYOUT), fromDatabase: false };
  }
  const supabase = getSupabase();
  if (!supabase) {
    return { layout: normalizeOfficeLayout(DEFAULT_OFFICE_LAYOUT), fromDatabase: false };
  }
  try {
    const { data, error } = await supabase
      .from("cs_office")
      .select("layout")
      .eq("key", "global")
      .maybeSingle();
    if (error || !data) {
      return { layout: normalizeOfficeLayout(DEFAULT_OFFICE_LAYOUT), fromDatabase: false };
    }
    return {
      layout: normalizeOfficeLayout((data as { layout: unknown }).layout),
      fromDatabase: true,
    };
  } catch {
    return { layout: normalizeOfficeLayout(DEFAULT_OFFICE_LAYOUT), fromDatabase: false };
  }
}

/** Dengarkan perubahan tata letak realtime; kembalikan fungsi berhenti. */
export function subscribeOfficeLayout(
  onChange: (layout: OfficeLayout) => void,
): () => void {
  if (!isSupabaseConfigured()) return () => undefined;
  const supabase = getSupabase();
  if (!supabase) return () => undefined;
  const channel = supabase
    .channel("muse-office")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "cs_office", filter: "key=eq.global" },
      (payload) => {
        const layout = (payload.new as { layout?: unknown })?.layout;
        if (layout) onChange(normalizeOfficeLayout(layout));
      },
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Daftar AI aktif untuk kantor (dari /api/ai, tanpa API key). */
export async function fetchOfficeAgents(): Promise<OfficeAiAgent[]> {
  try {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
    const response = await fetch(`${basePath}/api/ai`, { cache: "no-store" });
    if (!response.ok) return [];
    const data = (await response.json().catch(() => null)) as {
      accounts?: Array<{
        id?: string; username?: string; name?: string;
        isPrimary?: boolean; lastUsedAt?: string | null;
      }>;
    } | null;
    if (!Array.isArray(data?.accounts)) return [];
    return data.accounts
      .filter((account) => account.username)
      .map((account) => ({
        id: String(account.id || ""),
        username: String(account.username).toLowerCase(),
        name: String(account.name || "Muse AI"),
        isPrimary: account.isPrimary === true,
        lastUsedAt: typeof account.lastUsedAt === "string" ? account.lastUsedAt : null,
      }));
  } catch {
    return [];
  }
}

/**
 * Status kerja jujur dari pemakaian terakhir: dipakai dalam 10 menit
 * terakhir = "Bekerja", selebihnya "Siaga" (tetap bisa ditag).
 */
export function agentStatus(agent: OfficeAiAgent, now = Date.now()): "working" | "idle" {
  if (!agent.lastUsedAt) return "idle";
  const used = Date.parse(agent.lastUsedAt);
  return Number.isFinite(used) && now - used < 10 * 60_000 ? "working" : "idle";
}

export type PlacedAgent = {
  agent: OfficeAiAgent;
  building: OfficeBuilding;
  room: OfficeRoom;
  division: OfficeDivision;
  role: string;
};

/** Pasangkan AI aktif ke ruangan penempatannya; sisanya masuk lobi. */
export function placeAgents(
  layout: OfficeLayout,
  agents: OfficeAiAgent[],
): { placed: PlacedAgent[]; lobby: OfficeAiAgent[] } {
  const placed: PlacedAgent[] = [];
  const lobby: OfficeAiAgent[] = [];
  for (const agent of agents) {
    // Satu AI bisa merangkap 2 divisi/ruangan: tampil di semuanya.
    const placements = layout.placements.filter(
      (item) =>
        (item.aiId && agent.id && item.aiId === agent.id) ||
        (item.aiUsername && item.aiUsername === agent.username),
    );
    let count = 0;
    for (const placement of placements) {
      const building = layout.buildings.find((b) => b.id === placement.buildingId);
      const room = building?.rooms.find((r) => r.id === placement.roomId);
      if (!building || !room) continue;
      const division =
        layout.divisions.find((d) => d.id === room.divisionId) || layout.divisions[0];
      placed.push({ agent, building, room, division, role: placement.role });
      count += 1;
    }
    if (count === 0) lobby.push(agent);
  }
  return { placed, lobby };
}

/** Divisi-divisi tempat satu AI bertugas (bisa merangkap 2 divisi). */
export function agentDivisions(
  layout: OfficeLayout,
  placed: PlacedAgent[],
  agent: OfficeAiAgent,
): OfficeDivision[] {
  const seen = new Map<string, OfficeDivision>();
  for (const item of placed) {
    if (item.agent.username === agent.username) seen.set(item.division.id, item.division);
  }
  return [...seen.values()];
}

export type ServiceRoute = {
  division: OfficeDivision;
  /** AI divisi yang menangani; null bila tidak ada AI aktif di divisi itu. */
  agent: OfficeAiAgent | null;
  ruleLabel: string;
  matchedKeyword: string | null;
  /** true bila ada kata kunci aturan admin yang cocok. */
  matched: boolean;
};

/**
 * Klasifikasi permintaan pelayanan di lobi: cocokkan kata kunci aturan
 * admin, arahkan ke divisi terkait, pilih AI agent yang bertugas di
 * divisi itu (termasuk yang merangkap). Tanpa kecocokan, permintaan
 * diarahkan ke divisi layanan pertama yang punya AI, atau divisi
 * pertama; agent null berarti lobi yang menangani sendiri.
 */
export function routeServiceRequest(
  layout: OfficeLayout,
  placed: PlacedAgent[],
  text: string,
): ServiceRoute {
  const lower = ` ${text.toLowerCase()} `;
  let division: OfficeDivision | null = null;
  let ruleLabel = "Layanan umum";
  let matchedKeyword: string | null = null;
  // Kata kunci terpanjang (paling spesifik) menang, agar kata umum
  // seperti "tolong"/"halo" tidak mengalahkan "poster"/"tidak bisa".
  let bestScore = 0;
  for (const rule of layout.serviceRules) {
    for (const word of rule.keywords) {
      if (!word || !lower.includes(word) || word.length < bestScore) continue;
      const target = layout.divisions.find((d) => d.id === rule.divisionId);
      if (!target) continue;
      bestScore = word.length;
      division = target;
      ruleLabel = rule.label;
      matchedKeyword = word;
    }
  }
  if (!division) {
    const withAgent = layout.divisions.find((d) =>
      placed.some((item) => item.division.id === d.id),
    );
    division = withAgent || layout.divisions[0];
  }
  const candidates = placed.filter((item) => item.division.id === division!.id);
  const agent =
    candidates.find((item) => item.agent.isPrimary)?.agent ||
    candidates[0]?.agent ||
    null;
  return { division, agent, ruleLabel, matchedKeyword, matched: matchedKeyword !== null };
}

/** AI lobi/AI pertama customer service: pilihan admin, cadangan AI utama. */
export function lobbyAgent(
  layout: OfficeLayout,
  agents: OfficeAiAgent[],
): OfficeAiAgent | null {
  const chosen = layout.serviceDesk.lobbyUsername;
  return (
    agents.find((agent) => chosen && agent.username === chosen) ||
    agents.find((agent) => agent.isPrimary) ||
    agents[0] ||
    null
  );
}

/** Sambutan AI lobi dengan {nama} dan {divisi} terisi. */
export function serviceGreeting(layout: OfficeLayout, agent: OfficeAiAgent | null): string {
  const divisions = layout.divisions.map((d) => `${d.icon} ${d.name}`).join(", ");
  return layout.serviceDesk.greeting
    .replaceAll("{nama}", agent ? `${agent.name} @${agent.username}` : "petugas lobi")
    .replaceAll("{divisi}", divisions);
}

/** Semua tugas milik satu AI agent, urut: dikerjakan, menunggu, antre, selesai. */
export function tasksForAgent(layout: OfficeLayout, agent: OfficeAiAgent): OfficeTask[] {
  const order: Record<OfficeTaskStatus, number> = { doing: 0, waiting: 1, todo: 2, done: 3 };
  return layout.tasks
    .filter(
      (task) =>
        (task.aiId && agent.id && task.aiId === agent.id) ||
        (task.aiUsername && task.aiUsername === agent.username),
    )
    .sort((a, b) => order[a.status] - order[b.status]);
}

/**
 * Isi balon chat di atas kepala AI agent. Bisa lebih dari satu baris;
 * halaman kantor menggilirnya tiap beberapa detik. Urutan prioritas:
 * kebutuhan tugas yang menunggu, tugas yang sedang dikerjakan,
 * antrean, tugas selesai terakhir, lalu status pemakaian di room.
 */
export function agentBubbleLines(
  layout: OfficeLayout,
  agent: OfficeAiAgent,
  now = Date.now(),
): string[] {
  const tasks = tasksForAgent(layout, agent);
  const waiting = tasks.find((task) => task.status === "waiting");
  const doing = tasks.find((task) => task.status === "doing");
  const todo = tasks.find((task) => task.status === "todo");
  const done = tasks.find((task) => task.status === "done");
  const lines: string[] = [];
  if (waiting) {
    lines.push(waiting.need ? `🙏 Butuh: ${waiting.need}` : `⏳ Menunggu: ${waiting.title}`);
    lines.push(`Tugas: ${waiting.title}`);
  }
  if (doing) {
    lines.push(`🔨 Sedang: ${doing.title}`);
    if (doing.need) lines.push(`🙏 Butuh: ${doing.need}`);
  }
  if (!waiting && !doing && todo) lines.push(`📋 Antre: ${todo.title}`);
  if (agentStatus(agent, now) === "working") {
    lines.push("💬 Baru menjawab di room");
  }
  if (lines.length === 0 && done) lines.push(`✅ Selesai: ${done.title}`);
  if (lines.length === 0) lines.push("🟡 Siaga, siap ditag 👋");
  return lines.slice(0, 3);
}

export type OfficeAgentDisplayStatus = "working" | "standby" | "rest";

export const OFFICE_AGENT_STATUS_LABEL: Record<OfficeAgentDisplayStatus, string> = {
  working: "Bekerja",
  standby: "Siaga",
  rest: "Rehat",
};

/**
 * Status tampil panel tim, jujur dari data yang ada: Bekerja bila AI
 * baru menjawab di room (10 menit) atau punya tugas sedang dikerjakan;
 * Siaga bila ada tugas antre/menunggu; Rehat bila tidak keduanya.
 */
export function agentDisplayStatus(
  layout: OfficeLayout,
  agent: OfficeAiAgent,
  now = Date.now(),
): OfficeAgentDisplayStatus {
  const tasks = tasksForAgent(layout, agent);
  if (agentStatus(agent, now) === "working" || tasks.some((t) => t.status === "doing")) {
    return "working";
  }
  if (tasks.some((t) => t.status === "waiting" || t.status === "todo")) return "standby";
  return "rest";
}

/** Ruangan rapat: nama mengandung rapat/meeting, cadangan ruangan pertama. */
export function findMeetingRoom(
  layout: OfficeLayout,
): { building: OfficeBuilding; room: OfficeRoom } | null {
  for (const building of layout.buildings) {
    const room = building.rooms.find((item) => /rapat|meeting/i.test(item.name));
    if (room) return { building, room };
  }
  const building = layout.buildings[0];
  return building?.rooms[0] ? { building, room: building.rooms[0] } : null;
}
