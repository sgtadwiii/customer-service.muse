// Mesin simulasi NPC Kantor AI 3D: navigasi waypoint antar ruangan,
// rutinitas harian, sistem tugas, status kerja realtime, meeting,
// dan pembagian tugas dari pemilik lewat CEO.
//
// NPC adalah wujud AI agent itu sendiri (lihat model.ts): tugas dari
// admin, instruksi pemilik, meeting, dan pelayanan masuk ke NPC AI
// agent yang terhubung; NPC simulasi hanya pengisi peran awal.

import {
  AREA_BY_ID,
  OFFICE_AREAS,
  type AreaId,
  type NpcDef,
  type Seat,
  type Vec2,
  type WorkStatus,
} from "./model";

export type NpcPose = "stand" | "walk" | "sit" | "type" | "think" | "talk" | "coffee";

export type NpcSnapshot = {
  id: string;
  status: WorkStatus;
  activity: string;
  taskTitle: string;
  bubble: string;
  areaId: AreaId;
  online: boolean;
  history: string[];
};

export type SimSnapshot = {
  npcs: Record<string, NpcSnapshot>;
  clockMinutes: number;
  tasksDoneSession: number;
  tasksRunning: number;
  agentsActive: number;
};

type TaskItem = {
  title: string;
  source: "admin" | "owner" | "simulation" | "service" | "meeting";
  need?: string;
};

type Step =
  | { type: "walk"; path: Vec2[]; speed?: number }
  | { type: "sit"; seat: Seat; seconds: number; status: WorkStatus; activity: string; task?: TaskItem; bubble?: string }
  | { type: "stand"; seconds: number; status: WorkStatus; activity: string; bubble?: string; face?: Vec2 }
  | { type: "meetingSit"; seat: Seat }
  | { type: "face"; point: Vec2; seconds: number };

type NpcRuntime = {
  def: NpcDef;
  pos: Vec2;
  heading: number;
  pose: NpcPose;
  walkPhase: number;
  status: WorkStatus;
  activity: string;
  bubble: string;
  bubbleUntil: number;
  queue: TaskItem[];
  currentTask: TaskItem | null;
  plan: Step[];
  stepTime: number;
  seatId: string | null;
  homeSeat: Seat | null;
  decideAt: number;
  history: string[];
  inMeeting: boolean;
  externalUntil: number;
  talkPartnerId: string | null;
};

// ---------- Graf waypoint ----------
// Simpul: pusat ruangan, titik di dalam/luar tiap pintu, dan rantai
// koridor utara (z=-6.25) + selatan (z=4.75). NPC berjalan mengikuti
// jalur terpendek (Dijkstra), jadi tidak menembus dinding/perabot:
// meja menempel dinding, jalur bebas di tengah ruangan & koridor.

type GraphNode = { id: string; pos: Vec2; edges: Map<string, number> };

const graph = new Map<string, GraphNode>();

function addNode(id: string, pos: Vec2): GraphNode {
  let node = graph.get(id);
  if (!node) {
    node = { id, pos, edges: new Map() };
    graph.set(id, node);
  }
  return node;
}

function link(a: string, b: string) {
  const na = graph.get(a);
  const nb = graph.get(b);
  if (!na || !nb) return;
  const dist = Math.hypot(na.pos.x - nb.pos.x, na.pos.z - nb.pos.z);
  na.edges.set(b, dist);
  nb.edges.set(a, dist);
}

function buildGraph() {
  if (graph.size > 0) return;
  const corridorNorth: string[] = [];
  const corridorSouth: string[] = [];
  for (let x = -21; x <= 21; x += 3.5) {
    corridorNorth.push(addNode(`koridor-utara-${x}`, { x, z: -6.25 }).id);
    corridorSouth.push(addNode(`koridor-selatan-${x}`, { x, z: 4.75 }).id);
  }
  for (let i = 0; i < corridorNorth.length - 1; i += 1) {
    link(corridorNorth[i], corridorNorth[i + 1]);
    link(corridorSouth[i], corridorSouth[i + 1]);
  }
  // Penghubung koridor di ujung barat & timur lewat area terbuka depan.
  link(corridorNorth[0], "taman-barat");
  addNode("taman-barat", { x: -21.5, z: 0 });
  link("taman-barat", corridorSouth[0]);
  addNode("teras-timur", { x: 21.5, z: 0 });
  link(corridorNorth[corridorNorth.length - 1], "teras-timur");
  link("teras-timur", corridorSouth[corridorSouth.length - 1]);

  for (const area of OFFICE_AREAS) {
    const center = {
      x: (area.rect.x1 + area.rect.x2) / 2,
      z: (area.rect.z1 + area.rect.z2) / 2,
    };
    addNode(`pusat-${area.id}`, center);
    area.doors.forEach((door, index) => {
      const inside = {
        x: door.x + Math.sign(center.x - door.x) * 0.0,
        z: door.z + (center.z > door.z ? 1.1 : -1.1),
      };
      // Pintu di dinding timur/barat digeser masuk sepanjang x.
      if (Math.abs(door.x - area.rect.x1) < 0.01 || Math.abs(door.x - area.rect.x2) < 0.01) {
        inside.x = door.x + (center.x > door.x ? 1.1 : -1.1);
        inside.z = door.z;
      }
      const outside = {
        x: door.x * 2 - inside.x,
        z: door.z * 2 - inside.z,
      };
      addNode(`pintu-dalam-${area.id}-${index}`, inside);
      addNode(`pintu-luar-${area.id}-${index}`, outside);
      link(`pusat-${area.id}`, `pintu-dalam-${area.id}-${index}`);
      link(`pintu-dalam-${area.id}-${index}`, `pintu-luar-${area.id}-${index}`);
      const corridor = outside.z < 0 ? corridorNorth : corridorSouth;
      const sorted = [...corridor].sort((a, b) => {
        const pa = graph.get(a)!.pos;
        const pb = graph.get(b)!.pos;
        return Math.hypot(pa.x - outside.x, pa.z - outside.z)
          - Math.hypot(pb.x - outside.x, pb.z - outside.z);
      });
      link(`pintu-luar-${area.id}-${index}`, sorted[0]);
      link(`pintu-luar-${area.id}-${index}`, sorted[1]);
    });
    // Titik bebas & kursi terhubung ke pusat ruangan.
    area.spots.forEach((spot, index) => {
      addNode(`titik-${area.id}-${index}`, spot);
      link(`pusat-${area.id}`, `titik-${area.id}-${index}`);
    });
  }
}

function nearestNode(pos: Vec2): string {
  let best = "";
  let bestDist = Infinity;
  for (const node of graph.values()) {
    const dist = Math.hypot(node.pos.x - pos.x, node.pos.z - pos.z);
    if (dist < bestDist) {
      bestDist = dist;
      best = node.id;
    }
  }
  return best;
}

/** Jalur waypoint dari posisi sekarang ke tujuan (tanpa menembus dinding). */
export function findPath(from: Vec2, to: Vec2): Vec2[] {
  buildGraph();
  const start = nearestNode(from);
  const goal = nearestNode(to);
  if (start === goal) return [to];
  const dist = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, string>();
  const visited = new Set<string>();
  // Dijkstra sederhana; graf kecil (<120 simpul).
  for (;;) {
    let current = "";
    let currentDist = Infinity;
    for (const [id, value] of dist) {
      if (!visited.has(id) && value < currentDist) {
        current = id;
        currentDist = value;
      }
    }
    if (!current || current === goal) break;
    visited.add(current);
    for (const [next, weight] of graph.get(current)!.edges) {
      const total = currentDist + weight;
      if (total < (dist.get(next) ?? Infinity)) {
        dist.set(next, total);
        prev.set(next, current);
      }
    }
  }
  if (!prev.has(goal) && goal !== start) return [to];
  const ids: string[] = [goal];
  let cursor = goal;
  while (cursor !== start && prev.has(cursor)) {
    cursor = prev.get(cursor)!;
    ids.unshift(cursor);
  }
  const points = ids.map((id) => ({ ...graph.get(id)!.pos }));
  points.push(to);
  // Buang titik pertama bila sudah sangat dekat.
  return points.filter((point, index) =>
    index === points.length - 1
    || Math.hypot(point.x - from.x, point.z - from.z) > 0.35);
}

const TALK_LINES = [
  "Sudah lihat progres hari ini?",
  "Bagianmu aman? Butuh bantuan?",
  "Nanti kita sinkron di meeting ya",
  "Hasil kemarin bagus, lanjutkan",
  "Aku kirim datanya sebentar lagi",
  "Kopi dulu yuk habis ini",
];

const THINK_LINES = [
  "Hmm, cara terbaiknya…",
  "Perlu dipikir matang-matang",
  "Opsi mana yang paling aman ya?",
];

export class OfficeSimulation {
  npcs = new Map<string, NpcRuntime>();
  paused = false;
  speed = 1;
  clockMinutes = 8 * 60 + 5;
  tasksDoneSession = 0;
  private elapsed = 0;
  private seatOwner = new Map<string, string>();
  private onLog: (icon: string, text: string) => void;

  constructor(defs: NpcDef[], onLog: (icon: string, text: string) => void) {
    this.onLog = onLog;
    buildGraph();
    // Kursi rumah: tiap NPC dapat kursi di area rumahnya.
    const usedSeats = new Set<string>();
    for (const def of defs) {
      const area = AREA_BY_ID.get(def.areaId)!;
      const seat = area.seats.find(
        (item) => item.kind !== "meeting" && !usedSeats.has(item.id),
      ) || area.seats.find((item) => !usedSeats.has(item.id)) || null;
      if (seat) usedSeats.add(seat.id);
      const start = seat ? { ...seat.chair } : { ...area.spots[0] };
      const queue: TaskItem[] = def.adminTasks.map((task) => ({
        title: task.title,
        source: "admin" as const,
        need: task.need || undefined,
      }));
      const npc: NpcRuntime = {
        def,
        pos: start,
        heading: seat?.facing ?? 0,
        pose: seat ? "sit" : "stand",
        walkPhase: Math.random() * Math.PI * 2,
        status: "IDLE",
        activity: "Baru tiba di kantor",
        bubble: "",
        bubbleUntil: 0,
        queue,
        currentTask: null,
        plan: [],
        stepTime: 0,
        seatId: seat?.id ?? null,
        homeSeat: seat,
        decideAt: this.elapsed + 0.4 + Math.random() * 3,
        history: [`Masuk kantor sebagai ${def.role}${def.real ? ` (@${def.username})` : " (simulasi)"}`],
        inMeeting: false,
        externalUntil: 0,
        talkPartnerId: null,
      };
      if (seat) this.seatOwner.set(seat.id, def.id);
      this.npcs.set(def.id, npc);
    }
  }

  private log(npc: NpcRuntime, icon: string, text: string) {
    npc.history = [text, ...npc.history].slice(0, 8);
    this.onLog(icon, text);
  }

  private setBubble(npc: NpcRuntime, text: string, seconds = 5) {
    npc.bubble = text;
    npc.bubbleUntil = this.elapsed + seconds;
  }

  private walkStep(npc: NpcRuntime, to: Vec2): Step {
    return { type: "walk", path: findPath(npc.pos, to) };
  }

  private releaseSeat(npc: NpcRuntime) {
    if (npc.seatId && this.seatOwner.get(npc.seatId) === npc.def.id) {
      this.seatOwner.delete(npc.seatId);
    }
    npc.seatId = null;
  }

  private freeSeat(areaId: AreaId, kinds?: Seat["kind"][]): Seat | null {
    const area = AREA_BY_ID.get(areaId)!;
    return area.seats.find(
      (seat) => !this.seatOwner.has(seat.id) && (!kinds || kinds.includes(seat.kind)),
    ) || null;
  }

  /** Beri tugas ke NPC (pemilik/CEO, admin, pelayanan). */
  assignTask(npcId: string, title: string, source: TaskItem["source"] = "owner") {
    const npc = this.npcs.get(npcId);
    if (!npc) return;
    npc.queue.unshift({ title, source });
    this.setBubble(npc, `📋 Tugas baru: ${title.slice(0, 60)}`, 6);
    this.log(npc, "📋", `${npc.def.name} (${npc.def.role}) menerima tugas: ${title}`);
    if (!npc.inMeeting && this.elapsed >= npc.externalUntil) {
      npc.plan = [];
      npc.currentTask = null;
      npc.decideAt = this.elapsed;
    }
  }

  /** Balon + status eksternal (menjawab chat, pelayanan, error AI). */
  setExternal(npcId: string, bubble: string, status: WorkStatus, seconds = 6) {
    const npc = this.npcs.get(npcId);
    if (!npc) return;
    npc.status = status;
    npc.activity = bubble.replace(/^[^\w]+/, "");
    this.setBubble(npc, bubble, seconds);
    npc.externalUntil = this.elapsed + seconds;
    if (status === "ERROR") {
      this.log(npc, "⚠️", `${npc.def.name} mengalami error: ${npc.activity}`);
    }
  }

  /** Peserta meeting berkumpul di ruang rapat; yang lain tetap kerja. */
  setMeeting(npcIds: string[], topic: string) {
    const meetingArea = AREA_BY_ID.get("meeting")!;
    const seats = meetingArea.seats.filter((seat) => seat.kind === "meeting");
    npcIds.forEach((id, index) => {
      const npc = this.npcs.get(id);
      if (!npc) return;
      npc.inMeeting = true;
      this.releaseSeat(npc);
      const seat = seats[index % seats.length];
      this.seatOwner.set(seat.id, npc.def.id);
      npc.seatId = seat.id;
      npc.plan = [
        this.walkStep(npc, seat.chair),
        { type: "meetingSit", seat },
      ];
      npc.currentTask = { title: `Meeting: ${topic}`, source: "meeting" };
      npc.status = "COMMUNICATING";
      npc.activity = `Menuju meeting: ${topic}`;
      this.setBubble(npc, "🤝 Ke ruang rapat dulu", 5);
    });
  }

  endMeeting() {
    for (const npc of this.npcs.values()) {
      if (!npc.inMeeting) continue;
      npc.inMeeting = false;
      this.releaseSeat(npc);
      npc.plan = [];
      npc.currentTask = null;
      npc.status = "IDLE";
      npc.activity = "Meeting selesai, kembali ke meja";
      this.setBubble(npc, "🏁 Meeting selesai", 4);
      npc.decideAt = this.elapsed + Math.random() * 2;
    }
  }

  /** CEO membagikan pekerjaan pemilik ke NPC sesuai peran. */
  distributeFromCeo(assignments: Array<{ npcId: string; title: string }>) {
    const ceo = [...this.npcs.values()].find((npc) => npc.def.role === "CEO")
      || [...this.npcs.values()][0];
    if (ceo) {
      ceo.status = "COMMUNICATING";
      ceo.activity = "Membagikan tugas dari pemilik ke tim";
      this.setBubble(ceo, "👑 Tugas dari pemilik saya bagikan ke tim!", 7);
      ceo.externalUntil = this.elapsed + 3;
      this.log(ceo, "👑", `${ceo.def.name} (CEO) membagikan ${assignments.length} tugas dari pemilik`);
    }
    assignments.forEach((assignment, index) => {
      window.setTimeout(() => {
        this.assignTask(assignment.npcId, assignment.title, "owner");
      }, 900 + index * 700);
    });
  }

  private decide(npc: NpcRuntime) {
    const hour = Math.floor(this.clockMinutes / 60) % 24;
    const lunch = hour === 12;
    const roll = Math.random();

    // 1) Tugas antre (admin/pemilik) selalu didahulukan.
    const task = npc.queue.shift();
    if (task) {
      this.startTask(npc, task);
      return;
    }
    // 2) Makan siang / kopi.
    if ((lunch && roll < 0.55) || roll < 0.1) {
      const seat = this.freeSeat("relax", ["sofa"]);
      const area = AREA_BY_ID.get("relax")!;
      const spot = area.spots[Math.floor(Math.random() * area.spots.length)];
      npc.status = "IDLE";
      npc.activity = lunch ? "Makan siang di area kopi" : "Istirahat kopi";
      npc.plan = seat
        ? [this.walkStep(npc, seat.chair),
           { type: "sit", seat, seconds: 9 + Math.random() * 8, status: "IDLE",
             activity: npc.activity, bubble: lunch ? "🍽️ Makan siang dulu" : "☕ Kopi dulu biar fokus" }]
        : [this.walkStep(npc, spot),
           { type: "stand", seconds: 8 + Math.random() * 6, status: "IDLE",
             activity: npc.activity, bubble: "☕ Kopi dulu biar fokus" }];
      return;
    }
    // 3) Ngobrol dengan NPC lain yang sedang santai.
    if (roll < 0.24) {
      const partners = [...this.npcs.values()].filter(
        (other) => other.def.id !== npc.def.id && !other.inMeeting
          && (other.status === "IDLE" || other.status === "THINKING")
          && this.elapsed >= other.externalUntil,
      );
      const partner = partners[Math.floor(Math.random() * partners.length)];
      if (partner) {
        const near = {
          x: partner.pos.x + Math.sin(partner.heading) * 1.15,
          z: partner.pos.z + Math.cos(partner.heading) * 1.15,
        };
        npc.talkPartnerId = partner.def.id;
        partner.talkPartnerId = npc.def.id;
        npc.status = "COMMUNICATING";
        npc.activity = `Berbicara dengan ${partner.def.name}`;
        partner.status = "COMMUNICATING";
        partner.activity = `Berbicara dengan ${npc.def.name}`;
        partner.plan = [{ type: "face", point: npc.pos, seconds: 7 }];
        partner.decideAt = this.elapsed + 8;
        npc.plan = [
          this.walkStep(npc, near),
          { type: "face", point: partner.pos, seconds: 7 },
        ];
        this.setBubble(npc, `💬 ${TALK_LINES[Math.floor(Math.random() * TALK_LINES.length)]}`, 7);
        window.setTimeout(() => {
          if (partner.talkPartnerId === npc.def.id) {
            this.setBubble(partner, "💬 Siap, aku kerjakan ya", 5);
          }
        }, 3200);
        return;
      }
    }
    // 4) Berpikir / riset di whiteboard area sendiri atau Research.
    if (roll < 0.36) {
      const areaId = npc.def.role === "Research" || Math.random() < 0.35
        ? "research" : npc.def.areaId;
      const area = AREA_BY_ID.get(areaId)!;
      const spot = area.spots[Math.floor(Math.random() * area.spots.length)];
      const researching = areaId === "research";
      npc.status = researching ? "RESEARCHING" : "THINKING";
      npc.activity = researching ? "Riset di papan Research" : "Berdiri berpikir";
      npc.plan = [
        this.walkStep(npc, spot),
        { type: "stand", seconds: 8 + Math.random() * 7,
          status: npc.status, activity: npc.activity,
          bubble: researching ? "🔬 Mengumpulkan referensi…" : `💭 ${THINK_LINES[Math.floor(Math.random() * THINK_LINES.length)]}` },
      ];
      return;
    }
    // 5) Kunjungi area divisi kedua (merangkap) atau divisi lain.
    if (roll < 0.44 && npc.def.altAreaId) {
      const area = AREA_BY_ID.get(npc.def.altAreaId)!;
      const spot = area.spots[Math.floor(Math.random() * area.spots.length)];
      npc.status = "COMMUNICATING";
      npc.activity = `Koordinasi di ${area.name} (merangkap)`;
      npc.plan = [
        this.walkStep(npc, spot),
        { type: "stand", seconds: 7 + Math.random() * 6, status: "COMMUNICATING",
          activity: npc.activity, bubble: `🔀 Koordinasi ${area.name}` },
      ];
      return;
    }
    // 6) Kerja tugas simulasi peran di meja sendiri.
    const title = npc.def.simTasks[Math.floor(Math.random() * npc.def.simTasks.length)];
    this.startTask(npc, { title, source: "simulation" });
  }

  private startTask(npc: NpcRuntime, task: TaskItem) {
    const seat = npc.homeSeat && !this.seatOwner.has(npc.homeSeat.id)
      ? npc.homeSeat
      : this.freeSeat(npc.def.areaId, ["desk", "counter"]) || npc.homeSeat;
    npc.currentTask = task;
    npc.status = npc.def.workStatus;
    npc.activity = task.title;
    if (task.need) {
      this.setBubble(npc, `🙏 Butuh: ${task.need}`, 7);
    } else if (task.source !== "simulation") {
      this.setBubble(npc, `🔨 ${task.title.slice(0, 56)}`, 6);
    }
    const seconds = task.source === "simulation"
      ? 10 + Math.random() * 14
      : 14 + Math.random() * 12;
    if (seat) {
      npc.plan = [
        this.walkStep(npc, seat.chair),
        { type: "sit", seat, seconds, status: npc.def.workStatus,
          activity: task.title, task },
      ];
    } else {
      const area = AREA_BY_ID.get(npc.def.areaId)!;
      npc.plan = [
        this.walkStep(npc, area.spots[0]),
        { type: "stand", seconds, status: npc.def.workStatus, activity: task.title },
      ];
    }
  }

  private finishStep(npc: NpcRuntime, step: Step) {
    if (step.type === "sit" && step.task) {
      npc.status = "COMPLETED";
      npc.activity = `Selesai: ${step.task.title}`;
      this.setBubble(npc, `✅ COMPLETED: ${step.task.title.slice(0, 52)}`, 5);
      this.tasksDoneSession += 1;
      this.log(npc, "✅", `${npc.def.name} menyelesaikan: ${step.task.title}`);
      npc.currentTask = null;
      npc.externalUntil = this.elapsed + 3.5;
    }
    if (step.type === "face" && npc.talkPartnerId) {
      const partner = this.npcs.get(npc.talkPartnerId);
      if (partner && partner.talkPartnerId === npc.def.id) partner.talkPartnerId = null;
      npc.talkPartnerId = null;
    }
  }

  update(dtReal: number) {
    if (this.paused) return;
    const dt = Math.min(dtReal, 0.1) * this.speed;
    this.elapsed += dt;
    this.clockMinutes = (this.clockMinutes + dt) % (24 * 60); // 1 dtk = 1 menit simulasi

    for (const npc of this.npcs.values()) {
      if (npc.bubble && this.elapsed > npc.bubbleUntil) npc.bubble = "";
      const step = npc.plan[0];
      if (!step) {
        npc.pose = npc.seatId ? "sit" : "stand";
        if (!npc.inMeeting && this.elapsed >= npc.decideAt
          && this.elapsed >= npc.externalUntil) {
          this.decide(npc);
        }
        continue;
      }
      if (step.type === "walk") {
        const target = step.path[0];
        if (!target) {
          npc.plan.shift();
          continue;
        }
        const dx = target.x - npc.pos.x;
        const dz = target.z - npc.pos.z;
        const dist = Math.hypot(dx, dz);
        const speed = 2.6;
        npc.pose = "walk";
        if (dist < 0.12) {
          npc.pos = { ...target };
          step.path.shift();
          if (step.path.length === 0) npc.plan.shift();
        } else {
          npc.heading = Math.atan2(dx, dz);
          const move = Math.min(dist, speed * dt);
          npc.pos.x += (dx / dist) * move;
          npc.pos.z += (dz / dist) * move;
          npc.walkPhase += dt * 9;
        }
        continue;
      }
      if (step.type === "sit" || step.type === "meetingSit") {
        if (npc.seatId !== step.seat.id) {
          this.releaseSeat(npc);
          this.seatOwner.set(step.seat.id, npc.def.id);
          npc.seatId = step.seat.id;
        }
        npc.pos = { ...step.seat.chair };
        npc.heading = step.seat.facing;
        npc.pose = step.type === "meetingSit" ? "talk" : "type";
        if (step.type === "sit") {
          npc.status = step.status;
          npc.activity = step.activity;
          if (step.bubble && npc.bubble !== step.bubble) this.setBubble(npc, step.bubble, 6);
          npc.stepTime += dt;
          if (npc.stepTime >= step.seconds) {
            npc.stepTime = 0;
            npc.plan.shift();
            this.finishStep(npc, step);
            npc.decideAt = this.elapsed + 1 + Math.random() * 4;
          }
        } else {
          npc.status = "COMMUNICATING";
          npc.activity = npc.currentTask?.title || "Meeting di ruang rapat";
        }
        continue;
      }
      if (step.type === "stand" || step.type === "face") {
        this.releaseSeat(npc);
        npc.pose = step.type === "face" ? "talk"
          : step.status === "THINKING" ? "think"
          : step.activity.includes("kopi") || step.activity.includes("Makan") ? "coffee"
          : "stand";
        if (step.type === "stand") {
          npc.status = step.status;
          npc.activity = step.activity;
          if (step.bubble && npc.bubble !== step.bubble) this.setBubble(npc, step.bubble, 6);
          if (step.face) npc.heading = Math.atan2(step.face.x - npc.pos.x, step.face.z - npc.pos.z);
        } else {
          npc.heading = Math.atan2(step.point.x - npc.pos.x, step.point.z - npc.pos.z);
        }
        npc.stepTime += dt;
        if (npc.stepTime >= step.seconds) {
          npc.stepTime = 0;
          npc.plan.shift();
          this.finishStep(npc, step);
          if (npc.plan.length === 0) {
            npc.status = "IDLE";
            npc.decideAt = this.elapsed + 1 + Math.random() * 5;
          }
        }
      }
    }
  }

  areaOf(npc: NpcRuntime): AreaId {
    for (const area of OFFICE_AREAS) {
      const { x1, z1, x2, z2 } = area.rect;
      if (npc.pos.x >= x1 && npc.pos.x <= x2 && npc.pos.z >= z1 && npc.pos.z <= z2) {
        return area.id;
      }
    }
    return npc.def.areaId;
  }

  snapshot(): SimSnapshot {
    const npcs: Record<string, NpcSnapshot> = {};
    let tasksRunning = 0;
    let agentsActive = 0;
    for (const npc of this.npcs.values()) {
      const active = !["IDLE", "COMPLETED"].includes(npc.status);
      if (active) agentsActive += 1;
      if (npc.currentTask || npc.queue.length > 0) tasksRunning += 1;
      npcs[npc.def.id] = {
        id: npc.def.id,
        status: npc.status,
        activity: npc.activity,
        taskTitle: npc.currentTask?.title || npc.queue[0]?.title || "",
        bubble: npc.bubble,
        areaId: this.areaOf(npc),
        online: npc.def.real,
        history: npc.history,
      };
    }
    return {
      npcs,
      clockMinutes: this.clockMinutes,
      tasksDoneSession: this.tasksDoneSession,
      tasksRunning,
      agentsActive,
    };
  }
}
