// Figur NPC low-poly kartun 3D yang bisa dipakai ulang: badan,
// kepala, rambut, lengan, kaki, dengan pose duduk/mengetik, berjalan,
// berdiri, berpikir, berbicara, dan minum kopi. NPC adalah wujud AI
// agent itu sendiri; warna pakaian mengikuti peran/agent-nya.

import * as THREE from "three";
import type { NpcDef } from "./model";
import type { NpcPose } from "./simulation";

const materialCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string, roughness = 0.85): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}`;
  let material = materialCache.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
    materialCache.set(key, material);
  }
  return material;
}

export type NpcFigure = {
  group: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  ring: THREE.Mesh;
  mug: THREE.Mesh;
  hit: THREE.Mesh;
};

function limb(
  radius: number, length: number, color: string, x: number, y: number,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  const geometry = new THREE.CapsuleGeometry(radius, length, 3, 8);
  geometry.translate(0, -(length / 2 + radius * 0.4), 0);
  const mesh = new THREE.Mesh(geometry, mat(color));
  mesh.castShadow = true;
  pivot.add(mesh);
  return pivot;
}

export function buildNpcFigure(def: NpcDef): NpcFigure {
  const group = new THREE.Group();
  group.scale.setScalar(1.18);
  const body = new THREE.Group();
  group.add(body);

  // Bayangan kontak lembut di lantai.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 20),
    new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.32 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  const pants = def.role === "CEO" ? "#1e293b" : "#334155";
  const legL = limb(0.105, 0.62, pants, -0.14, 0.92);
  const legR = limb(0.105, 0.62, pants, 0.14, 0.92);
  for (const leg of [legL, legR]) {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.09, 0.3), mat("#111827"));
    shoe.position.set(0, -0.88, 0.06);
    shoe.castShadow = true;
    leg.add(shoe);
    body.add(leg);
  }

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.42, 4, 10), mat(def.shirt));
  torso.position.y = 1.24;
  torso.scale.set(1, 1, 0.78);
  torso.castShadow = true;
  body.add(torso);
  // Kerah / dasi kecil untuk CEO dan PM.
  if (def.role === "CEO" || def.role === "Project Manager") {
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.03), mat("#f8fafc"));
    tie.position.set(0, 1.32, 0.22);
    body.add(tie);
  }

  const armL = limb(0.085, 0.46, def.shirt, -0.34, 1.46);
  const armR = limb(0.085, 0.46, def.shirt, 0.34, 1.46);
  for (const arm of [armL, armR]) {
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), mat(def.skin));
    hand.position.y = -0.58;
    arm.add(hand);
    body.add(arm);
  }
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.06, 0.12, 10), mat("#f8fafc"),
  );
  mug.position.set(0, -0.62, 0.08);
  mug.visible = false;
  armR.add(mug);

  const head = new THREE.Group();
  head.position.y = 1.82;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.245, 14, 12), mat(def.skin));
  skull.castShadow = true;
  head.add(skull);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 6, 6),
      new THREE.MeshBasicMaterial({ color: "#111827" }),
    );
    eye.position.set(side * 0.085, 0.02, 0.225);
    head.add(eye);
  }
  const hairMat = mat(def.hair);
  if (def.hairStyle === 0) {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat,
    );
    cap.position.y = 0.035;
    cap.rotation.x = -0.18;
    head.add(cap);
  } else if (def.hairStyle === 1) {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), hairMat,
    );
    cap.position.y = 0.03;
    head.add(cap);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), hairMat);
    bun.position.set(0, 0.2, -0.2);
    head.add(bun);
  } else if (def.hairStyle === 2) {
    const flat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.44), hairMat);
    flat.position.y = 0.2;
    flat.castShadow = true;
    head.add(flat);
  } else {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.34, 0.12), hairMat);
    side.position.set(0, 0.08, -0.18);
    head.add(side);
    const top = new THREE.Mesh(
      new THREE.SphereGeometry(0.255, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), hairMat,
    );
    top.position.y = 0.05;
    head.add(top);
  }
  body.add(head);

  // Cincin sorot saat NPC dipilih.
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.045, 8, 28),
    new THREE.MeshBasicMaterial({ color: "#facc15" }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.06;
  ring.visible = false;
  group.add(ring);

  // Silinder tak terlihat untuk klik NPC.
  const hit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.55, 2.1, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.position.y = 1.05;
  hit.userData.npcId = def.id;
  group.add(hit);

  return { group, body, head, armL, armR, legL, legR, ring, mug, hit };
}

/** Terapkan pose + animasi prosedural NPC. */
export function poseNpcFigure(
  figure: NpcFigure,
  pose: NpcPose,
  time: number,
  walkPhase: number,
  seed: number,
) {
  const { body, head, armL, armR, legL, legR, mug } = figure;
  mug.visible = pose === "coffee";
  body.rotation.set(0, 0, 0);
  head.rotation.set(0, 0, 0);
  armL.rotation.set(0, 0, 0.08);
  armR.rotation.set(0, 0, -0.08);
  legL.rotation.set(0, 0, 0);
  legR.rotation.set(0, 0, 0);
  body.position.y = 0;

  if (pose === "walk") {
    const swing = Math.sin(walkPhase) * 0.62;
    legL.rotation.x = swing;
    legR.rotation.x = -swing;
    armL.rotation.x = -swing * 0.75;
    armR.rotation.x = swing * 0.75;
    body.position.y = Math.abs(Math.cos(walkPhase)) * 0.055;
    body.rotation.x = 0.07;
  } else if (pose === "sit" || pose === "type") {
    body.position.y = -0.44;
    legL.rotation.x = -1.42;
    legR.rotation.x = -1.42;
    body.rotation.x = 0.06;
    if (pose === "type") {
      const type = Math.sin(time * 11 + seed) * 0.14;
      armL.rotation.x = -1.02 + type;
      armR.rotation.x = -1.02 - type;
      head.rotation.x = 0.14;
    } else {
      armL.rotation.x = -0.55;
      armR.rotation.x = -0.55;
    }
  } else if (pose === "think") {
    armR.rotation.x = -2.25;
    armR.rotation.z = -0.35;
    armL.rotation.x = -0.5;
    armL.rotation.z = 0.55;
    head.rotation.z = 0.14;
    head.rotation.x = 0.18;
    body.position.y = Math.sin(time * 1.6 + seed) * 0.015;
  } else if (pose === "talk") {
    const gesture = Math.sin(time * 4.6 + seed);
    armL.rotation.x = -0.55 + gesture * 0.3;
    armR.rotation.x = -0.55 - gesture * 0.3;
    head.rotation.x = Math.sin(time * 3.4 + seed) * 0.07;
    body.position.y = Math.abs(Math.sin(time * 4.6 + seed)) * 0.02;
  } else if (pose === "coffee") {
    const sip = (Math.sin(time * 0.9 + seed) + 1) / 2;
    armR.rotation.x = -0.7 - sip * 1.15;
    armL.rotation.x = -0.25;
    head.rotation.x = -sip * 0.16;
    body.position.y = Math.sin(time * 1.8 + seed) * 0.015;
  } else {
    // Diam: napas + lihat sekeliling pelan.
    armL.rotation.x = Math.sin(time * 1.7 + seed) * 0.06;
    armR.rotation.x = -Math.sin(time * 1.7 + seed) * 0.06;
    head.rotation.y = Math.sin(time * 0.55 + seed * 2) * 0.42;
    body.position.y = Math.sin(time * 2 + seed) * 0.018;
  }
}
