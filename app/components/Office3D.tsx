"use client";

// Kantor AI 3D (rute /kantor, hanya dimuat saat dibuka).
// Tampilan lantai kantor isometrik orisinal memakai CSS/SVG ringan:
// ruangan bersekat dinding rendah + sekat kaca per divisi, karpet
// berwarna, meja kerja dengan komputer, kursi, sofa, tanaman, pohon
// di luar gedung. AI agent duduk bekerja dengan animasi mengetik;
// label nama dan balon chat status/kebutuhan tampil di atas kepalanya,
// balon bergilir mengikuti tugas yang diatur admin dan pemakaian AI
// di room. Tanpa Three.js/WebGL agar ringan dan andal di HP; seret
// untuk memutar, tombol untuk zoom. Klik karakter atau ruangan untuk
// info lengkap, daftar tugas, dan jalan men-tag AI itu di room.
// Gedung, divisi, ruangan, penempatan, dan tugas AI diatur admin dari
// /admin, tersimpan di Supabase cs_office, berubah realtime di sini.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  OFFICE_TASK_STATUS_LABEL,
  agentBubbleLines,
  agentDivisions,
  routeServiceRequest,
  agentStatus,
  fetchOfficeAgents,
  fetchOfficeLayout,
  placeAgents,
  subscribeOfficeLayout,
  tasksForAgent,
  type OfficeAiAgent,
  type OfficeLayout,
  type OfficeTask,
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
  onSelect,
}: {
  agent: OfficeAiAgent;
  color: string;
  role?: string;
  bubble: string;
  divisionsCount?: number;
  onSelect: () => void;
}) {
  const status = agentStatus(agent);
  return (
    <button
      type="button"
      className={`office-agent ${status}`}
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
        <Desk />
      </span>
      <span className="office-agent-plate">
        <small>@{agent.username}{agent.isPrimary ? " • utama" : ""}</small>
        {divisionsCount > 1 ? (
          <small className="office-merangkap">🔀 merangkap {divisionsCount} divisi</small>
        ) : null}
        <small className={`office-agent-status ${status}`}>
          {status === "working" ? "🟢 Bekerja" : "🟡 Siaga"}
        </small>
      </span>
    </button>
  );
}

/** Perabot ruangan: sofa, tanaman, karpet ditata lewat CSS. */
function RoomFurniture() {
  return (
    <>
      <span className="office-carpet" aria-hidden="true" />
      <span className="office-sofa" aria-hidden="true"><i /><i /></span>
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
  const [rotateY, setRotateY] = useState(-12);
  const [tilt, setTilt] = useState(8);
  const [zoom, setZoom] = useState(1);
  const [bubbleTick, setBubbleTick] = useState(0);
  // Simulasi kantor pelayanan: permintaan masuk lobi, diklasifikasi,
  // diteruskan ke divisi terkait, ditangani AI agent divisi itu.
  const [serviceText, setServiceText] = useState("");
  const [serviceBusy, setServiceBusy] = useState(false);
  const [serviceStages, setServiceStages] = useState<string[]>([]);
  const [serviceAnswer, setServiceAnswer] = useState<string | null>(null);
  const [bubbleOverride, setBubbleOverride] = useState<Record<string, string>>({});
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
    // Balon chat bergilir tiap 4 detik mengikuti status tugas.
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

  const { placed, lobby } = useMemo(
    () => (layout ? placeAgents(layout, agents) : { placed: [], lobby: [] }),
    [layout, agents],
  );
  const workingCount = agents.filter((agent) => agentStatus(agent) === "working").length;
  const activeTaskCount = layout
    ? layout.tasks.filter((task) => task.status === "doing" || task.status === "waiting").length
    : 0;

  function bubbleFor(agent: OfficeAiAgent, index: number): string {
    const override = bubbleOverride[agent.username];
    if (override) return override;
    if (!layout) return "🟡 Siaga, siap ditag 👋";
    const lines = agentBubbleLines(layout, agent);
    return lines[(bubbleTick + index) % lines.length];
  }

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
      // Tahap 1: lobi menerima dan menyambut.
      if (lobbyOfficer) {
        setBubbleOverride({ [lobbyOfficer.username]: "📥 Permintaan diterima, sebentar ya…" });
      }
      pushStage(
        `📥 Lobi menerima permintaan${lobbyOfficer ? ` (disambut ${lobbyOfficer.name} @${lobbyOfficer.username})` : ""}.`,
      );
      await wait(1100);
      // Tahap 2: klasifikasi dan penerusan ke divisi terkait.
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
      // Tahap 3: AI divisi menangani lewat jalur AI yang sudah ada.
      setBubbleOverride({
        [handler.username]: `🔨 ${route.division.name} menangani permintaanmu…`,
      });
      pushStage(
        route.agent
          ? `🔨 Ditangani ${handler.name} @${handler.username} dari divisi ${route.division.name}.`
          : `🔨 Divisi ${route.division.name} belum punya AI bertugas, ditangani petugas lobi ${handler.name} @${handler.username}.`,
      );
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
      const response = await fetch(`${basePath}/api/ai`, {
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
      // Tahap 4: selesai.
      setBubbleOverride({ [handler.username]: "✅ Selesai! Silakan cek jawabannya" });
      pushStage(`✅ Selesai ditangani divisi ${route.division.name}.`);
      setServiceAnswer(data.reply);
      setServiceText("");
      // Segarkan status bekerja AI yang baru menangani.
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
  const selectedTasks = layout && selectedAgent ? tasksForAgent(layout, selectedAgent) : [];

  return (
    <main className="office-page">
      <header className="office-head">
        <div>
          <h1>🏢 {layout?.title || "Kantor AI"}</h1>
          <p>
            {loaded
              ? agents.length
                ? `${agents.length} AI agent aktif • ${workingCount} sedang bekerja • ${activeTaskCount} tugas berjalan • seret untuk memutar kantor`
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
          onClick={() => { setRotateY(-12); setTilt(8); setZoom(1); }}
        >
          Reset sudut
        </button>
      </div>

      <section className="office-service card" aria-label="Kantor pelayanan">
        <h2>🛎️ Kantor Pelayanan</h2>
        <p>
          Tulis permintaanmu: masuk ke <strong>lobi</strong> dulu, diklasifikasi, lalu
          diteruskan ke <strong>divisi terkait</strong> dan ditangani AI agent divisi itu.
          Perhatikan balon chat di atas kepala mereka.
        </p>
        <div className="office-service-form">
          <input
            value={serviceText}
            maxLength={500}
            placeholder="Mis. tolong buatkan poster acara, atau aplikasi error tidak bisa login"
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
      </section>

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
            <div className="office-buildings">
              {layout.buildings.map((building) => (
                <section key={building.id} className="office-building" aria-label={building.name}>
                  <span className="office-tree left" aria-hidden="true"><i /><i /><i /></span>
                  <span className="office-tree right" aria-hidden="true"><i /><i /><i /></span>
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
                                  <RoomFurniture />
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
                                      <span className="office-empty-desk" aria-hidden="true">
                                        <Desk empty />
                                        <small>Meja kosong</small>
                                      </span>
                                    ) : (
                                      roomAgents.map((item, index) => (
                                        <AgentFigure
                                          key={item.agent.username}
                                          agent={item.agent}
                                          color={division.color}
                                          role={item.role}
                                          bubble={bubbleFor(item.agent, index)}
                                          divisionsCount={agentDivisions(layout, placed, item.agent).length}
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
                  {lobby.map((agent, index) => (
                    <AgentFigure
                      key={agent.username}
                      agent={agent}
                      color="#64748b"
                      bubble={bubbleFor(agent, index + 1)}
                      divisionsCount={agentDivisions(layout, placed, agent).length}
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
                  {layout && agentDivisions(layout, placed, selection.placed.agent).length > 1
                    ? ` • 🔀 Merangkap di divisi: ${agentDivisions(layout, placed, selection.placed.agent).map((d) => d.name).join(" + ")}`
                    : ""}
                </p>
              ) : (
                <p>Di lobi, belum ditempatkan ke ruangan oleh admin.</p>
              )}
              <h3 className="office-info-tasks-title">Tugas dari admin</h3>
              <TaskList tasks={selectedTasks} />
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
        <p className="hint office-tip">
          Klik karakter AI atau ruangan untuk info dan daftar tugasnya. Balon chat di atas kepala
          AI menunjukkan tugas dan kebutuhannya, diatur admin. Status 🟢 Bekerja berarti AI itu
          baru dipakai menjawab di room dalam 10 menit terakhir; 🟡 Siaga tetap bisa ditag.
          {!fromDatabase && loaded
            ? " Tata letak bawaan ditampilkan; admin menjalankan SQL kantor 3D lalu mengatur gedung, divisi, dan tugas dari halaman admin."
            : ""}
        </p>
      )}
    </main>
  );
}
