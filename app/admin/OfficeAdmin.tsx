"use client";

// Editor Kantor 3D di /admin: admin mengatur judul, divisi, gedung,
// lantai, ruangan, dan penempatan tiap AI agent ke ruangan/divisi.
// Tersimpan ke Supabase cs_office lewat RPC sesi admin
// (cs_admin_office_save) dan tampil realtime di halaman /kantor.
// Pengguna biasa hanya melihat kantornya, tidak bisa mengubah apa pun.

import { useEffect, useState } from "react";
import type { AiAccount } from "@/lib/ai-config";
import { saveOfficeLayoutRemote } from "@/lib/admin-auth";
import {
  OFFICE_COLORS,
  fetchOfficeLayout,
  newOfficeId,
  normalizeOfficeLayout,
  type OfficeLayout,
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
          : "Gagal menyimpan kantor 3D. Jalankan supabase/update-2026-12-17-kantor3d.sql di SQL Editor lalu coba lagi.",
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
        tampil di lobi.
        {!fromDatabase
          ? " Tata letak bawaan sedang ditampilkan: jalankan supabase/update-2026-12-17-kantor3d.sql di SQL Editor agar pengaturan bisa disimpan."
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
            const placement = layout.placements.find(
              (p) => p.aiId === account.id || p.aiUsername === account.username,
            );
            const value = placement ? `${placement.buildingId}/${placement.roomId}` : "";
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
                        p.aiId === account.id || p.aiUsername === account.username
                          ? { ...p, role: event.target.value, aiId: account.id, aiUsername: account.username }
                          : p,
                      ),
                    })
                  }
                />
              </div>
            );
          })}
        </div>
      )}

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
