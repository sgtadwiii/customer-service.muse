"use client";

// Dunia mini Kantor AI 3D sungguhan (Three.js): kamera isometrik
// ortografik tiga perempat dari atas, gedung cutaway tanpa atap,
// NPC AI agent bergerak dengan navigasi waypoint, label nama +
// indikator status + balon bicara di atas kepala, klik NPC untuk
// memeriksa, putar/zoom/geser kamera, jeda simulasi.
//
// NPC adalah wujud AI agent itu sendiri: NPC berkendali AI memakai
// nama/username/peran/divisi/tugas/status agent aslinya; NPC
// simulasi ditandai jujur di labelnya.

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import * as THREE from "three";
import type { OfficeLayout } from "@/lib/office";
import {
  OFFICE_AREAS,
  WORK_STATUS_COLOR,
  WORK_STATUS_LABEL,
  areaDisplayName,
  type NpcDef,
  type WorkStatus,
} from "./model";
import { buildNpcFigure, poseNpcFigure, type NpcFigure } from "./npcFigure";
import { buildOfficeScene } from "./scene";
import { OfficeSimulation, type SimSnapshot } from "./simulation";

export type OfficeWorldHandle = {
  assignTask: (npcId: string, title: string) => void;
  distributeFromCeo: (assignments: Array<{ npcId: string; title: string }>) => void;
  setMeeting: (npcIds: string[], topic: string) => void;
  endMeeting: () => void;
  setExternal: (npcId: string, bubble: string, status: WorkStatus, seconds?: number) => void;
  focusNpc: (npcId: string) => void;
  resetCamera: () => void;
  zoomBy: (factor: number) => void;
};

type Props = {
  defs: NpcDef[];
  layout: OfficeLayout | null;
  selectedId: string;
  paused: boolean;
  speed: number;
  onSelect: (npcId: string) => void;
  onSnapshot: (snapshot: SimSnapshot) => void;
  onLog: (icon: string, text: string) => void;
};

const OfficeWorld = forwardRef<OfficeWorldHandle, Props>(function OfficeWorld(
  { defs, layout, selectedId, paused, speed, onSelect, onSnapshot, onLog },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef(new Map<string, HTMLDivElement>());
  const roomLabelRefs = useRef(new Map<string, HTMLDivElement>());
  const simRef = useRef<OfficeSimulation | null>(null);
  const cameraState = useRef({
    azimuth: Math.PI / 4,
    elevation: 0.72,
    zoom: 1,
    target: new THREE.Vector3(0, 0, 0.4),
    focusTarget: null as THREE.Vector3 | null,
  });
  const callbacks = useRef({ onSelect, onSnapshot, onLog });
  callbacks.current = { onSelect, onSnapshot, onLog };
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const defsKey = useMemo(
    () => defs.map((def) =>
      `${def.id}|${def.name}|${def.role}|${def.areaId}|${def.altAreaId || ""}|${def.adminTasks.map((t) => t.title).join(",")}`,
    ).join(";"),
    [defs],
  );

  useImperativeHandle(ref, () => ({
    assignTask: (npcId, title) => simRef.current?.assignTask(npcId, title, "owner"),
    distributeFromCeo: (assignments) => simRef.current?.distributeFromCeo(assignments),
    setMeeting: (npcIds, topic) => simRef.current?.setMeeting(npcIds, topic),
    endMeeting: () => simRef.current?.endMeeting(),
    setExternal: (npcId, bubble, status, seconds) =>
      simRef.current?.setExternal(npcId, bubble, status, seconds),
    focusNpc: (npcId) => {
      const npc = simRef.current?.npcs.get(npcId);
      if (npc) {
        cameraState.current.focusTarget = new THREE.Vector3(npc.pos.x, 0, npc.pos.z);
      }
    },
    resetCamera: () => {
      cameraState.current.azimuth = Math.PI / 4;
      cameraState.current.elevation = 0.72;
      cameraState.current.zoom = 1;
      cameraState.current.focusTarget = new THREE.Vector3(0, 0, 0.4);
    },
    zoomBy: (factor) => {
      cameraState.current.zoom = Math.max(
        0.55, Math.min(2.8, cameraState.current.zoom * factor),
      );
    },
  }), []);

  useEffect(() => {
    if (simRef.current) {
      simRef.current.paused = paused;
      simRef.current.speed = speed;
    }
  }, [paused, speed]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      host.innerHTML = "<p class='office3d-fallback'>Browser ini tidak mendukung WebGL, kantor 3D tidak bisa ditampilkan. Coba browser lain.</p>";
      return;
    }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    host.appendChild(renderer.domElement);
    renderer.domElement.className = "office3d-canvas";
    renderer.domElement.setAttribute("aria-label", "Kantor AI 3D interaktif. Seret untuk memutar kamera, klik NPC untuk info.");

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#070b1a");
    scene.fog = new THREE.Fog("#070b1a", 95, 175);

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 260);

    scene.add(new THREE.HemisphereLight("#dbeafe", "#1e293b", 1.05));
    const sun = new THREE.DirectionalLight("#fff7e0", 2.1);
    sun.position.set(22, 34, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -36;
    sun.shadow.camera.right = 36;
    sun.shadow.camera.top = 36;
    sun.shadow.camera.bottom = -36;
    sun.shadow.camera.far = 95;
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    const fill = new THREE.DirectionalLight("#93c5fd", 0.5);
    fill.position.set(-20, 18, -12);
    scene.add(fill);

    const office = buildOfficeScene();
    scene.add(office.group);

    const sim = new OfficeSimulation(defs, (icon, text) => callbacks.current.onLog(icon, text));
    sim.paused = paused;
    sim.speed = speed;
    simRef.current = sim;

    const figures = new Map<string, NpcFigure>();
    const hitMeshes: THREE.Mesh[] = [];
    for (const def of defs) {
      const figure = buildNpcFigure(def);
      figures.set(def.id, figure);
      hitMeshes.push(figure.hit);
      scene.add(figure.group);
    }

    function resize() {
      const width = host!.clientWidth || 800;
      const height = host!.clientHeight || 520;
      renderer.setSize(width, height);
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    // --- Kendali kamera: seret putar, roda/pinch zoom, geser pan ---
    const pointers = new Map<number, { x: number; y: number }>();
    let dragMoved = 0;
    let lastPinch = 0;
    const canvas = renderer.domElement;
    canvas.style.touchAction = "none";

    function onPointerDown(event: PointerEvent) {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      dragMoved = 0;
      canvas.setPointerCapture(event.pointerId);
    }
    function onPointerMove(event: PointerEvent) {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const cam = cameraState.current;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const pinch = Math.hypot(a.x - b.x, a.y - b.y);
        if (lastPinch > 0) {
          cam.zoom = Math.max(0.55, Math.min(2.8, cam.zoom * (pinch / lastPinch)));
        }
        lastPinch = pinch;
        dragMoved += Math.abs(dx) + Math.abs(dy);
        return;
      }
      dragMoved += Math.abs(dx) + Math.abs(dy);
      if (event.shiftKey || event.button === 2 || event.buttons === 4) {
        const scale = 26 / (cam.zoom * Math.max(host!.clientHeight, 300));
        const right = new THREE.Vector3(Math.cos(cam.azimuth), 0, -Math.sin(cam.azimuth));
        const forward = new THREE.Vector3(-Math.sin(cam.azimuth), 0, -Math.cos(cam.azimuth));
        cam.target.addScaledVector(right, -dx * scale * 2.2);
        cam.target.addScaledVector(forward, dy * scale * 2.2);
        cam.target.x = Math.max(-24, Math.min(24, cam.target.x));
        cam.target.z = Math.max(-18, Math.min(18, cam.target.z));
        cam.focusTarget = null;
      } else {
        cam.azimuth = Math.max(-0.45, Math.min(2.0, cam.azimuth - dx * 0.005));
        cam.elevation = Math.max(0.34, Math.min(1.18, cam.elevation + dy * 0.004));
      }
    }
    function onPointerUp(event: PointerEvent) {
      const wasClick = dragMoved < 6 && pointers.size === 1;
      pointers.delete(event.pointerId);
      lastPinch = 0;
      if (!wasClick) return;
      const rect = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      const npcId = hits[0]?.object.userData.npcId as string | undefined;
      if (npcId) callbacks.current.onSelect(npcId);
    }
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const cam = cameraState.current;
      cam.zoom = Math.max(0.55, Math.min(2.8, cam.zoom * (event.deltaY < 0 ? 1.09 : 0.92)));
    }
    function onContextMenu(event: Event) {
      event.preventDefault();
    }
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", onContextMenu);

    const clock = new THREE.Clock();
    let raf = 0;
    let snapshotAt = 0;
    const projectVector = new THREE.Vector3();

    function projectLabel(
      element: HTMLDivElement | undefined,
      world: THREE.Vector3,
      width: number,
      height: number,
    ) {
      if (!element) return;
      projectVector.copy(world).project(camera);
      const visible = projectVector.z < 1
        && Math.abs(projectVector.x) < 1.08 && Math.abs(projectVector.y) < 1.08;
      element.style.opacity = visible ? "1" : "0";
      if (!visible) return;
      const x = (projectVector.x * 0.5 + 0.5) * width;
      const y = (-projectVector.y * 0.5 + 0.5) * height;
      element.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }

    function animate() {
      raf = requestAnimationFrame(animate);
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.08);
      const time = clock.elapsedTime;
      // Simulasi mengikuti waktu nyata walau frame lambat.
      sim.update(Math.min(rawDt, 0.3));

      const cam = cameraState.current;
      if (cam.focusTarget) {
        cam.target.lerp(cam.focusTarget, 0.07);
        if (cam.target.distanceTo(cam.focusTarget) < 0.08) cam.focusTarget = null;
      }
      const width = host!.clientWidth || 800;
      const height = host!.clientHeight || 520;
      const aspect = width / height;
      // Seluruh gedung terlihat: sesuaikan frustum dengan aspek layar.
      const halfH = (aspect < 1 ? 24 / Math.max(aspect, 0.42) * 0.62 : 19) / cam.zoom;
      camera.left = -halfH * aspect;
      camera.right = halfH * aspect;
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.updateProjectionMatrix();
      const distance = 85;
      camera.position.set(
        cam.target.x + Math.sin(cam.azimuth) * Math.cos(cam.elevation) * distance,
        Math.sin(cam.elevation) * distance,
        cam.target.z + Math.cos(cam.azimuth) * Math.cos(cam.elevation) * distance,
      );
      camera.lookAt(cam.target);

      for (const [id, figure] of figures) {
        const npc = sim.npcs.get(id);
        if (!npc) continue;
        figure.group.position.set(npc.pos.x, 0.1, npc.pos.z);
        // Putar halus ke arah hadap.
        let diff = npc.heading - figure.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        figure.group.rotation.y += diff * Math.min(1, dt * 9);
        poseNpcFigure(figure, npc.pose, time, npc.walkPhase, id.length * 1.7);
        figure.ring.visible = selectedRef.current === id;
        if (figure.ring.visible) {
          const pulse = 1 + Math.sin(time * 5) * 0.09;
          figure.ring.scale.set(pulse, pulse, 1);
        }
        const label = labelRefs.current.get(id);
        if (label) {
          projectLabel(
            label,
            new THREE.Vector3(npc.pos.x, 2.68, npc.pos.z),
            width, height,
          );
          const bubble = label.querySelector<HTMLElement>(".office3d-bubble");
          if (bubble && bubble.textContent !== npc.bubble) {
            bubble.textContent = npc.bubble;
            bubble.style.display = npc.bubble ? "block" : "none";
          }
          const dot = label.querySelector<HTMLElement>(".office3d-status-dot");
          if (dot) {
            dot.style.background = WORK_STATUS_COLOR[npc.status];
            dot.title = `${WORK_STATUS_LABEL[npc.status]} — ${npc.activity}`;
          }
          const statusText = label.querySelector<HTMLElement>(".office3d-status-text");
          const statusLabel = WORK_STATUS_LABEL[npc.status];
          if (statusText && statusText.textContent !== statusLabel) {
            statusText.textContent = statusLabel;
          }
        }
      }
      for (const area of OFFICE_AREAS) {
        projectLabel(
          roomLabelRefs.current.get(area.id),
          new THREE.Vector3(
            (area.rect.x1 + area.rect.x2) / 2,
            3.15,
            (area.rect.z1 + area.rect.z2) / 2,
          ),
          width, height,
        );
      }
      office.blinkers.forEach((material, index) => {
        const on = Math.sin(time * 3.2 + index * 1.37) > -0.25;
        material.color.set(on ? ["#22c55e", "#38bdf8", "#f59e0b"][index % 3] : "#14532d");
      });

      if (time - snapshotAt > 0.45) {
        snapshotAt = time;
        callbacks.current.onSnapshot(sim.snapshot());
      }
      renderer.render(scene, camera);
    }
    animate();
    callbacks.current.onSnapshot(sim.snapshot());

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
      renderer.dispose();
      canvas.remove();
      if (simRef.current === sim) simRef.current = null;
    };
    // defsKey mewakili perubahan NPC (agent ditambah/dinonaktifkan/
    // diganti peran/divisi/tugas -> dunia dibangun ulang).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defsKey]);

  return (
    <div className="office3d-stage" ref={hostRef}>
      <div className="office3d-labels" aria-hidden="true">
        {OFFICE_AREAS.map((area) => (
          <div
            key={area.id}
            className="office3d-room-label"
            ref={(element) => {
              if (element) roomLabelRefs.current.set(area.id, element);
              else roomLabelRefs.current.delete(area.id);
            }}
          >
            {area.icon} {areaDisplayName(area, layout)}
          </div>
        ))}
        {defs.map((def) => (
          <div
            key={def.id}
            className={`office3d-npc-label ${def.real ? "real" : "sim"} ${selectedId === def.id ? "selected" : ""}`}
            ref={(element) => {
              if (element) labelRefs.current.set(def.id, element);
              else labelRefs.current.delete(def.id);
            }}
          >
            <span className="office3d-bubble" style={{ display: "none" }} />
            <span className="office3d-name">
              <i className="office3d-status-dot" />
              <strong>{def.name}</strong>
              {def.isPrimary ? " ⭐" : ""}
              <small>{def.real ? `@${def.username}` : "simulasi"}</small>
            </span>
            <span className="office3d-role">
              {def.role} • <span className="office3d-status-text">Siaga</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
});

export default OfficeWorld;
