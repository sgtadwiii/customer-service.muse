"use client";

// Kantor 3D AI agent (rute /kantor, hanya dimuat saat dibuka).
// Tampilan gedung bertingkat gaya rumah boneka 3D memakai CSS 3D
// (perspective + rotateX/rotateY + preserve-3d), tanpa Three.js/WebGL
// agar ringan dan andal di HP. Seret untuk memutar, tombol untuk
// zoom. AI agent aktif tampil bekerja di ruangan divisinya; klik
// karakter atau ruangan untuk info dan jalan men-tag AI itu di room.
// Tata letak diatur admin dari /admin, tersimpan di Supabase cs_office
// dan berubah realtime di halaman ini.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  agentStatus,
  fetchOfficeAgents,
  fetchOfficeLayout,
  placeAgents,
  subscribeOfficeLayout,
  type OfficeAiAgent,
  type OfficeLayout,
  type PlacedAgent,
} from "@/lib/office";

type Selection =
  | { kind: "agent"; placed: PlacedAgent }
  | { kind: "lobby"; agent: OfficeAiAgent }
  | { kind: "room"; buildingName: string; roomName: string; divisionName: string; floor: number; agents: PlacedAgent[] }
  | null;

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("") || "AI";
}

function AgentFigure({
  agent,
  color,
  role,
  onSelect,
}: {
  agent: OfficeAiAgent;
  color: string;
  role?: string;
  onSelect: () => void;
}) {
  const status = agentStatus(agent);
  return (
    <button
      type="button"
      className={`office-agent ${status}`}
      onClick={onSelect}
      title={`${agent.name} @${agent.username}${role ? ` • ${role}` : ""}`}
      aria-label={`${agent.name} @${agent.username}, ${status === "working" ? "sedang bekerja" : "siaga"}`}
    >
      <span className="office-agent-figure" aria-hidden="true">
        <span className="office-agent-head" style={{ background: color }}>
          {initials(agent.name)}
          <span className={`office-agent-dot ${status}`} />
        </span>
        <span className="office-agent-body" style={{ background: color }}>
          <span className="office-agent-typing"><i /><i /><i /></span>
        </span>
        <span className="office-agent-desk" />
      </span>
      <span className="office-agent-plate">
        <strong>{agent.name}</strong>
        <small>@{agent.username}{agent.isPrimary ? " • utama" : ""}</small>
        <small className={`office-agent-status ${status}`}>
          {status === "working" ? "🟢 Bekerja" : "🟡 Siaga"}
        </small>
      </span>
    </button>
  );
}

export default function Office3D() {
  const [layout, setLayout] = useState<OfficeLayout | null>(null);
  const [fromDatabase, setFromDatabase] = useState(false);
  const [agents, setAgents] = useState<OfficeAiAgent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [rotateY, setRotateY] = useState(-14);
  const [tilt, setTilt] = useState(10);
  const [zoom, setZoom] = useState(1);
  const dragRef = useRef<{ x: number; y: number; rotateY: number; tilt: number; moved: boolean } | null>(null);
  const draggedAtRef = useRef(0);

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

  const { placed, lobby } = useMemo(
    () => (layout ? placeAgents(layout, agents) : { placed: [], lobby: [] }),
    [layout, agents],
  );
  const workingCount = agents.filter((agent) => agentStatus(agent) === "working").length;

  function guardClick(action: () => void) {
    // Klik tepat setelah menyeret scene bukan klik memilih karakter.
    if (Date.now() - draggedAtRef.current < 250) return;
    action();
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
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
    setRotateY(Math.max(-38, Math.min(38, drag.rotateY + dx * 0.25)));
    setTilt(Math.max(0, Math.min(26, drag.tilt - dy * 0.15)));
  }
  function onPointerUp() {
    if (dragRef.current?.moved) draggedAtRef.current = Date.now();
    dragRef.current = null;
  }

  const selectedAgent =
    selection?.kind === "agent" ? selection.placed.agent
    : selection?.kind === "lobby" ? selection.agent
    : null;

  return (
    <main className="office-page">
      <header className="office-head">
        <div>
          <h1>🏢 {layout?.title || "Kantor AI"}</h1>
          <p>
            {loaded
              ? agents.length
                ? `${agents.length} AI agent aktif • ${workingCount} sedang bekerja • seret untuk memutar gedung`
                : "Belum ada AI agent aktif. Admin mengaktifkan AI di halaman admin."
              : "Memuat kantor..."}
          </p>
        </div>
        <Link className="room-back-link" href="/">← Ke chat room</Link>
      </header>

      <div className="office-controls" aria-label="Kontrol tampilan 3D">
        <button type="button" className="mini-btn" onClick={() => setRotateY((v) => Math.max(-38, v - 10))}>⟲ Putar</button>
        <button type="button" className="mini-btn" onClick={() => setRotateY((v) => Math.min(38, v + 10))}>Putar ⟳</button>
        <button type="button" className="mini-btn" onClick={() => setZoom((v) => Math.max(0.55, +(v - 0.15).toFixed(2)))}>− Zoom</button>
        <button type="button" className="mini-btn" onClick={() => setZoom((v) => Math.min(1.5, +(v + 0.15).toFixed(2)))}>+ Zoom</button>
        <button
          type="button"
          className="mini-btn"
          onClick={() => { setRotateY(-14); setTilt(10); setZoom(1); }}
        >
          Reset sudut
        </button>
      </div>

      {!layout ? (
        <p className="hint office-loading">Membangun gedung...</p>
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
            <div className="office-buildings">
              {layout.buildings.map((building) => (
                <section key={building.id} className="office-building" aria-label={building.name}>
                  <div className="office-roof">
                    <span className="office-roof-sign">{building.name}</span>
                  </div>
                  {Array.from({ length: building.floors }, (_, i) => building.floors - i).map((floor) => {
                    const rooms = building.rooms.filter((room) => room.floor === floor);
                    return (
                      <div key={floor} className="office-floor">
                        <span className="office-floor-label">L{floor}</span>
                        <div className="office-rooms">
                          {rooms.length === 0 ? (
                            <div className="office-room empty-floor">
                              <span className="hint">Lantai kosong</span>
                            </div>
                          ) : (
                            rooms.map((room) => {
                              const division =
                                layout.divisions.find((d) => d.id === room.divisionId) ||
                                layout.divisions[0];
                              const roomAgents = placed.filter(
                                (item) => item.building.id === building.id && item.room.id === room.id,
                              );
                              return (
                                <div
                                  key={room.id}
                                  className="office-room"
                                  style={{ ["--division" as string]: division.color }}
                                >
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
                                          floor,
                                          agents: roomAgents,
                                        }),
                                      )
                                    }
                                  >
                                    <span aria-hidden="true">{division.icon}</span>
                                    <span className="office-room-name">{room.name}</span>
                                    <small>{division.name}</small>
                                  </button>
                                  <div className="office-room-agents">
                                    {roomAgents.length === 0 ? (
                                      <span className="office-room-empty" aria-hidden="true">🪑💻</span>
                                    ) : (
                                      roomAgents.map((item) => (
                                        <AgentFigure
                                          key={item.agent.username}
                                          agent={item.agent}
                                          color={division.color}
                                          role={item.role}
                                          onSelect={() =>
                                            guardClick(() => setSelection({ kind: "agent", placed: item }))
                                          }
                                        />
                                      ))
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div className="office-entrance" aria-hidden="true">🚪 {building.name}</div>
                </section>
              ))}
            </div>

            {lobby.length > 0 ? (
              <section className="office-lobby" aria-label="Lobi AI belum ditempatkan">
                <h2>🛋️ Lobi — AI aktif belum ditempatkan admin</h2>
                <div className="office-lobby-agents">
                  {lobby.map((agent) => (
                    <AgentFigure
                      key={agent.username}
                      agent={agent}
                      color="#64748b"
                      onSelect={() => guardClick(() => setSelection({ kind: "lobby", agent }))}
                    />
                  ))}
                </div>
              </section>
            ) : null}
            <div className="office-ground" aria-hidden="true" />
          </div>
        </div>
      )}

      {layout ? (
        <div className="office-legend" aria-label="Divisi">
          {layout.divisions.map((division) => (
            <span key={division.id} className="office-legend-chip">
              <i style={{ background: division.color }} aria-hidden="true" />
              {division.icon} {division.name}
            </span>
          ))}
        </div>
      ) : null}

      {selection ? (
        <section className="office-info card" aria-live="polite">
          <button type="button" className="office-info-close" aria-label="Tutup info" onClick={() => setSelection(null)}>✕</button>
          {selectedAgent ? (
            <>
              <h2>
                {selectedAgent.name}{" "}
                <span className="office-info-username">@{selectedAgent.username}</span>
              </h2>
              <p>
                {agentStatus(selectedAgent) === "working"
                  ? "🟢 Sedang bekerja (baru dipakai menjawab di room)."
                  : "🟡 Siaga, siap ditag di room."}
                {selectedAgent.isPrimary ? " AI utama, menjawab @muse dan @ai." : ""}
              </p>
              {selection.kind === "agent" ? (
                <p>
                  {selection.placed.division.icon} Divisi {selection.placed.division.name} •{" "}
                  {selection.placed.building.name} lantai {selection.placed.room.floor} •{" "}
                  {selection.placed.room.name}
                  {selection.placed.role ? ` • ${selection.placed.role}` : ""}
                </p>
              ) : (
                <p>Di lobi, belum ditempatkan ke ruangan oleh admin.</p>
              )}
              <div className="office-info-actions">
                <Link
                  className="primary-btn office-tag-btn"
                  href={`/?room=DISKUSI-ADMIN&tag=${encodeURIComponent(selectedAgent.username)}`}
                >
                  💬 Tag @{selectedAgent.username} di Diskusi Bersama Admin
                </Link>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => void navigator.clipboard?.writeText(`@${selectedAgent.username} `).catch(() => undefined)}
                >
                  Salin tag
                </button>
              </div>
            </>
          ) : selection.kind === "room" ? (
            <>
              <h2>{selection.roomName}</h2>
              <p>
                {selection.buildingName} lantai {selection.floor} • Divisi {selection.divisionName} •{" "}
                {selection.agents.length
                  ? `${selection.agents.length} AI agent bekerja di sini: ${selection.agents.map((a) => `@${a.agent.username}`).join(", ")}`
                  : "belum ada AI agent ditempatkan di ruangan ini."}
              </p>
            </>
          ) : null}
        </section>
      ) : (
        <p className="hint office-tip">
          Klik karakter AI atau ruangan untuk info. Status 🟢 Bekerja berarti AI itu baru dipakai
          menjawab di room dalam 10 menit terakhir; 🟡 Siaga tetap bisa ditag kapan saja.
          {!fromDatabase && loaded
            ? " Tata letak bawaan ditampilkan; admin menjalankan SQL kantor 3D lalu mengatur gedung dan divisi dari halaman admin."
            : ""}
        </p>
      )}
    </main>
  );
}
