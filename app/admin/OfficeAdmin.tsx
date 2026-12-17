"use client";

// Editor Kantor 3D di /admin: admin mengatur judul, divisi, gedung,
// lantai, ruangan, dan penempatan tiap AI agent ke ruangan/divisi.
// Tersimpan ke Supabase cs_office lewat RPC sesi admin
// (cs_admin_office_save) dan tampil realtime di halaman /kantor.
// Pengguna biasa hanya melihat kantornya, tidak bisa mengubah apa pun.

import { useEffect, useState } from "react";
import type { AiAccount } from "@/lib/ai-config";
import { saveOfficeLayoutRemote } from "@/lib/admin-auth";
import { NPC_ROLES } from "@/app/components/office3d/model";
import {
  OFFICE_COLORS,
  OFFICE_TASK_STATUS_LABEL,
  fetchOfficeLayout,
  newOfficeId,
  normalizeOfficeLayout,
  type OfficeLayout,
  type OfficeTaskStatus,
} from "@/lib/office";

export default function OfficeAdmin({
  accounts,
  onStatus,
}: {
  accounts: AiAccount[];
  onStatus: (message: string) => void;
}) {
  const [layout, setLayout] = useState<OfficeLayout | null>(null);
  const [fromDatabase, setFromDatabase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  async function load() {
    const result = await fetchOfficeLayout();
    setLayout(result.layout);
    setFromDatabase(result.fromDatabase);
    setDirty(false);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function edit(next: OfficeLayout) {
    setLayout(next);
    setDirty(true);
  }

  async function handleSave() {
    if (!layout) return;
    setBusy(true);
    try {
      const normalized = normalizeOfficeLayout(layout);
      await saveOfficeLayoutRemote(normalized);
      setLayout(normalized);
      setFromDatabase(true);
      setDirty(false);
      onStatus("Kantor 3D tersimpan. Pengguna melihat perubahan di halaman /kantor secara realtime.");
    } catch (error) {
      onStatus(
        error instanceof Error
          ? error.message
          : "Gagal menyimpan kantor 3D. Jalankan supabase/update-2026-12-17-kantor-cs.sql di SQL Editor lalu coba lagi.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!layout) return <p className="hint">Memuat tata letak kantor 3D...</p>;

  const roomOptions = layout.buildings.flatMap((building) =>
    building.rooms.map((room) => ({
      value: `${building.id}/${room.id}`,
      label: `${building.name} L${room.floor} • ${room.name}`,
      buildingId: building.id,
      roomId: room.id,
    })),
  );

  return (
    <div className="office-admin">
      <p className="hint">
        Gedung, lantai, ruangan, divisi, dan penempatan AI agent diatur di sini, lalu tampil di{" "}
        <a href="/kantor" target="_blank" rel="noreferrer">halaman kantor 3D</a> untuk semua
        pengguna. AI yang nonaktif tidak tampil di kantor; AI aktif yang belum ditempatkan
        tampil di lobi. Satu AI bisa merangkap 2 divisi/ruangan sekaligus. Tugas AI dan
        aturan pengarahan kantor pelayanan, customer service chat room tanpa tag
        (AI lobi, sambutan, klarifikasi), serta peserta dan topik meeting bawaan juga
        diatur di sini; balon chat di atas kepala AI menunjukkan status dan kebutuhannya.
        Diskusi kantor memakai room chat KANTOR-AI yang dibuat otomatis.
        {!fromDatabase
          ? " Tata letak bawaan sedang ditampilkan: jalankan supabase/update-2026-12-17-kantor-cs.sql di SQL Editor agar pengaturan bisa disimpan."
          : ""}
      </p>

      <label className="office-admin-title">
        Judul kantor
        <input
          value={layout.title}
          maxLength={60}
          onChange={(event) => edit({ ...layout, title: event.target.value })}
        />
      </label>

      <h3>Divisi ({layout.divisions.length})</h3>
      <div className="office-admin-list">
        {layout.divisions.map((division) => (
          <div key={division.id} className="office-admin-row">
            <input
              aria-label="Ikon divisi"
              className="office-admin-icon"
              value={division.icon}
              maxLength={4}
              onChange={(event) =>
                edit({
                  ...layout,
                  divisions: layout.divisions.map((d) =>
                    d.id === division.id ? { ...d, icon: event.target.value } : d,
                  ),
                })
              }
            />
            <input
              aria-label="Nama divisi"
              value={division.name}
              maxLength={60}
              onChange={(event) =>
                edit({
                  ...layout,
                  divisions: layout.divisions.map((d) =>
                    d.id === division.id ? { ...d, name: event.target.value } : d,
                  ),
                })
              }
            />
            <input
              aria-label="Warna divisi"
              type="color"
              value={division.color}
              onChange={(event) =>
                edit({
                  ...layout,
                  divisions: layout.divisions.map((d) =>
                    d.id === division.id ? { ...d, color: event.target.value } : d,
                  ),
                })
              }
            />
            <button
              type="button"
              className="mini-btn danger-btn"
              disabled={layout.divisions.length <= 1}
              onClick={() => {
                const divisions = layout.divisions.filter((d) => d.id !== division.id);
                edit({
                  ...layout,
                  divisions,
                  buildings: layout.buildings.map((building) => ({
                    ...building,
                    rooms: building.rooms.map((room) =>
                      room.divisionId === division.id
                        ? { ...room, divisionId: divisions[0].id }
                        : room,
                    ),
                  })),
                });
              }}
            >
              Hapus
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="ghost-btn"
        onClick={() =>
          edit({
            ...layout,
            divisions: [
              ...layout.divisions,
              {
                id: newOfficeId("div"),
                name: `Divisi ${layout.divisions.length + 1}`,
                color: OFFICE_COLORS[layout.divisions.length % OFFICE_COLORS.length],
                icon: "🏢",
              },
            ],
          })
        }
      >
        + Tambah divisi
      </button>

      <h3>Gedung, lantai & ruangan ({layout.buildings.length} gedung)</h3>
      {layout.buildings.map((building) => (
        <div key={building.id} className="office-admin-building">
          <div className="office-admin-row">
            <input
              aria-label="Nama gedung"
              value={building.name}
              maxLength={60}
              onChange={(event) =>
                edit({
                  ...layout,
                  buildings: layout.buildings.map((b) =>
                    b.id === building.id ? { ...b, name: event.target.value } : b,
                  ),
                })
              }
            />
            <label className="office-admin-floors">
              Lantai
              <input
                type="number"
                min={1}
                max={8}
                value={building.floors}
                onChange={(event) => {
                  const floors = Math.min(8, Math.max(1, Number(event.target.value) || 1));
                  edit({
                    ...layout,
                    buildings: layout.buildings.map((b) =>
                      b.id === building.id
                        ? {
                            ...b,
                            floors,
                            rooms: b.rooms.map((room) => ({
                              ...room,
                              floor: Math.min(room.floor, floors),
                            })),
                          }
                        : b,
                    ),
                  });
                }}
              />
            </label>
            <button
              type="button"
              className="mini-btn danger-btn"
              disabled={layout.buildings.length <= 1}
              onClick={() =>
                edit({
                  ...layout,
                  buildings: layout.buildings.filter((b) => b.id !== building.id),
                  placements: layout.placements.filter((p) => p.buildingId !== building.id),
                })
              }
            >
              Hapus gedung
            </button>
          </div>

          <div className="office-admin-list">
            {building.rooms.map((room) => (
              <div key={room.id} className="office-admin-row">
                <input
                  aria-label="Nama ruangan"
                  value={room.name}
                  maxLength={60}
                  onChange={(event) =>
                    edit({
                      ...layout,
                      buildings: layout.buildings.map((b) =>
                        b.id === building.id
                          ? {
                              ...b,
                              rooms: b.rooms.map((r) =>
                                r.id === room.id ? { ...r, name: event.target.value } : r,
                              ),
                            }
                          : b,
                      ),
                    })
                  }
                />
                <select
                  aria-label="Lantai ruangan"
                  value={room.floor}
                  onChange={(event) =>
                    edit({
                      ...layout,
                      buildings: layout.buildings.map((b) =>
                        b.id === building.id
                          ? {
                              ...b,
                              rooms: b.rooms.map((r) =>
                                r.id === room.id
                                  ? { ...r, floor: Number(event.target.value) }
                                  : r,
                              ),
                            }
                          : b,
                      ),
                    })
                  }
                >
                  {Array.from({ length: building.floors }, (_, i) => i + 1).map((floor) => (
                    <option key={floor} value={floor}>Lantai {floor}</option>
                  ))}
                </select>
                <select
                  aria-label="Divisi ruangan"
                  value={room.divisionId}
                  onChange={(event) =>
                    edit({
                      ...layout,
                      buildings: layout.buildings.map((b) =>
                        b.id === building.id
                          ? {
                              ...b,
                              rooms: b.rooms.map((r) =>
                                r.id === room.id
                                  ? { ...r, divisionId: event.target.value }
                                  : r,
                              ),
                            }
                          : b,
                      ),
                    })
                  }
                >
                  {layout.divisions.map((division) => (
                    <option key={division.id} value={division.id}>
                      {division.icon} {division.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="mini-btn danger-btn"
                  onClick={() =>
                    edit({
                      ...layout,
                      buildings: layout.buildings.map((b) =>
                        b.id === building.id
                          ? { ...b, rooms: b.rooms.filter((r) => r.id !== room.id) }
                          : b,
                      ),
                      placements: layout.placements.filter(
                        (p) => !(p.buildingId === building.id && p.roomId === room.id),
                      ),
                    })
                  }
                >
                  Hapus
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="ghost-btn"
            onClick={() =>
              edit({
                ...layout,
                buildings: layout.buildings.map((b) =>
                  b.id === building.id
                    ? {
                        ...b,
                        rooms: [
                          ...b.rooms,
                          {
                            id: newOfficeId("ruang"),
                            name: `Ruangan ${b.rooms.length + 1}`,
                            divisionId: layout.divisions[0].id,
                            floor: 1,
                          },
                        ],
                      }
                    : b,
                ),
              })
            }
          >
            + Tambah ruangan di {building.name}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="ghost-btn"
        onClick={() =>
          edit({
            ...layout,
            buildings: [
              ...layout.buildings,
              {
                id: newOfficeId("gedung"),
                name: `Gedung ${String.fromCharCode(65 + layout.buildings.length)}`,
                floors: 2,
                rooms: [
                  {
                    id: newOfficeId("ruang"),
                    name: "Ruangan 1",
                    divisionId: layout.divisions[0].id,
                    floor: 1,
                  },
                ],
              },
            ],
          })
        }
      >
        + Tambah gedung
      </button>

      <h3>Penempatan AI agent</h3>
      {accounts.length === 0 ? (
        <p className="hint">Belum ada akun AI. Tambahkan di bagian Akun AI di bawah.</p>
      ) : (
        <div className="office-admin-list">
          {accounts.map((account) => {
            const mine = layout.placements.filter(
              (p) => p.aiId === account.id || p.aiUsername === account.username,
            );
            const placement = mine[0];
            const value = placement ? `${placement.buildingId}/${placement.roomId}` : "";
            const second = mine[1];
            const secondValue = second ? `${second.buildingId}/${second.roomId}` : "";
            return (
              <div key={account.id} className="office-admin-row">
                <span className="office-admin-agent">
                  <strong>{account.name}</strong>
                  <small>
                    @{account.username} • {account.isActive ? "aktif" : "nonaktif, tidak tampil"}
                  </small>
                </span>
                <select
                  aria-label={`Ruangan untuk ${account.name}`}
                  value={value}
                  onChange={(event) => {
                    const option = roomOptions.find((item) => item.value === event.target.value);
                    const rest = layout.placements.filter(
                      (p) => p.aiId !== account.id && p.aiUsername !== account.username,
                    );
                    edit({
                      ...layout,
                      placements: option
                        ? [
                            ...rest,
                            {
                              aiId: account.id,
                              aiUsername: account.username,
                              buildingId: option.buildingId,
                              roomId: option.roomId,
                              role: placement?.role || "",
                            },
                            ...(second && secondValue !== option.value ? [second] : []),
                          ]
                        : rest,
                    });
                  }}
                >
                  <option value="">Lobi (belum ditempatkan)</option>
                  {roomOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <input
                  aria-label={`Jabatan ${account.name}`}
                  placeholder="Jabatan, mis. Kepala divisi"
                  maxLength={40}
                  value={placement?.role || ""}
                  disabled={!placement}
                  onChange={(event) =>
                    edit({
                      ...layout,
                      placements: layout.placements.map((p) =>
                        (p.aiId === account.id || p.aiUsername === account.username) &&
                        `${p.buildingId}/${p.roomId}` === value
                          ? { ...p, role: event.target.value, aiId: account.id, aiUsername: account.username }
                          : p,
                      ),
                    })
                  }
                />
                <select
                  aria-label={`Ruangan kedua (merangkap) untuk ${account.name}`}
                  value={secondValue}
                  disabled={!placement}
                  onChange={(event) => {
                    const option = roomOptions.find((item) => item.value === event.target.value);
                    const mine = layout.placements.filter(
                      (p) => p.aiId === account.id || p.aiUsername === account.username,
                    );
                    const rest = layout.placements.filter(
                      (p) => p.aiId !== account.id && p.aiUsername !== account.username,
                    );
                    const first = mine.find((p) => `${p.buildingId}/${p.roomId}` === value) || mine[0];
                    edit({
                      ...layout,
                      placements: [
                        ...rest,
                        ...(first ? [first] : []),
                        ...(option && option.value !== value
                          ? [{
                              aiId: account.id,
                              aiUsername: account.username,
                              buildingId: option.buildingId,
                              roomId: option.roomId,
                              role: "Merangkap",
                            }]
                          : []),
                      ],
                    });
                  }}
                >
                  <option value="">Tidak merangkap</option>
                  {roomOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      Merangkap: {option.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      )}

      <h3>Kendali NPC kantor (AI asli vs simulasi)</h3>
      <p className="hint">
        Tidak semua NPC harus dikendalikan AI asli. Pilih NPC peran mana yang dikendalikan
        AI agent asli dan agent mana yang mengendalikannya; NPC itu memakai nama, username,
        peran, divisi, tugas, dan status agent aslinya, bisa ditag dan diinstruksikan.
        Peran lain tetap NPC simulasi dengan rutinitas otomatis dan ditandai simulasi.
        Bawaan (Otomatis): AI utama menjadi CEO, AI aktif lain mengikuti divisinya,
        sisanya simulasi. Agent nonaktif tidak tampil di kantor.
      </p>
      <div className="office-admin-list">
        {NPC_ROLES.map((roleDef) => {
          const entry = layout.npcControl.find((item) => item.role === roleDef.role);
          const value = !entry ? "__auto" : entry.aiUsername || "__sim";
          const controller = accounts.find((account) => account.username === entry?.aiUsername);
          return (
            <div key={roleDef.role} className="office-admin-row">
              <span className="office-admin-agent">
                <strong>{roleDef.role}</strong>
                <small>
                  {value === "__sim"
                    ? "NPC simulasi (rutinitas otomatis)"
                    : controller
                      ? `Dikendalikan ${controller.name} @${controller.username}${controller.isActive ? "" : " (nonaktif, NPC jadi simulasi)"}`
                      : "Otomatis mengikuti AI aktif"}
                </small>
              </span>
              <select
                aria-label={`Pengendali NPC ${roleDef.role}`}
                value={value}
                onChange={(event) => {
                  const next = event.target.value;
                  const rest = layout.npcControl.filter((item) => item.role !== roleDef.role);
                  edit({
                    ...layout,
                    npcControl: next === "__auto"
                      ? rest
                      : [
                          // Satu AI mengendalikan satu NPC: lepas dari peran lain.
                          ...rest.filter((item) => !next || item.aiUsername !== next),
                          { role: roleDef.role, aiUsername: next === "__sim" ? "" : next },
                        ],
                  });
                }}
              >
                <option value="__auto">Otomatis (bawaan)</option>
                <option value="__sim">Simulasi saja</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.username}>
                    AI: {account.name} @{account.username}{account.isActive ? "" : " (nonaktif)"}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>

      <h3>Tugas AI agent (balon chat di atas kepala)</h3>
      <p className="hint">
        Judul, deskripsi, status, dan kebutuhan tiap tugas tampil di balon chat AI itu di
        halaman kantor dan bergilir mengikuti statusnya. Tekan Selesai untuk menandai tugas
        beres; jangan lupa Simpan kantor 3D ke Supabase agar tampil realtime.
      </p>
      {accounts.length === 0 ? (
        <p className="hint">Belum ada akun AI. Tambahkan di bagian Akun AI di bawah.</p>
      ) : (
        accounts.map((account) => {
          const tasks = layout.tasks.filter(
            (task) => task.aiId === account.id || task.aiUsername === account.username,
          );
          const updateTask = (taskId: string, patch: Partial<(typeof tasks)[number]>) =>
            edit({
              ...layout,
              tasks: layout.tasks.map((task) =>
                task.id === taskId
                  ? { ...task, ...patch, aiId: account.id, aiUsername: account.username }
                  : task,
              ),
            });
          return (
            <div key={account.id} className="office-admin-tasks">
              <h4>
                {account.name} <small>@{account.username} • {tasks.length} tugas</small>
              </h4>
              {tasks.map((task) => (
                <div key={task.id} className="office-admin-task">
                  <div className="office-admin-row">
                    <input
                      aria-label="Judul tugas"
                      placeholder="Judul tugas, mis. Menjawab pertanyaan pengguna"
                      maxLength={80}
                      value={task.title}
                      onChange={(event) => updateTask(task.id, { title: event.target.value })}
                    />
                    <select
                      aria-label="Status tugas"
                      value={task.status}
                      onChange={(event) => {
                        const status = event.target.value as OfficeTaskStatus;
                        updateTask(task.id, {
                          status,
                          completedAt: status === "done"
                            ? task.completedAt || new Date().toISOString()
                            : null,
                        });
                      }}
                    >
                      {(Object.keys(OFFICE_TASK_STATUS_LABEL) as OfficeTaskStatus[]).map((status) => (
                        <option key={status} value={status}>
                          {OFFICE_TASK_STATUS_LABEL[status]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    aria-label="Deskripsi tugas"
                    placeholder="Deskripsi tugas (boleh kosong)"
                    maxLength={240}
                    value={task.description}
                    onChange={(event) => updateTask(task.id, { description: event.target.value })}
                  />
                  <div className="office-admin-row">
                    <input
                      aria-label="Kebutuhan AI"
                      placeholder="Kebutuhan/permintaan AI, mis. Butuh API key baru"
                      maxLength={120}
                      value={task.need}
                      onChange={(event) => updateTask(task.id, { need: event.target.value })}
                    />
                    {task.status !== "done" ? (
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => updateTask(task.id, {
                          status: "done", need: "", completedAt: new Date().toISOString(),
                        })}
                      >
                        ✅ Selesaikan
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="mini-btn danger-btn"
                      onClick={() =>
                        edit({ ...layout, tasks: layout.tasks.filter((item) => item.id !== task.id) })
                      }
                    >
                      Hapus tugas
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="ghost-btn"
                onClick={() =>
                  edit({
                    ...layout,
                    tasks: [
                      ...layout.tasks,
                      {
                        id: newOfficeId("tugas"),
                        aiId: account.id,
                        aiUsername: account.username,
                        title: "Tugas baru",
                        description: "",
                        status: "doing",
                        need: "",
                        completedAt: null,
                      },
                    ],
                  })
                }
              >
                + Tambah tugas untuk {account.name}
              </button>
            </div>
          );
        })
      )}

      <h3>Meeting ruang rapat (peserta & topik bawaan)</h3>
      <p className="hint">
        Peserta dan topik ini terisi otomatis di panel meeting halaman kantor; pengguna
        tetap bisa mengubahnya sebelum memulai. Saat meeting berjalan, peserta berkumpul
        di ruangan bernama mengandung "rapat"/"meeting", menanggapi topik bergiliran,
        diskusinya di room Diskusi Kantor AI (KANTOR-AI), dan kesimpulannya bisa disimpan
        sebagai catatan meeting.
      </p>
      <label className="office-admin-title">
        Topik meeting bawaan
        <input
          value={layout.meeting.topic}
          maxLength={160}
          placeholder="Mis. Rencana fitur dan prioritas minggu ini"
          onChange={(event) =>
            edit({ ...layout, meeting: { ...layout.meeting, topic: event.target.value } })
          }
        />
      </label>
      {accounts.length === 0 ? (
        <p className="hint">Belum ada akun AI. Tambahkan di bagian Akun AI di bawah.</p>
      ) : (
        <div className="office-admin-list">
          {accounts.map((account) => {
            const checked = layout.meeting.participantUsernames.includes(account.username);
            return (
              <label key={account.id} className="office-admin-row">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    edit({
                      ...layout,
                      meeting: {
                        ...layout.meeting,
                        participantUsernames: checked
                          ? layout.meeting.participantUsernames.filter(
                              (name) => name !== account.username,
                            )
                          : [...layout.meeting.participantUsernames, account.username],
                      },
                    })
                  }
                />
                <span className="office-admin-agent">
                  <strong>{account.name}</strong>
                  <small>
                    @{account.username} • {account.isActive ? "peserta bawaan meeting" : "nonaktif, tidak tampil di kantor"}
                  </small>
                </span>
              </label>
            );
          })}
          <p className="hint">
            Tidak ada yang dipilih = semua AI aktif jadi peserta bawaan.
          </p>
        </div>
      )}


      <h3>Customer service chat room (tanpa tag)</h3>
      <p className="hint">
        Menu "Layanan Pelanggan AI" di chat room langsung terhubung ke AI lobi/AI pertama:
        AI lobi menyambut dan bertanya kebutuhan pelanggan, lalu pertanyaan diteruskan ke
        AI agent divisi terkait menurut aturan pengarahan di bawah. Pelanggan tidak perlu
        men-tag @muse/@ai. Pertanyaan yang berubah divisi di tengah percakapan diteruskan
        lagi; yang belum jelas ditanya klarifikasi oleh AI lobi.
      </p>
      <label className="office-admin-row">
        <input
          type="checkbox"
          checked={layout.serviceDesk.enabled}
          onChange={(event) =>
            edit({
              ...layout,
              serviceDesk: { ...layout.serviceDesk, enabled: event.target.checked },
            })
          }
        />
        <span className="office-admin-agent">
          <strong>Layanan pelanggan AI dibuka</strong>
          <small>Matikan untuk menutup menu layanan di chat room.</small>
        </span>
      </label>
      <label className="office-admin-title">
        AI lobi / AI pertama
        <select
          value={layout.serviceDesk.lobbyUsername}
          onChange={(event) =>
            edit({
              ...layout,
              serviceDesk: { ...layout.serviceDesk, lobbyUsername: event.target.value },
            })
          }
        >
          <option value="">AI utama (bawaan)</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.username}>
              {account.name} @{account.username}{account.isActive ? "" : " (nonaktif)"}
            </option>
          ))}
        </select>
      </label>
      <label className="office-admin-title">
        Sambutan awal AI lobi
        <textarea
          value={layout.serviceDesk.greeting}
          maxLength={600}
          rows={3}
          onChange={(event) =>
            edit({
              ...layout,
              serviceDesk: { ...layout.serviceDesk, greeting: event.target.value },
            })
          }
        />
        <span className="hint">{"{nama}"} diganti nama AI lobi, {"{divisi}"} diganti daftar divisi.</span>
      </label>
      <label className="office-admin-title">
        Panduan pertanyaan klarifikasi
        <textarea
          value={layout.serviceDesk.clarify}
          maxLength={400}
          rows={2}
          onChange={(event) =>
            edit({
              ...layout,
              serviceDesk: { ...layout.serviceDesk, clarify: event.target.value },
            })
          }
        />
      </label>

      <h3>Aturan pengarahan kantor pelayanan</h3>
      <p className="hint">
        Permintaan pengguna masuk ke lobi, lalu dicocokkan dengan kata kunci di bawah
        (pisahkan dengan koma) dan diteruskan ke divisi terkait. AI yang bertugas di divisi
        itu, termasuk yang merangkap, yang menangani. Tanpa kata kunci yang cocok,
        permintaan diarahkan ke divisi pertama yang punya AI bertugas.
      </p>
      <div className="office-admin-list">
        {layout.serviceRules.map((rule) => (
          <div key={rule.id} className="office-admin-task">
            <div className="office-admin-row">
              <input
                aria-label="Nama layanan"
                placeholder="Nama layanan, mis. Bantuan akun"
                maxLength={60}
                value={rule.label}
                onChange={(event) =>
                  edit({
                    ...layout,
                    serviceRules: layout.serviceRules.map((item) =>
                      item.id === rule.id ? { ...item, label: event.target.value } : item,
                    ),
                  })
                }
              />
              <select
                aria-label="Divisi tujuan"
                value={rule.divisionId}
                onChange={(event) =>
                  edit({
                    ...layout,
                    serviceRules: layout.serviceRules.map((item) =>
                      item.id === rule.id ? { ...item, divisionId: event.target.value } : item,
                    ),
                  })
                }
              >
                {layout.divisions.map((division) => (
                  <option key={division.id} value={division.id}>
                    {division.icon} {division.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="mini-btn danger-btn"
                onClick={() =>
                  edit({
                    ...layout,
                    serviceRules: layout.serviceRules.filter((item) => item.id !== rule.id),
                  })
                }
              >
                Hapus aturan
              </button>
            </div>
            <input
              aria-label="Kata kunci layanan"
              placeholder="Kata kunci, pisahkan koma: error, bug, tidak bisa"
              key={rule.id + rule.keywords.join(",")}
              defaultValue={rule.keywords.join(", ")}
              onBlur={(event) =>
                edit({
                  ...layout,
                  serviceRules: layout.serviceRules.map((item) =>
                    item.id === rule.id
                      ? {
                          ...item,
                          keywords: event.target.value
                            .split(",")
                            .map((word) => word.toLowerCase().trim())
                            .filter(Boolean),
                        }
                      : item,
                  ),
                })
              }
            />
          </div>
        ))}
      </div>
      <button
        type="button"
        className="ghost-btn"
        onClick={() =>
          edit({
            ...layout,
            serviceRules: [
              ...layout.serviceRules,
              {
                id: newOfficeId("layanan"),
                divisionId: layout.divisions[0].id,
                label: `Layanan ${layout.serviceRules.length + 1}`,
                keywords: [],
              },
            ],
          })
        }
      >
        + Tambah aturan pengarahan
      </button>

      <div className="admin-actions">
        <button type="button" className="primary-btn" disabled={busy || !dirty} onClick={() => void handleSave()}>
          {busy ? "Menyimpan..." : dirty ? "Simpan kantor 3D ke Supabase" : "Kantor 3D tersimpan"}
        </button>
        <button type="button" className="ghost-btn" disabled={busy} onClick={() => void load()}>
          Muat ulang dari database
        </button>
        <a className="ghost-btn admin-room-link" href="/kantor" target="_blank" rel="noreferrer">
          Lihat kantor 3D ↗
        </a>
      </div>
    </div>
  );
}
