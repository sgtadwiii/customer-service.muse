"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

type RoomMessage = {
  id: string;
  room_code: string;
  sender_name: string;
  body: string;
  created_at: string;
};

type DemoAccount = {
  id: "akun-1" | "akun-2";
  name: string;
  color: string;
};

const DEMO_ACCOUNTS: DemoAccount[] = [
  { id: "akun-1", name: "Akun 1", color: "#2563eb" },
  { id: "akun-2", name: "Akun 2", color: "#db2777" },
];

const COLORS = ["#2563eb", "#db2777", "#059669", "#d97706", "#7c3aed", "#0891b2"];

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function cleanRoomCode(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);
}

function colorFor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "?";
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function demoStorageKey(roomCode: string) {
  return `cs-muse-room-demo-${roomCode}`;
}

function loadDemoMessages(roomCode: string): RoomMessage[] {
  try {
    const raw = localStorage.getItem(demoStorageKey(roomCode));
    return raw ? (JSON.parse(raw) as RoomMessage[]) : [];
  } catch {
    return [];
  }
}

export default function RoomChatPage() {
  const supabaseReady = isSupabaseConfigured();
  const [accountName, setAccountName] = useState("Akun 1");
  const [roomCode, setRoomCode] = useState("MUSE01");
  const [joinedRoom, setJoinedRoom] = useState("");
  const [joinedName, setJoinedName] = useState("");
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [demoDrafts, setDemoDrafts] = useState<Record<string, string>>({ "akun-1": "", "akun-2": "" });
  const [demoNames, setDemoNames] = useState<Record<string, string>>({ "akun-1": "Akun 1", "akun-2": "Akun 2" });
  const [onlineNames, setOnlineNames] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const roomLink = useMemo(() => {
    if (!joinedRoom || typeof window === "undefined") return "";
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(joinedRoom)}`;
  }, [joinedRoom]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = cleanRoomCode(params.get("room") || "");
    if (fromUrl) setRoomCode(fromUrl);
    const savedName = localStorage.getItem("cs-muse-room-name");
    if (savedName) setAccountName(savedName);
  }, []);

  useEffect(() => {
    for (const el of Object.values(scrollRefs.current)) {
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, joinedRoom]);

  const appendMessage = useCallback((message: RoomMessage) => {
    setMessages((prev) => {
      if (prev.some((item) => item.id === message.id)) return prev;
      return [...prev, message].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  // Mode demo: sinkron antar-tab di browser yang sama.
  useEffect(() => {
    if (supabaseReady || !joinedRoom) return;
    setMessages(loadDemoMessages(joinedRoom));
    const onStorage = (event: StorageEvent) => {
      if (event.key === demoStorageKey(joinedRoom)) setMessages(loadDemoMessages(joinedRoom));
    };
    window.addEventListener("storage", onStorage);
    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(`cs-muse-room-${joinedRoom}`);
      channel.onmessage = () => setMessages(loadDemoMessages(joinedRoom));
    }
    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, [joinedRoom, supabaseReady]);

  // Mode Supabase: ambil riwayat + subscribe Realtime + presence online.
  useEffect(() => {
    if (!supabaseReady || !joinedRoom || !joinedName) return;
    const supabase = getSupabase();
    if (!supabase) return;
    let cancelled = false;

    async function loadHistory() {
      const { data, error } = await supabase!
        .from("cs_room_messages")
        .select("id, room_code, sender_name, body, created_at")
        .eq("room_code", joinedRoom)
        .order("created_at", { ascending: true })
        .limit(200);
      if (cancelled) return;
      if (error) {
        setStatus(
          `Gagal memuat pesan: ${error.message}. Pastikan SQL room chat di supabase/schema.sql sudah dijalankan di Supabase SQL Editor.`,
        );
        return;
      }
      setMessages((data || []) as RoomMessage[]);
    }

    loadHistory();

    const channel = supabase
      .channel(`room-${joinedRoom}`, { config: { presence: { key: joinedName } } })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "cs_room_messages",
          filter: `room_code=eq.${joinedRoom}`,
        },
        (payload) => appendMessage(payload.new as RoomMessage),
      )
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<{ name: string }>();
        const names = Object.values(state).flatMap((entries) => entries.map((entry) => entry.name));
        setOnlineNames(Array.from(new Set(names)));
      })
      .subscribe(async (state) => {
        if (state === "SUBSCRIBED") {
          await channel.track({ name: joinedName, online_at: new Date().toISOString() });
          setStatus("Terhubung real-time lewat Supabase. Bagikan kode room ke akun lain.");
        }
      });

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [appendMessage, joinedName, joinedRoom, supabaseReady]);

  async function joinRoom(event: FormEvent) {
    event.preventDefault();
    const name = accountName.trim() || "Akun 1";
    const code = cleanRoomCode(roomCode) || makeRoomCode();
    setBusy(true);
    setStatus("");
    try {
      if (supabaseReady) {
        const supabase = getSupabase();
        if (!supabase) throw new Error("Supabase belum terkonfigurasi.");
        const { error } = await supabase
          .from("cs_rooms")
          .upsert({ code, name: `Room ${code}` }, { onConflict: "code" });
        if (error) {
          throw new Error(
            `${error.message}. Pastikan SQL room chat di supabase/schema.sql sudah dijalankan di Supabase SQL Editor.`,
          );
        }
      }
      localStorage.setItem("cs-muse-room-name", name);
      setAccountName(name);
      setRoomCode(code);
      setJoinedName(name);
      setJoinedRoom(code);
      setMessages(supabaseReady ? [] : loadDemoMessages(code));
      window.history.replaceState(null, "", `?room=${encodeURIComponent(code)}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal masuk room.");
    } finally {
      setBusy(false);
    }
  }

  function leaveRoom() {
    setJoinedRoom("");
    setJoinedName("");
    setMessages([]);
    setOnlineNames([]);
    setStatus("");
    window.history.replaceState(null, "", window.location.pathname);
  }

  async function sendSupabaseMessage(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !joinedRoom) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setDraft("");
    const { data, error } = await supabase
      .from("cs_room_messages")
      .insert({ room_code: joinedRoom, sender_name: joinedName, body })
      .select("id, room_code, sender_name, body, created_at")
      .single();
    if (error) {
      setDraft(body);
      setStatus(`Gagal mengirim pesan: ${error.message}`);
      return;
    }
    appendMessage(data as RoomMessage);
  }

  function sendDemoMessage(account: DemoAccount) {
    const body = (demoDrafts[account.id] || "").trim();
    if (!body || !joinedRoom) return;
    const message: RoomMessage = {
      id: crypto.randomUUID(),
      room_code: joinedRoom,
      sender_name: demoNames[account.id]?.trim() || account.name,
      body,
      created_at: new Date().toISOString(),
    };
    const next = [...loadDemoMessages(joinedRoom), message];
    localStorage.setItem(demoStorageKey(joinedRoom), JSON.stringify(next));
    setMessages(next);
    setDemoDrafts((prev) => ({ ...prev, [account.id]: "" }));
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(`cs-muse-room-${joinedRoom}`);
      channel.postMessage(message);
      channel.close();
    }
  }

  function clearDemoRoom() {
    if (!joinedRoom) return;
    localStorage.removeItem(demoStorageKey(joinedRoom));
    setMessages([]);
  }

  async function copyRoomLink() {
    if (!roomLink) return;
    try {
      await navigator.clipboard.writeText(roomLink);
      setStatus("Link room disalin. Kirim ke akun lain, lalu masuk dengan kode room yang sama.");
    } catch {
      setStatus(`Salin link ini manual: ${roomLink}`);
    }
  }

  function renderMessages(viewerName: string, scrollKey: string) {
    return (
      <div
        className="room-messages"
        ref={(el) => {
          scrollRefs.current[scrollKey] = el;
        }}
      >
        {messages.length === 0 ? (
          <div className="room-empty">
            <strong>Belum ada pesan</strong>
            <p>Kirim pesan pertama, misalnya “Halo, ini Akun 1”.</p>
          </div>
        ) : (
          messages.map((message) => {
            const mine = message.sender_name === viewerName;
            return (
              <div key={`${scrollKey}-${message.id}`} className={mine ? "room-row mine" : "room-row"}>
                {!mine ? (
                  <span className="avatar room-avatar" style={{ background: colorFor(message.sender_name) }}>
                    {initials(message.sender_name)}
                  </span>
                ) : null}
                <div className={mine ? "room-bubble mine" : "room-bubble"}>
                  {!mine ? <strong>{message.sender_name}</strong> : null}
                  <p>{message.body}</p>
                  <small>{timeLabel(message.created_at)}</small>
                </div>
              </div>
            );
          })
        )}
      </div>
    );
  }

  return (
    <main className="app-shell room-shell">
      <header className="topbar room-topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.5 8.5 0 1 1 16.1-3.8Z" />
            </svg>
          </div>
          <div>
            <h1>Room Chat</h1>
            <p>Akun 1 dan Akun 2 bisa ngobrol dalam 1 web</p>
          </div>
        </div>
        <div className="room-head-actions">
          <span className={supabaseReady ? "room-mode on" : "room-mode off"}>
            {supabaseReady ? "Supabase Realtime" : "Demo lokal"}
          </span>
          <Link className="room-back-link" href="/">
            ← Simulasi CS
          </Link>
        </div>
      </header>

      {status ? <div className="notice" role="status">{status}</div> : null}

      {!joinedRoom ? (
        <section className="room-join card">
          <h2>Masuk room chat</h2>
          <p className="hint">
            {supabaseReady
              ? "Mode Supabase aktif: akun lain bisa masuk dari perangkat atau browser berbeda, cukup pakai kode room yang sama. Pesan muncul real-time."
              : "Mode demo lokal: Supabase belum dikonfigurasi, jadi setelah masuk akan ada dua panel Akun 1 dan Akun 2 berdampingan di browser ini. Pesan tersimpan di localStorage dan sinkron antar-tab browser yang sama. Untuk beda perangkat, isi env Supabase dan jalankan SQL room chat."}
          </p>
          <form onSubmit={joinRoom} className="room-join-form">
            <label>
              Nama akun
              <input
                value={accountName}
                onChange={(event) => setAccountName(event.target.value)}
                placeholder="Akun 1"
                maxLength={40}
              />
            </label>
            <label>
              Kode room
              <span className="room-code-row">
                <input
                  value={roomCode}
                  onChange={(event) => setRoomCode(cleanRoomCode(event.target.value))}
                  placeholder="MUSE01"
                  maxLength={24}
                />
                <button type="button" className="ghost-btn" onClick={() => setRoomCode(makeRoomCode())}>
                  Acak
                </button>
              </span>
            </label>
            <button type="submit" className="primary-btn room-join-btn" disabled={busy}>
              {busy ? "Masuk..." : "Buat / masuk room"}
            </button>
          </form>
          <div className="room-how">
            <div><strong>1</strong><span>Akun 1 buat room, misalnya kode MUSE01.</span></div>
            <div><strong>2</strong><span>Akun 2 buka web yang sama, isi nama Akun 2 dan kode MUSE01.</span></div>
            <div><strong>3</strong><span>Keduanya langsung bisa saling kirim pesan di room itu.</span></div>
          </div>
        </section>
      ) : supabaseReady ? (
        <section className="room-panel card">
          <div className="room-panel-head">
            <div>
              <h2>Room {joinedRoom}</h2>
              <p>
                Masuk sebagai <strong>{joinedName}</strong>
                {onlineNames.length > 0 ? ` • Online: ${onlineNames.join(", ")}` : " • Menghubungkan..."}
              </p>
            </div>
            <div className="room-panel-actions">
              <button type="button" className="ghost-btn" onClick={copyRoomLink}>Salin link room</button>
              <button type="button" className="ghost-btn" onClick={leaveRoom}>Keluar</button>
            </div>
          </div>
          {renderMessages(joinedName, "supabase")}
          <form className="room-composer" onSubmit={sendSupabaseMessage}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={`Tulis pesan sebagai ${joinedName}...`}
              maxLength={1000}
              autoFocus
            />
            <button type="submit" className="primary-btn" disabled={!draft.trim()}>Kirim</button>
          </form>
        </section>
      ) : (
        <section className="room-demo-wrap">
          <div className="room-panel-head card room-demo-head">
            <div>
              <h2>Room {joinedRoom} — Demo lokal dua akun</h2>
              <p>
                Dua panel di bawah ini akun berbeda dalam 1 web dan browser yang sama. Untuk beda
                perangkat/browser, aktifkan Supabase.
              </p>
            </div>
            <div className="room-panel-actions">
              <button type="button" className="ghost-btn" onClick={clearDemoRoom}>Bersihkan pesan</button>
              <button type="button" className="ghost-btn" onClick={leaveRoom}>Keluar</button>
            </div>
          </div>
          <div className="room-demo-grid">
            {DEMO_ACCOUNTS.map((account) => {
              const viewerName = demoNames[account.id]?.trim() || account.name;
              return (
                <article key={account.id} className="room-panel card">
                  <div className="room-account-head">
                    <span className="avatar room-avatar" style={{ background: account.color }}>
                      {initials(viewerName)}
                    </span>
                    <label>
                      Nama akun
                      <input
                        value={demoNames[account.id]}
                        onChange={(event) =>
                          setDemoNames((prev) => ({ ...prev, [account.id]: event.target.value }))
                        }
                        maxLength={40}
                      />
                    </label>
                    <span className="room-online">● Online</span>
                  </div>
                  {renderMessages(viewerName, account.id)}
                  <form
                    className="room-composer"
                    onSubmit={(event) => {
                      event.preventDefault();
                      sendDemoMessage(account);
                    }}
                  >
                    <input
                      value={demoDrafts[account.id]}
                      onChange={(event) =>
                        setDemoDrafts((prev) => ({ ...prev, [account.id]: event.target.value }))
                      }
                      placeholder={`Tulis pesan sebagai ${viewerName}...`}
                      maxLength={1000}
                    />
                    <button type="submit" className="primary-btn" disabled={!demoDrafts[account.id]?.trim()}>
                      Kirim
                    </button>
                  </form>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
