// Pembangunan adegan 3D Kantor AI: gedung cutaway tanpa atap,
// sepuluh area departemen terhubung koridor, perabot low-poly
// kartun, cahaya lembut + bayangan kontak, latar biru gelap.
// Semua orisinal (primitif Three.js), tanpa aset luar.

import * as THREE from "three";
import { OFFICE_AREAS, type OfficeArea, type Seat } from "./model";
import { mat } from "./npcFigure";

export type OfficeScene = {
  group: THREE.Group;
  /** Lampu server berkedip + layar monitor untuk dianimasikan. */
  blinkers: THREE.MeshBasicMaterial[];
  screens: THREE.MeshBasicMaterial[];
};

function box(
  parent: THREE.Object3D,
  w: number, h: number, d: number,
  color: string,
  x: number, y: number, z: number,
  ry = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  // Bayangan hanya untuk perabot besar/NPC agar ringan di HP;
  // dinding, lantai, dan benda kecil cukup menerima bayangan.
  mesh.castShadow = w * h * d > 0.55;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function cyl(
  parent: THREE.Object3D,
  radiusTop: number, radiusBottom: number, height: number,
  color: string, x: number, y: number, z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 14), mat(color),
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = height > 0.9;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function ball(
  parent: THREE.Object3D, radius: number, color: string,
  x: number, y: number, z: number, sy = 1,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), mat(color));
  mesh.position.set(x, y, z);
  mesh.scale.y = sy;
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

const WALL = "#e8e2d4";
const WALL_DARK = "#cfc6b2";
const WOOD = "#a9743f";
const WOOD_DARK = "#7c5327";

/** Dinding horizontal (sepanjang x) dengan celah pintu. */
function wallX(
  parent: THREE.Object3D, z: number, x1: number, x2: number,
  height: number, color: string, gaps: number[] = [], thickness = 0.22,
) {
  const cuts = [...gaps].sort((a, b) => a - b);
  let cursor = x1;
  const segments: Array<[number, number]> = [];
  for (const gap of cuts) {
    if (gap - 0.85 > cursor) segments.push([cursor, gap - 0.85]);
    cursor = Math.max(cursor, gap + 0.85);
  }
  if (cursor < x2) segments.push([cursor, x2]);
  for (const [a, b] of segments) {
    box(parent, b - a, height, thickness, color, (a + b) / 2, height / 2, z);
  }
  // Ambang atas pintu untuk dinding tinggi.
  if (height > 1.6) {
    for (const gap of cuts) {
      box(parent, 1.7, height - 2.05, thickness, color, gap, 2.05 + (height - 2.05) / 2, z);
    }
  }
}

/** Dinding vertikal (sepanjang z) dengan celah pintu. */
function wallZ(
  parent: THREE.Object3D, x: number, z1: number, z2: number,
  height: number, color: string, gaps: number[] = [], thickness = 0.22,
) {
  const cuts = [...gaps].sort((a, b) => a - b);
  let cursor = z1;
  const segments: Array<[number, number]> = [];
  for (const gap of cuts) {
    if (gap - 0.85 > cursor) segments.push([cursor, gap - 0.85]);
    cursor = Math.max(cursor, gap + 0.85);
  }
  if (cursor < z2) segments.push([cursor, z2]);
  for (const [a, b] of segments) {
    box(parent, thickness, height, b - a, color, x, height / 2, (a + b) / 2);
  }
}

function glassWallX(parent: THREE.Object3D, z: number, x1: number, x2: number, gaps: number[]) {
  const glass = new THREE.MeshStandardMaterial({
    color: "#7dd3fc", transparent: true, opacity: 0.22, roughness: 0.15,
  });
  const cuts = [...gaps].sort((a, b) => a - b);
  let cursor = x1;
  const segments: Array<[number, number]> = [];
  for (const gap of cuts) {
    if (gap - 0.85 > cursor) segments.push([cursor, gap - 0.85]);
    cursor = Math.max(cursor, gap + 0.85);
  }
  if (cursor < x2) segments.push([cursor, x2]);
  for (const [a, b] of segments) {
    const pane = new THREE.Mesh(new THREE.BoxGeometry(b - a, 1.05, 0.07), glass);
    pane.position.set((a + b) / 2, 0.62, z);
    parent.add(pane);
    box(parent, b - a, 0.09, 0.12, "#475569", (a + b) / 2, 1.18, z);
    box(parent, b - a, 0.14, 0.12, "#475569", (a + b) / 2, 0.07, z);
  }
}

function plant(parent: THREE.Object3D, x: number, z: number, scale = 1) {
  cyl(parent, 0.26 * scale, 0.2 * scale, 0.42 * scale, "#b45309", x, 0.21 * scale, z);
  cyl(parent, 0.05 * scale, 0.07 * scale, 0.7 * scale, "#6b4423", x, 0.7 * scale, z);
  ball(parent, 0.46 * scale, "#22c55e", x, 1.25 * scale, z, 0.92);
  ball(parent, 0.34 * scale, "#16a34a", x + 0.3 * scale, 1.02 * scale, z + 0.12 * scale);
  ball(parent, 0.3 * scale, "#4ade80", x - 0.3 * scale, 1.05 * scale, z - 0.1 * scale);
}

function tree(parent: THREE.Object3D, x: number, z: number, scale = 1) {
  cyl(parent, 0.16 * scale, 0.24 * scale, 1.7 * scale, "#5b3a1e", x, 0.85 * scale, z);
  ball(parent, 1.15 * scale, "#15803d", x, 2.5 * scale, z, 0.95);
  ball(parent, 0.85 * scale, "#22c55e", x + 0.7 * scale, 2 * scale, z + 0.3 * scale);
  ball(parent, 0.75 * scale, "#16a34a", x - 0.7 * scale, 2.1 * scale, z - 0.25 * scale);
}

function shelf(parent: THREE.Object3D, x: number, z: number, ry: number, accent: string) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = ry;
  parent.add(group);
  box(group, 1.9, 2.1, 0.34, WOOD_DARK, 0, 1.05, 0);
  const bookColors = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ec4899", accent];
  for (let row = 0; row < 3; row += 1) {
    const y = 0.45 + row * 0.62;
    box(group, 1.74, 0.06, 0.3, WOOD, 0, y - 0.2, 0.04);
    for (let i = 0; i < 5; i += 1) {
      const h = 0.34 + ((i * 7 + row * 3) % 4) * 0.045;
      box(group, 0.16, h, 0.2, bookColors[(i + row * 2) % bookColors.length],
        -0.58 + i * 0.29, y + h / 2 - 0.17, 0.08);
    }
  }
}

function whiteboard(parent: THREE.Object3D, x: number, z: number, ry: number, accent: string) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = ry;
  parent.add(group);
  box(group, 2.6, 1.5, 0.09, "#f8fafc", 0, 1.75, 0);
  box(group, 2.72, 0.09, 0.12, "#64748b", 0, 2.53, 0);
  box(group, 2.72, 0.09, 0.12, "#64748b", 0, 0.97, 0);
  // Grafik batang + garis tren sederhana.
  const heights = [0.3, 0.55, 0.42, 0.78, 0.95];
  heights.forEach((h, i) => {
    box(group, 0.26, h, 0.03, i === heights.length - 1 ? accent : "#94a3b8",
      -0.95 + i * 0.42, 1.18 + h / 2, 0.07);
  });
  box(group, 0.85, 0.07, 0.03, accent, 0.72, 2.28, 0.07);
  box(group, 0.6, 0.07, 0.03, "#cbd5e1", 0.6, 2.08, 0.07);
  box(group, 0.7, 0.07, 0.03, "#cbd5e1", 0.65, 1.9, 0.07);
}

function chair(parent: THREE.Object3D, x: number, z: number, facing: number, color = "#334155") {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = facing;
  parent.add(group);
  box(group, 0.62, 0.09, 0.58, color, 0, 0.52, 0);
  box(group, 0.6, 0.72, 0.09, color, 0, 0.95, -0.3);
  cyl(group, 0.05, 0.05, 0.48, "#64748b", 0, 0.26, 0);
  cyl(group, 0.3, 0.34, 0.06, "#475569", 0, 0.05, 0);
}

function deskUnit(
  parent: THREE.Object3D, seat: Seat, accent: string, screens: THREE.MeshBasicMaterial[],
) {
  const group = new THREE.Group();
  group.position.set(seat.desk.x, 0, seat.desk.z);
  group.rotation.y = seat.facing;
  parent.add(group);
  const big = seat.areaId === "ceo" && seat.id.endsWith("0");
  const w = big ? 3 : 1.95;
  box(group, w, 0.1, 0.92, big ? WOOD_DARK : "#e7dcc8", 0, 0.76, 0);
  box(group, 0.1, 0.72, 0.8, "#94a3b8", -w / 2 + 0.12, 0.37, 0);
  box(group, 0.1, 0.72, 0.8, "#94a3b8", w / 2 - 0.12, 0.37, 0);
  // Monitor menyala menghadap kursi (ke -z lokal? kursi di belakang meja
  // relatif arah hadap, jadi layar menghadap -z).
  const screenMat = new THREE.MeshBasicMaterial({ color: accent });
  screens.push(screenMat);
  box(group, 0.92, 0.58, 0.06, "#111827", 0, 1.22, 0.24);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.48), screenMat);
  screen.position.set(0, 1.22, 0.205);
  screen.rotation.y = Math.PI;
  group.add(screen);
  // Baris "kode" di layar.
  for (let i = 0; i < 2; i += 1) {
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34 + i * 0.12, 0.045),
      new THREE.MeshBasicMaterial({ color: "#0f172a", transparent: true, opacity: 0.55 }),
    );
    line.position.set(-0.14 + i * 0.05, 1.34 - i * 0.13, 0.2);
    line.rotation.y = Math.PI;
    group.add(line);
  }
  box(group, 0.1, 0.34, 0.1, "#374151", 0, 0.94, 0.26);
  box(group, 0.78, 0.04, 0.3, "#1f2937", 0, 0.83, -0.12);
  cyl(group, 0.07, 0.06, 0.12, accent, w / 2 - 0.32, 0.87, -0.18);
  box(group, 0.34, 0.05, 0.44, "#f8fafc", -w / 2 + 0.36, 0.84, -0.05, 0.2);
  chair(parent, seat.chair.x, seat.chair.z, seat.facing, seat.areaId === "ceo" ? "#581c87" : "#334155");
}

function sofa(parent: THREE.Object3D, x: number, z: number, ry: number, color: string, width = 2.2) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = ry;
  parent.add(group);
  box(group, width, 0.42, 0.95, color, 0, 0.34, 0);
  box(group, width, 0.78, 0.24, color, 0, 0.72, -0.4);
  box(group, 0.26, 0.62, 0.95, color, -width / 2 + 0.13, 0.55, 0);
  box(group, 0.26, 0.62, 0.95, color, width / 2 - 0.13, 0.55, 0);
  box(group, width / 2 - 0.3, 0.14, 0.72, "#f8fafc", -width / 4, 0.6, 0.05);
  box(group, width / 2 - 0.3, 0.14, 0.72, "#e2e8f0", width / 4, 0.6, 0.05);
}

function areaFurniture(
  parent: THREE.Object3D, area: OfficeArea,
  screens: THREE.MeshBasicMaterial[], blinkers: THREE.MeshBasicMaterial[],
) {
  const { rect, accent } = area;
  const cx = (rect.x1 + rect.x2) / 2;
  const cz = (rect.z1 + rect.z2) / 2;
  // Karpet tengah ruangan.
  const rug = cyl(parent, 1, 1, 0.035, accent, cx, 0.09, cz + 0.4);
  rug.scale.set(Math.min(3.4, (rect.x2 - rect.x1) / 3.4), 1, Math.min(2, (rect.z2 - rect.z1) / 4.4));
  (rug.material as THREE.MeshStandardMaterial).transparent = true;

  for (const seat of area.seats) {
    if (seat.kind === "desk") deskUnit(parent, seat, accent, screens);
    else if (seat.kind === "meeting") chair(parent, seat.chair.x, seat.chair.z, seat.facing, "#065f46");
  }

  switch (area.id) {
    case "ceo":
      shelf(parent, rect.x1 + 1.1, rect.z1 + 0.55, 0, accent);
      shelf(parent, rect.x2 - 1.1, rect.z1 + 0.55, 0, accent);
      sofa(parent, cx, rect.z2 - 1.15, 0, "#6d28d9", 2.6);
      plant(parent, rect.x1 + 0.8, rect.z2 - 0.9, 1.15);
      plant(parent, rect.x2 - 0.8, rect.z2 - 0.9, 1.15);
      box(parent, 1.5, 1, 0.08, "#312e81", cx, 2, rect.z1 + 0.18);
      ball(parent, 0.3, "#facc15", cx, 2.05, rect.z1 + 0.3, 1);
      break;
    case "research":
      whiteboard(parent, cx - 2.6, rect.z1 + 0.32, 0, accent);
      shelf(parent, rect.x2 - 0.75, cz, -Math.PI / 2, accent);
      plant(parent, rect.x1 + 0.8, rect.z2 - 0.9);
      cyl(parent, 0.55, 0.55, 0.08, "#e2e8f0", cx + 2.8, 0.78, cz + 0.6);
      cyl(parent, 0.07, 0.09, 0.75, "#64748b", cx + 2.8, 0.4, cz + 0.6);
      break;
    case "data":
      whiteboard(parent, cx, rect.z1 + 0.32, 0, accent);
      shelf(parent, rect.x1 + 0.75, cz, Math.PI / 2, accent);
      plant(parent, rect.x2 - 0.8, rect.z2 - 0.9);
      break;
    case "server": {
      // Rak server berkedip di dinding utara.
      for (let i = 0; i < 4; i += 1) {
        const x = rect.x1 + 1.15 + i * 1.75;
        box(parent, 1.45, 2.5, 0.8, "#111827", x, 1.25, rect.z1 + 0.65);
        for (let row = 0; row < 5; row += 1) {
          box(parent, 1.25, 0.3, 0.05, "#1f2937", x, 0.45 + row * 0.44, rect.z1 + 1.07);
          for (let dot = 0; dot < 2; dot += 1) {
            const lightMat = new THREE.MeshBasicMaterial({
              color: ["#22c55e", "#38bdf8", "#f59e0b"][(i + row + dot) % 3],
            });
            blinkers.push(lightMat);
            const light = new THREE.Mesh(new THREE.CircleGeometry(0.045, 8), lightMat);
            light.position.set(x - 0.45 + dot * 0.3, 0.45 + row * 0.44, rect.z1 + 1.11);
            parent.add(light);
          }
        }
      }
      plant(parent, rect.x2 - 0.8, rect.z2 - 0.9, 0.9);
      break;
    }
    case "meeting": {
      const table = cyl(parent, 1, 1, 0.14, WOOD, cx, 0.8, cz - 0.05);
      table.scale.set(3.55, 1, 1.22);
      box(parent, 5.6, 0.65, 1.35, WOOD_DARK, cx, 0.38, cz - 0.05);
      // Layar presentasi besar + papan.
      box(parent, 4.6, 2, 0.1, "#0f172a", cx, 1.95, rect.z1 + 0.22);
      const presMat = new THREE.MeshBasicMaterial({ color: "#134e4a" });
      screens.push(presMat);
      const pres = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 1.72), presMat);
      pres.position.set(cx, 1.95, rect.z1 + 0.28);
      parent.add(pres);
      [0.5, 0.85, 0.65, 1.15].forEach((h, i) => {
        box(parent, 0.5, h, 0.04, accent, cx - 1.5 + i * 0.95, 1.35 + h / 2, rect.z1 + 0.32);
      });
      plant(parent, rect.x1 + 0.85, rect.z2 - 0.9, 1.1);
      plant(parent, rect.x2 - 0.85, rect.z2 - 0.9, 1.1);
      sofa(parent, rect.x2 - 1.5, cz + 2.6, -Math.PI / 2, "#047857", 2.4);
      break;
    }
    case "developer":
      whiteboard(parent, rect.x2 - 2.1, rect.z1 + 0.32, 0, accent);
      shelf(parent, rect.x1 + 0.75, cz - 0.4, Math.PI / 2, accent);
      plant(parent, rect.x2 - 0.85, rect.z2 - 0.9);
      sofa(parent, rect.x1 + 1.7, rect.z2 - 1.05, 0, "#1e40af", 2.4);
      break;
    case "creative":
      // Papan moodboard warna-warni + rak + sofa.
      box(parent, 3.2, 1.7, 0.09, "#fff7ed", cx + 2.4, 1.8, rect.z1 + 0.3);
      ["#f59e0b", "#ef4444", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"].forEach((color, i) => {
        box(parent, 0.62, 0.62, 0.04, color,
          cx + 1.45 + (i % 3) * 0.95, 2.12 - Math.floor(i / 3) * 0.8, rect.z1 + 0.37, (i % 2 ? 0.08 : -0.08));
      });
      shelf(parent, rect.x1 + 0.75, cz, Math.PI / 2, accent);
      sofa(parent, rect.x2 - 1.6, rect.z2 - 1.05, 0, "#b45309", 2.3);
      plant(parent, rect.x1 + 0.85, rect.z2 - 0.9);
      break;
    case "marketing":
      whiteboard(parent, cx + 1.8, rect.z1 + 0.32, 0, accent);
      shelf(parent, rect.x2 - 0.75, cz, -Math.PI / 2, accent);
      plant(parent, rect.x1 + 0.85, rect.z2 - 0.9);
      sofa(parent, rect.x1 + 1.65, rect.z2 - 1.05, 0, "#0f766e", 2.3);
      break;
    case "relax": {
      // Konter kopi + mesin kopi, sofa, bean bag, lampu.
      box(parent, 3.6, 1.05, 0.9, WOOD_DARK, rect.x2 - 2.2, 0.53, rect.z1 + 0.85);
      box(parent, 3.8, 0.09, 1.05, "#e7dcc8", rect.x2 - 2.2, 1.1, rect.z1 + 0.85);
      box(parent, 0.85, 0.75, 0.7, "#374151", rect.x2 - 3.2, 1.52, rect.z1 + 0.85);
      ball(parent, 0.09, "#f59e0b", rect.x2 - 3.2, 1.78, rect.z1 + 1.22);
      cyl(parent, 0.09, 0.07, 0.14, "#f8fafc", rect.x2 - 2.2, 1.22, rect.z1 + 0.95);
      cyl(parent, 0.09, 0.07, 0.14, "#fda4af", rect.x2 - 1.7, 1.22, rect.z1 + 0.8);
      sofa(parent, 14.9, -2.6, Math.PI / 2, "#92400e", 2.5);
      sofa(parent, 20.3, 0.8, Math.PI / 2, "#b45309", 2.5);
      ball(parent, 0.62, "#f59e0b", 16.2, 0.34, 1.9, 0.62);
      ball(parent, 0.62, "#0ea5e9", 18.6, 0.34, 2.2, 0.62);
      cyl(parent, 0.5, 0.5, 0.07, "#e7dcc8", 17.4, 0.62, -0.7);
      cyl(parent, 0.06, 0.08, 0.6, "#64748b", 17.4, 0.32, -0.7);
      cyl(parent, 0.04, 0.04, 1.7, "#475569", rect.x1 + 0.85, 0.85, rect.z1 + 0.85);
      ball(parent, 0.24, "#fde68a", rect.x1 + 0.85, 1.82, rect.z1 + 0.85);
      plant(parent, rect.x1 + 0.85, rect.z2 - 0.9, 1.15);
      shelf(parent, rect.x1 + 0.75, cz + 0.6, Math.PI / 2, accent);
      break;
    }
    case "reception": {
      // Meja resepsionis panjang + backdrop logo + sofa tunggu.
      box(parent, 5.6, 1.08, 1.05, "#312e81", 1, 0.54, 10.45);
      box(parent, 5.9, 0.1, 1.25, "#e0e7ff", 1, 1.13, 10.45);
      box(parent, 6.4, 2.5, 0.16, "#1e1b4b", 1, 1.65, 7.1);
      ball(parent, 0.52, "#818cf8", -0.7, 1.95, 7.24, 1);
      ball(parent, 0.34, "#facc15", 0.25, 1.95, 7.24, 1);
      box(parent, 2.4, 0.22, 0.05, "#e0e7ff", 2.5, 2.05, 7.22);
      box(parent, 1.8, 0.16, 0.05, "#a5b4fc", 2.2, 1.68, 7.22);
      for (const seat of area.seats.filter((item) => item.kind === "counter")) {
        const screenMat = new THREE.MeshBasicMaterial({ color: accent });
        screens.push(screenMat);
        box(parent, 0.85, 0.55, 0.06, "#111827", seat.desk.x, 1.55, 10.15);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.45), screenMat);
        screen.position.set(seat.desk.x, 1.55, 10.11);
        screen.rotation.y = Math.PI;
        parent.add(screen);
        chair(parent, seat.chair.x, seat.chair.z, seat.facing, "#4338ca");
      }
      sofa(parent, -4.6, 13.6, 0, "#3730a3", 2.7);
      sofa(parent, 6.6, 13.6, 0, "#3730a3", 2.7);
      plant(parent, rect.x1 + 0.9, rect.z1 + 1, 1.2);
      plant(parent, rect.x2 - 0.9, rect.z1 + 1, 1.2);
      plant(parent, -2.8, 14.8, 1.05);
      plant(parent, 4.8, 14.8, 1.05);
      break;
    }
  }
}

export function buildOfficeScene(): OfficeScene {
  const group = new THREE.Group();
  const screens: THREE.MeshBasicMaterial[] = [];
  const blinkers: THREE.MeshBasicMaterial[] = [];

  // Tanah + pelat gedung.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(46, 40), mat("#0a1128", 1),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.42;
  ground.receiveShadow = true;
  group.add(ground);
  box(group, 48.5, 0.5, 34.5, "#1b2440", 0, -0.25, 0);
  box(group, 46.6, 0.16, 32.6, "#2b3350", 0, 0.02, 0);

  // Lantai koridor + karpet jalur.
  box(group, 46, 0.1, 2.5, "#6b5636", 0, 0.06, -6.25);
  box(group, 46, 0.1, 2.5, "#6b5636", 0, 0.06, 4.75);
  box(group, 44, 0.12, 0.7, "#7c3aed", 0, 0.07, -6.25);
  box(group, 44, 0.12, 0.7, "#0ea5e9", 0, 0.07, 4.75);
  // Taman dalam depan kiri/kanan resepsionis.
  box(group, 15.6, 0.1, 9.6, "#14532d", -15.1, 0.06, 11);
  box(group, 13.6, 0.1, 9.6, "#14532d", 16.1, 0.06, 11);
  box(group, 3.2, 0.12, 9.6, "#57534e", 1, 0.07, 11.2);

  for (const area of OFFICE_AREAS) {
    const { rect } = area;
    const w = rect.x2 - rect.x1;
    const d = rect.z2 - rect.z1;
    const floor = box(group, w, 0.12, d, area.floor,
      (rect.x1 + rect.x2) / 2, 0.06, (rect.z1 + rect.z2) / 2);
    floor.castShadow = false;
    // Garis aksen tepi lantai area.
    box(group, w, 0.14, 0.14, area.accent, (rect.x1 + rect.x2) / 2, 0.07, rect.z2 - 0.07);
    areaFurniture(group, area, screens, blinkers);
  }

  // Dinding perimeter cutaway: utara & barat & timur tinggi,
  // selatan rendah agar interior terlihat kamera.
  wallX(group, -16, -23, 23, 3.3, WALL);
  wallZ(group, -23, -16, 16, 3.3, WALL_DARK);
  wallZ(group, 23, -16, 3.5, 3.3, WALL_DARK);
  wallX(group, 16, -23, 23, 0.55, WALL_DARK);
  wallZ(group, 23, 3.5, 16, 0.55, WALL_DARK);
  // Jendela dinding utara.
  for (let x = -20; x <= 20; x += 4) {
    const winMat = new THREE.MeshBasicMaterial({ color: "#bae6fd" });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.35), winMat);
    win.position.set(x, 2.25, -15.87);
    group.add(win);
    box(group, 2.55, 0.1, 0.06, "#64748b", x, 2.96, -15.86);
    box(group, 2.55, 0.1, 0.06, "#64748b", x, 1.54, -15.86);
    box(group, 0.08, 1.4, 0.06, "#64748b", x, 2.25, -15.86);
  }

  // Partisi antar ruangan.
  // Baris belakang: pemisah vertikal + dinding selatan kaca berpintu.
  for (const x of [-14, -5, 4, 12]) wallZ(group, x, -16, -7.5, 2.35, WALL);
  for (const area of OFFICE_AREAS.filter((a) => a.rect.z2 === -7.5)) {
    glassWallX(group, -7.5, area.rect.x1, area.rect.x2,
      area.doors.filter((d) => d.z === -7.5).map((d) => d.x));
  }
  // Baris tengah: dinding utara solid berpintu, pemisah, kaca selatan.
  for (const area of OFFICE_AREAS.filter((a) => a.rect.z1 === -5)) {
    wallX(group, -5, area.rect.x1, area.rect.x2, 2.35, WALL,
      area.doors.filter((d) => d.z === -5).map((d) => d.x));
    glassWallX(group, 3.5, area.rect.x1, area.rect.x2,
      area.doors.filter((d) => d.z === 3.5).map((d) => d.x));
  }
  for (const x of [-9, 2, 12]) wallZ(group, x, -5, 3.5, 2.35, WALL);
  // Resepsionis: dinding utara rendah + pemisah taman.
  wallX(group, 6, -7, 9, 1.5, WALL, [1]);
  wallZ(group, -7, 6, 16, 1.1, WALL_DARK);
  wallZ(group, 9, 6, 16, 1.1, WALL_DARK);

  // Taman depan: pohon, bangku, lampu.
  tree(group, -19, 9, 1.15);
  tree(group, -12, 13.8, 0.95);
  tree(group, 13, 13.8, 1.05);
  tree(group, 20, 9, 1.2);
  tree(group, -25.5, -2, 1.3);
  tree(group, 25.5, 6, 1.25);
  for (const [x, z] of [[-15, 11], [16.5, 11]] as const) {
    box(group, 2.2, 0.12, 0.6, WOOD, x, 0.52, z);
    box(group, 2.2, 0.5, 0.1, WOOD, x, 0.85, z - 0.28);
    box(group, 0.12, 0.5, 0.55, "#475569", x - 0.9, 0.26, z);
    box(group, 0.12, 0.5, 0.55, "#475569", x + 0.9, 0.26, z);
  }
  for (const [x, z] of [[-21, 14.5], [21, 14.5], [-21, -13], [21, -13]] as const) {
    cyl(group, 0.05, 0.07, 2.6, "#334155", x, 1.3, z);
    ball(group, 0.2, "#fde68a", x, 2.72, z);
  }

  // Bunga taman + air mancur depan.
  const flowerColors = ["#f472b6", "#facc15", "#f87171", "#c084fc", "#fb923c"];
  for (let i = 0; i < 34; i += 1) {
    const left = i % 2 === 0;
    const x = left ? -22 + ((i * 37) % 140) / 10 : 10 + ((i * 53) % 120) / 10;
    const z = 7 + ((i * 29) % 82) / 10;
    ball(group, 0.13, flowerColors[i % flowerColors.length], x, 0.2, z, 0.75);
  }
  cyl(group, 1.25, 1.4, 0.42, "#64748b", -15.5, 0.22, 11);
  cyl(group, 1.05, 1.05, 0.1, "#38bdf8", -15.5, 0.46, 11);
  cyl(group, 0.14, 0.2, 0.85, "#94a3b8", -15.5, 0.75, 11);
  ball(group, 0.34, "#bae6fd", -15.5, 1.3, 11, 0.8);

  // Bintang latar.
  const starGeo = new THREE.BufferGeometry();
  const starPos: number[] = [];
  for (let i = 0; i < 260; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 55 + Math.random() * 35;
    starPos.push(
      Math.cos(angle) * radius,
      12 + Math.random() * 34,
      Math.sin(angle) * radius,
    );
  }
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: "#cbd5e1", size: 0.32, transparent: true, opacity: 0.75,
  }));
  group.add(stars);
  ball(group, 2.2, "#fde68a", -38, 26, -42);

  return { group, blinkers, screens };
}
