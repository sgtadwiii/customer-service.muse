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

export type OfficeLayout = {
  title: string;
  buildings: OfficeBuilding[];
  divisions: OfficeDivision[];
  placements: OfficePlacement[];
};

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
    const key = aiId || aiUsername;
    if (!key || placedAi.has(key)) return;
    const building = buildings.find((b) => b.id === placement.buildingId);
    const room = building?.rooms.find((r) => r.id === placement.roomId);
    if (!building || !room) return;
    placedAi.add(key);
    placements.push({
      aiId,
      aiUsername,
      buildingId: building.id,
      roomId: room.id,
      role: cleanText(placement.role, "", 40),
    });
  });

  return {
    title: cleanText(value.title, DEFAULT_OFFICE_LAYOUT.title),
    buildings,
    divisions,
    placements,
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
    const placement = layout.placements.find(
      (item) =>
        (item.aiId && agent.id && item.aiId === agent.id) ||
        (item.aiUsername && item.aiUsername === agent.username),
    );
    const building = placement
      ? layout.buildings.find((b) => b.id === placement.buildingId)
      : undefined;
    const room = building?.rooms.find((r) => r.id === placement?.roomId);
    if (!placement || !building || !room) {
      lobby.push(agent);
      continue;
    }
    const division =
      layout.divisions.find((d) => d.id === room.divisionId) || layout.divisions[0];
    placed.push({ agent, building, room, division, role: placement.role });
  }
  return { placed, lobby };
}
