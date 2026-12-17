// Model Kantor AI 3D: sepuluh area kantor, dua belas peran NPC, dan
// pemetaan AI agent asli (dari admin/Supabase) menjadi NPC kantor.
//
// NPC BUKAN karakter terpisah dari AI agent: NPC adalah wujud AI
// agent itu sendiri di kantor. Setiap AI agent aktif dari admin
// tampil sebagai NPC dengan nama, username, peran, divisi, tugas,
// dan status aslinya. Menambah AI di admin menambah NPC, menonaktif-
// kan AI menghilangkan NPC-nya, mengubah username/peran/divisi/tugas
// mengubah NPC-nya. NPC peran simulasi hanya pengisi awal sampai
// admin menambah agent asli, dan ditandai jujur `real: false`.

import {
  agentDivisions,
  placeAgents,
  tasksForAgent,
  type OfficeAiAgent,
  type OfficeLayout,
} from "@/lib/office";

export type AreaId =
  | "reception" | "ceo" | "developer" | "creative" | "research"
  | "data" | "marketing" | "meeting" | "server" | "relax";

export type WorkStatus =
  | "IDLE" | "WORKING" | "THINKING" | "RESEARCHING" | "CODING"
  | "ANALYZING" | "COMMUNICATING" | "COMPLETED" | "ERROR";

export const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  IDLE: "Siaga",
  WORKING: "Bekerja",
  THINKING: "Berpikir",
  RESEARCHING: "Riset",
  CODING: "Ngoding",
  ANALYZING: "Menganalisis",
  COMMUNICATING: "Berkomunikasi",
  COMPLETED: "Selesai",
  ERROR: "Error",
};

export const WORK_STATUS_COLOR: Record<WorkStatus, string> = {
  IDLE: "#94a3b8",
  WORKING: "#22c55e",
  THINKING: "#f59e0b",
  RESEARCHING: "#38bdf8",
  CODING: "#a78bfa",
  ANALYZING: "#f472b6",
  COMMUNICATING: "#2dd4bf",
  COMPLETED: "#4ade80",
  ERROR: "#f87171",
};

export type Vec2 = { x: number; z: number };

export type Seat = {
  id: string;
  areaId: AreaId;
  /** Posisi meja (pusat). */
  desk: Vec2;
  /** Posisi kursi / tempat NPC duduk. */
  chair: Vec2;
  /** Arah hadap NPC saat duduk (radian, 0 = ke +z / selatan). */
  facing: number;
  kind: "desk" | "meeting" | "sofa" | "counter" | "stand";
};

export type OfficeArea = {
  id: AreaId;
  name: string;
  icon: string;
  /** Warna lantai/karpet area. */
  floor: string;
  accent: string;
  rect: { x1: number; z1: number; x2: number; z2: number };
  /** Pintu-pintu area (titik di dinding). */
  doors: Vec2[];
  seats: Seat[];
  /** Titik berdiri bebas di area (whiteboard, kopi, ngobrol). */
  spots: Vec2[];
};

// Denah satu lantai cutaway 46 x 32 unit. Utara = -z (belakang,
// dinding tinggi), selatan = +z (depan, terbuka ke kamera).
// Baris belakang z[-16,-7.5], koridor z[-7.5,-5], baris tengah
// z[-5,3.5], koridor z[3.5,6], depan z[6,16] (resepsionis + taman).
function deskSeat(
  areaId: AreaId, index: number, x: number, z: number, facing: number,
): Seat {
  // Kursi berada di sisi berlawanan arah hadap meja.
  const back = 0.95;
  return {
    id: `${areaId}-seat-${index}`,
    areaId,
    desk: { x, z },
    chair: { x: x - Math.sin(facing) * back, z: z - Math.cos(facing) * back },
    facing,
    kind: "desk",
  };
}

const NORTH = Math.PI; // menghadap -z (monitor di dinding utara)
const SOUTH = 0;
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;

export const OFFICE_AREAS: OfficeArea[] = [
  {
    id: "ceo", name: "CEO / Manajemen", icon: "👑",
    floor: "#3b2f5e", accent: "#a78bfa",
    rect: { x1: -23, z1: -16, x2: -14, z2: -7.5 },
    doors: [{ x: -18.5, z: -7.5 }],
    seats: [
      deskSeat("ceo", 0, -18.5, -13.6, SOUTH),
      deskSeat("ceo", 1, -21.2, -10.2, EAST),
      deskSeat("ceo", 2, -15.8, -10.2, WEST),
    ],
    spots: [{ x: -18.5, z: -9.2 }, { x: -21, z: -14.6 }],
  },
  {
    id: "research", name: "Research", icon: "🔬",
    floor: "#123c4a", accent: "#38bdf8",
    rect: { x1: -14, z1: -16, x2: -5, z2: -7.5 },
    doors: [{ x: -9.5, z: -7.5 }],
    seats: [
      deskSeat("research", 0, -12.2, -14.6, NORTH),
      deskSeat("research", 1, -9.5, -14.6, NORTH),
      deskSeat("research", 2, -6.8, -14.6, NORTH),
      deskSeat("research", 3, -9.5, -10.4, SOUTH),
    ],
    spots: [{ x: -12.6, z: -9.4 }, { x: -6.4, z: -9.4 }],
  },
  {
    id: "data", name: "Data Analysis", icon: "📊",
    floor: "#4a2438", accent: "#f472b6",
    rect: { x1: -5, z1: -16, x2: 4, z2: -7.5 },
    doors: [{ x: -0.5, z: -7.5 }],
    seats: [
      deskSeat("data", 0, -3.2, -14.6, NORTH),
      deskSeat("data", 1, -0.5, -14.6, NORTH),
      deskSeat("data", 2, 2.2, -14.6, NORTH),
      deskSeat("data", 3, -0.5, -10.4, SOUTH),
    ],
    spots: [{ x: -3.8, z: -9.4 }, { x: 2.8, z: -9.4 }],
  },
  {
    id: "server", name: "Server / IT", icon: "🖥️",
    floor: "#1e293b", accent: "#22d3ee",
    rect: { x1: 4, z1: -16, x2: 12, z2: -7.5 },
    doors: [{ x: 8, z: -7.5 }],
    seats: [
      deskSeat("server", 0, 6.2, -10.2, WEST),
      deskSeat("server", 1, 9.8, -10.2, EAST),
      deskSeat("server", 2, 8, -13.2, NORTH),
    ],
    spots: [{ x: 5.4, z: -14.8 }, { x: 10.6, z: -14.8 }, { x: 8, z: -8.8 }],
  },
  {
    id: "meeting", name: "Meeting Room", icon: "🤝",
    floor: "#274035", accent: "#34d399",
    rect: { x1: 12, z1: -16, x2: 23, z2: -7.5 },
    doors: [{ x: 17.5, z: -7.5 }],
    seats: [
      // Kursi mengelilingi meja rapat panjang di tengah ruangan.
      ...[-3.3, -1.1, 1.1, 3.3].map((dx, i): Seat => ({
        id: `meeting-seat-${i}`, areaId: "meeting", kind: "meeting",
        desk: { x: 17.5 + dx, z: -11.8 },
        chair: { x: 17.5 + dx, z: -13.6 }, facing: SOUTH,
      })),
      ...[-3.3, -1.1, 1.1, 3.3].map((dx, i): Seat => ({
        id: `meeting-seat-${i + 4}`, areaId: "meeting", kind: "meeting",
        desk: { x: 17.5 + dx, z: -11.8 },
        chair: { x: 17.5 + dx, z: -10 }, facing: NORTH,
      })),
      { id: "meeting-seat-8", areaId: "meeting", kind: "meeting",
        desk: { x: 17.5, z: -11.8 }, chair: { x: 13.4, z: -11.8 }, facing: EAST },
      { id: "meeting-seat-9", areaId: "meeting", kind: "meeting",
        desk: { x: 17.5, z: -11.8 }, chair: { x: 21.6, z: -11.8 }, facing: WEST },
    ],
    spots: [{ x: 17.5, z: -8.8 }, { x: 14, z: -14.8 }],
  },
  {
    id: "developer", name: "Developer", icon: "💻",
    floor: "#26355e", accent: "#60a5fa",
    rect: { x1: -23, z1: -5, x2: -9, z2: 3.5 },
    doors: [{ x: -16, z: -5 }, { x: -16, z: 3.5 }],
    seats: [
      deskSeat("developer", 0, -20.8, -3.6, NORTH),
      deskSeat("developer", 1, -18.1, -3.6, NORTH),
      deskSeat("developer", 2, -15.4, -3.6, NORTH),
      deskSeat("developer", 3, -12.7, -3.6, NORTH),
      deskSeat("developer", 4, -19.4, 1.6, SOUTH),
      deskSeat("developer", 5, -16.7, 1.6, SOUTH),
      deskSeat("developer", 6, -14, 1.6, SOUTH),
      deskSeat("developer", 7, -11.3, 1.6, SOUTH),
    ],
    spots: [{ x: -21.6, z: -0.8 }, { x: -10.4, z: -0.8 }],
  },
  {
    id: "creative", name: "Creative Design", icon: "🎨",
    floor: "#4a3418", accent: "#f59e0b",
    rect: { x1: -9, z1: -5, x2: 2, z2: 3.5 },
    doors: [{ x: -3.5, z: -5 }, { x: -3.5, z: 3.5 }],
    seats: [
      deskSeat("creative", 0, -7.2, -3.6, NORTH),
      deskSeat("creative", 1, -4.5, -3.6, NORTH),
      deskSeat("creative", 2, -1.8, -3.6, NORTH),
      deskSeat("creative", 3, 0.6, -3.6, NORTH),
      deskSeat("creative", 4, -5.8, 1.6, SOUTH),
      deskSeat("creative", 5, -3.1, 1.6, SOUTH),
      deskSeat("creative", 6, -0.4, 1.6, SOUTH),
    ],
    spots: [{ x: -7.8, z: -0.8 }, { x: 0.8, z: -0.8 }],
  },
  {
    id: "marketing", name: "Marketing", icon: "📣",
    floor: "#173f35", accent: "#2dd4bf",
    rect: { x1: 2, z1: -5, x2: 12, z2: 3.5 },
    doors: [{ x: 7, z: -5 }, { x: 7, z: 3.5 }],
    seats: [
      deskSeat("marketing", 0, 3.8, -3.6, NORTH),
      deskSeat("marketing", 1, 6.5, -3.6, NORTH),
      deskSeat("marketing", 2, 9.2, -3.6, NORTH),
      deskSeat("marketing", 3, 5.1, 1.6, SOUTH),
      deskSeat("marketing", 4, 7.8, 1.6, SOUTH),
      deskSeat("marketing", 5, 10.4, 1.6, SOUTH),
    ],
    spots: [{ x: 3.2, z: -0.8 }, { x: 10.8, z: -0.8 }],
  },
  {
    id: "relax", name: "Relaxation & Coffee", icon: "☕",
    floor: "#3d2c1e", accent: "#fbbf24",
    rect: { x1: 12, z1: -5, x2: 23, z2: 3.5 },
    doors: [{ x: 17.5, z: -5 }, { x: 17.5, z: 3.5 }],
    seats: [
      { id: "relax-seat-0", areaId: "relax", kind: "sofa",
        desk: { x: 15, z: -2.6 }, chair: { x: 14.2, z: -2.6 }, facing: EAST },
      { id: "relax-seat-1", areaId: "relax", kind: "sofa",
        desk: { x: 15, z: -2.6 }, chair: { x: 15.8, z: -2.6 }, facing: EAST },
      { id: "relax-seat-2", areaId: "relax", kind: "sofa",
        desk: { x: 20.4, z: 0.8 }, chair: { x: 19.6, z: 0.8 }, facing: EAST },
      { id: "relax-seat-3", areaId: "relax", kind: "sofa",
        desk: { x: 20.4, z: 0.8 }, chair: { x: 21.2, z: 0.8 }, facing: EAST },
    ],
    spots: [
      { x: 21.6, z: -3.4 }, { x: 20.2, z: -3.2 }, { x: 13.6, z: 1.8 },
      { x: 17.5, z: -0.6 }, { x: 15.4, z: 2.2 },
    ],
  },
  {
    id: "reception", name: "Main Reception", icon: "🛎️",
    floor: "#2c3550", accent: "#818cf8",
    rect: { x1: -7, z1: 6, x2: 9, z2: 16 },
    doors: [{ x: 1, z: 6 }],
    seats: [
      { id: "reception-seat-0", areaId: "reception", kind: "counter",
        desk: { x: -0.6, z: 10.4 }, chair: { x: -0.6, z: 9.2 }, facing: SOUTH },
      { id: "reception-seat-1", areaId: "reception", kind: "counter",
        desk: { x: 2.6, z: 10.4 }, chair: { x: 2.6, z: 9.2 }, facing: SOUTH },
      deskSeat("reception", 2, -5.4, 8.2, NORTH),
      deskSeat("reception", 3, 7.4, 8.2, NORTH),
    ],
    spots: [{ x: 1, z: 13.2 }, { x: -4.4, z: 12.6 }, { x: 6.4, z: 12.6 }],
  },
];

export const AREA_BY_ID = new Map(OFFICE_AREAS.map((area) => [area.id, area]));

/** Nama area mengikuti divisi admin bila cocok (teknik -> Developer dll). */
export function areaDisplayName(area: OfficeArea, layout: OfficeLayout | null): string {
  if (!layout) return area.name;
  const match = (pattern: RegExp) =>
    layout.divisions.find((division) => pattern.test(division.name));
  const division =
    area.id === "ceo" ? match(/direksi|manajemen|utama|ceo/i)
    : area.id === "developer" || area.id === "server" ? match(/teknik|developer|it\b/i)
    : area.id === "creative" ? match(/kreatif|desain|konten/i)
    : area.id === "reception" || area.id === "marketing" ? match(/layanan|marketing|pemasaran/i)
    : undefined;
  return division ? `${area.name} • ${division.name}` : area.name;
}

export type NpcRole = {
  role: string;
  areaId: AreaId;
  /** Nama NPC simulasi pengisi peran ini. */
  simName: string;
  shirt: string;
  workStatus: WorkStatus;
  tasks: string[];
};

export const NPC_ROLES: NpcRole[] = [
  { role: "CEO", areaId: "ceo", simName: "Arka", shirt: "#7c3aed", workStatus: "WORKING",
    tasks: ["Meninjau strategi perusahaan", "Menyetujui rencana kuartal", "Membaca laporan divisi"] },
  { role: "Project Manager", areaId: "ceo", simName: "Sinta", shirt: "#db2777", workStatus: "WORKING",
    tasks: ["Menyusun jadwal sprint", "Memantau progres tim", "Menyiapkan agenda meeting"] },
  { role: "Research", areaId: "research", simName: "Bimo", shirt: "#0284c7", workStatus: "RESEARCHING",
    tasks: ["Riset tren AI terbaru", "Membandingkan model bahasa", "Menyusun ringkasan riset"] },
  { role: "Developer", areaId: "developer", simName: "Raka", shirt: "#2563eb", workStatus: "CODING",
    tasks: ["Memperbaiki bug chat room", "Menulis fitur baru", "Review kode tim"] },
  { role: "Frontend Developer", areaId: "developer", simName: "Nadia", shirt: "#0891b2", workStatus: "CODING",
    tasks: ["Memoles tampilan kantor 3D", "Memperbaiki layout HP", "Animasi antarmuka"] },
  { role: "Backend Developer", areaId: "developer", simName: "Fajar", shirt: "#1d4ed8", workStatus: "CODING",
    tasks: ["Optimasi query Supabase", "Menjaga API AI tetap cepat", "Migrasi database"] },
  { role: "Designer", areaId: "creative", simName: "Laras", shirt: "#d97706", workStatus: "WORKING",
    tasks: ["Desain banner baru", "Palet warna ruangan", "Mockup halaman profil"] },
  { role: "Content Creator", areaId: "creative", simName: "Dimas", shirt: "#ea580c", workStatus: "WORKING",
    tasks: ["Menulis naskah video", "Ide konten minggu ini", "Edit thumbnail"] },
  { role: "Marketing", areaId: "marketing", simName: "Putri", shirt: "#059669", workStatus: "WORKING",
    tasks: ["Kampanye pengguna baru", "Analisis kanal promosi", "Menyiapkan materi iklan"] },
  { role: "Data Analyst", areaId: "data", simName: "Galih", shirt: "#c026d3", workStatus: "ANALYZING",
    tasks: ["Menganalisis aktivitas room", "Dashboard token AI", "Laporan retensi pengguna"] },
  { role: "Security", areaId: "server", simName: "Tito", shirt: "#0f766e", workStatus: "ANALYZING",
    tasks: ["Memantau log server", "Audit keamanan API key", "Cek enkripsi chat pribadi"] },
  { role: "Writer", areaId: "creative", simName: "Maya", shirt: "#b45309", workStatus: "WORKING",
    tasks: ["Menulis artikel bantuan", "Dokumentasi fitur", "Naskah pengumuman"] },
];

const SKIN_TONES = ["#f2c79b", "#e0ac82", "#c68863", "#a96b45", "#8a5433"];
const HAIR_COLORS = ["#1f2937", "#3b2f2f", "#5b3a1e", "#111827", "#6b7280", "#7c2d12"];
const SHIRT_COLORS = [
  "#2563eb", "#059669", "#d97706", "#db2777", "#7c3aed", "#0891b2",
  "#dc2626", "#65a30d", "#9333ea", "#0d9488", "#ea580c", "#4f46e5",
];

export function hashText(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return hash;
}

export type NpcDef = {
  /** Id NPC: username AI asli, atau "sim-<peran>". */
  id: string;
  name: string;
  /** Username AI asli; null untuk NPC simulasi. */
  username: string | null;
  /** true = terhubung AI agent asli dari admin. */
  real: boolean;
  isPrimary: boolean;
  role: string;
  areaId: AreaId;
  /** Area kedua bila AI merangkap 2 divisi. */
  altAreaId: AreaId | null;
  divisionName: string;
  shirt: string;
  skin: string;
  hair: string;
  hairStyle: number;
  /** Tugas admin yang belum selesai untuk NPC ini. */
  adminTasks: Array<{ title: string; status: string; need: string }>;
  simTasks: string[];
  workStatus: WorkStatus;
  lastUsedAt: string | null;
};

function areaForDivisionName(name: string): AreaId | null {
  const lower = name.toLowerCase();
  if (/direksi|manajemen|utama|ceo/.test(lower)) return "ceo";
  if (/teknik|developer|program|it\b|server/.test(lower)) return "developer";
  if (/kreatif|desain|konten|writer|penulis/.test(lower)) return "creative";
  if (/riset|research/.test(lower)) return "research";
  if (/data|analis/.test(lower)) return "data";
  if (/marketing|pemasaran/.test(lower)) return "marketing";
  if (/layanan|pengguna|bantuan|support|cs\b/.test(lower)) return "reception";
  if (/rapat|meeting/.test(lower)) return "meeting";
  return null;
}

/**
 * Petakan AI agent aktif menjadi NPC kantor, lalu isi peran yang
 * belum terisi dengan NPC simulasi (ditandai jujur).
 *
 * Sebagian NPC dikendalikan AI asli, sebagian simulasi: admin bisa
 * memilih di /admin (layout.npcControl) NPC peran mana yang
 * dikendalikan AI dan agent mana yang mengendalikannya; peran yang
 * dipilih "simulasi" tetap NPC simulasi walau ada agent bebas.
 * Bawaan awal: AI utama menjadi CEO, AI aktif lain mengikuti divisi
 * penempatannya, peran sisanya simulasi.
 */
export function buildNpcDefs(
  layout: OfficeLayout | null,
  agents: OfficeAiAgent[],
): NpcDef[] {
  const defs: NpcDef[] = [];
  const usedRoles = new Set<string>();
  const placed = layout ? placeAgents(layout, agents).placed : [];
  const control = layout?.npcControl || [];
  const forcedSimRoles = new Set(
    control.filter((entry) => !entry.aiUsername).map((entry) => entry.role),
  );
  const explicitRoleByAgent = new Map<string, string>();
  for (const entry of control) {
    if (entry.aiUsername) explicitRoleByAgent.set(entry.aiUsername, entry.role);
  }

  const sorted = [...agents].sort((a, b) =>
    Number(b.isPrimary) - Number(a.isPrimary) || a.username.localeCompare(b.username));

  for (const agent of sorted) {
    const mine = placed.filter((item) => item.agent.username === agent.username);
    const divisions = layout ? agentDivisions(layout, placed, agent) : [];
    const placementRole = mine.find((item) => item.role)?.role || "";

    let roleDef: NpcRole | undefined;
    const explicitRole = explicitRoleByAgent.get(agent.username);
    if (explicitRole) {
      roleDef = NPC_ROLES.find((r) => r.role === explicitRole && !usedRoles.has(r.role));
    } else if (agent.isPrimary && !forcedSimRoles.has("CEO")
      && ![...explicitRoleByAgent.values()].includes("CEO")) {
      roleDef = NPC_ROLES[0];
    } else {
      const wantedArea = divisions
        .map((division) => areaForDivisionName(division.name))
        .find(Boolean);
      roleDef =
        NPC_ROLES.find((r) => !usedRoles.has(r.role) && !forcedSimRoles.has(r.role)
          && wantedArea && r.areaId === wantedArea)
        || NPC_ROLES.find((r) => !usedRoles.has(r.role) && !forcedSimRoles.has(r.role)
          && r.role !== "CEO");
    }
    if (roleDef) usedRoles.add(roleDef.role);

    const areaFromDivision = divisions
      .map((division) => areaForDivisionName(division.name))
      .find(Boolean);
    // NPC berkendali AI tinggal di area perannya; divisi penempatan
    // admin tetap menentukan bila peran tidak dipilih eksplisit.
    const areaId: AreaId = explicitRole && roleDef
      ? roleDef.areaId
      : agent.isPrimary && roleDef?.role === "CEO"
        ? "ceo"
        : areaFromDivision || roleDef?.areaId || "reception";
    const altDivision = divisions
      .map((division) => areaForDivisionName(division.name))
      .find((area) => area && area !== areaId);
    const hash = hashText(agent.username);
    const adminTasks = layout
      ? tasksForAgent(layout, agent)
          .filter((task) => task.status !== "done")
          .map((task) => ({ title: task.title, status: task.status, need: task.need }))
      : [];

    defs.push({
      id: agent.username,
      name: agent.name,
      username: agent.username,
      real: true,
      isPrimary: agent.isPrimary,
      role: roleDef?.role || placementRole || "AI Agent",
      areaId,
      altAreaId: altDivision || null,
      divisionName: divisions.map((d) => d.name).join(" + ")
        || AREA_BY_ID.get(areaId)?.name || "",
      shirt: roleDef?.shirt || SHIRT_COLORS[hash % SHIRT_COLORS.length],
      skin: SKIN_TONES[hash % SKIN_TONES.length],
      hair: HAIR_COLORS[(hash >> 3) % HAIR_COLORS.length],
      hairStyle: hash % 4,
      adminTasks,
      simTasks: roleDef?.tasks || ["Membantu pengguna di chat room", "Menjawab pertanyaan divisi"],
      workStatus: roleDef?.workStatus || "WORKING",
      lastUsedAt: agent.lastUsedAt,
    });
  }

  // Pengisi simulasi untuk peran yang belum dikendalikan AI asli
  // (termasuk yang dipaksa simulasi admin), sampai kantor terasa
  // hidup (12 NPC). Ditandai real:false di mana-mana.
  for (const roleDef of NPC_ROLES) {
    if (defs.length >= NPC_ROLES.length) break;
    if (usedRoles.has(roleDef.role)) continue;
    const hash = hashText(roleDef.role);
    defs.push({
      id: `sim-${roleDef.role.toLowerCase().replace(/[^a-z]+/g, "-")}`,
      name: roleDef.simName,
      username: null,
      real: false,
      isPrimary: false,
      role: roleDef.role,
      areaId: roleDef.areaId,
      altAreaId: null,
      divisionName: AREA_BY_ID.get(roleDef.areaId)?.name || "",
      shirt: roleDef.shirt,
      skin: SKIN_TONES[(hash >> 2) % SKIN_TONES.length],
      hair: HAIR_COLORS[(hash >> 5) % HAIR_COLORS.length],
      hairStyle: (hash >> 4) % 4,
      adminTasks: [],
      simTasks: roleDef.tasks,
      workStatus: roleDef.workStatus,
      lastUsedAt: null,
    });
  }

  // CEO selalu pertama di daftar.
  const roleOrder = new Map(NPC_ROLES.map((role, index) => [role.role, index]));
  return defs.sort((a, b) =>
    (roleOrder.get(a.role) ?? 99) - (roleOrder.get(b.role) ?? 99)
    || Number(b.real) - Number(a.real));
}

/** Cari NPC berdasarkan username AI asli. */
export function npcByUsername(defs: NpcDef[], username: string): NpcDef | undefined {
  return defs.find((def) => def.username === username.toLowerCase());
}
