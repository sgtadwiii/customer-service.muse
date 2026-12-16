"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { MISSIONS, SCENARIOS, type ReplyOption, type Scenario } from "@/lib/scenarios";
import {
  fetchLeaderboard,
  isSupabaseConfigured,
  saveScore,
  type LeaderboardEntry,
} from "@/lib/supabase";

type Message = { from: "customer" | "cs" | "system"; text: string; time: string };
type Status = "active" | "resolved" | "escalated";

type Conversation = {
  scenario: Scenario;
  satisfaction: number;
  unread: number;
  status: Status;
  stage: number;
  messages: Message[];
};

const START_CASH = 5000000;
const START_REPUTATION = 92;
const STORAGE_KEY = "cs-muse-save-v1";

function nowTime() {
  return new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function rupiah(value: number) {
  const sign = value < 0 ? "-" : "";
  return `${sign}Rp${Math.abs(value).toLocaleString("id-ID")}`;
}

function makeConversation(scenario: Scenario, unread = 1): Conversation {
  return {
    scenario,
    satisfaction: scenario.startSatisfaction,
    unread,
    status: "active",
    stage: 0,
    messages: [
      { from: "system", text: `${scenario.channel} • ${scenario.topic} • Prioritas ${scenario.priority}`, time: nowTime() },
      { from: "customer", text: scenario.stages[0].customerMessage, time: nowTime() },
    ],
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    SCENARIOS.slice(0, 5).map((scenario, index) => makeConversation(scenario, index === 0 ? 0 : 1)),
  );
  const [queueIndex, setQueueIndex] = useState(5);
  const [selectedId, setSelectedId] = useState(SCENARIOS[0].id);
  const [cash, setCash] = useState(START_CASH);
  const [reputation, setReputation] = useState(START_REPUTATION);
  const [score, setScore] = useState(0);
  const [day, setDay] = useState(1);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [playerName, setPlayerName] = useState("CS Muse");
  const [claimed, setClaimed] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [filter, setFilter] = useState<"all" | "active" | "resolved">("all");
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const supabaseReady = isSupabaseConfigured();

  const selected = conversations.find((conv) => conv.scenario.id === selectedId) ?? conversations[0];
  const resolvedCount = conversations.filter((conv) => conv.status === "resolved").length;
  const happyCount = conversations.filter((conv) => conv.satisfaction >= 85).length;
  const totalUnread = conversations.reduce((sum, conv) => sum + conv.unread, 0);
  const level = Math.floor(score / 500) + 1;

  const missionProgress: Record<string, number> = {
    resolve5: resolvedCount,
    rep90: reputation,
    happy3: happyCount,
    cashplus: Math.max(0, cash - START_CASH),
  };

  const visibleConversations = useMemo(
    () =>
      conversations.filter((conv) => {
        if (filter === "active") return conv.status === "active";
        if (filter === "resolved") return conv.status !== "active";
        return true;
      }),
    [conversations, filter],
  );

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [selected?.messages.length, typing, selectedId]);

  useEffect(() => {
    if (supabaseReady) {
      fetchLeaderboard().then(setLeaderboard).catch(() => setLeaderboard([]));
    }
  }, [supabaseReady]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        cash?: number;
        reputation?: number;
        score?: number;
        day?: number;
        playerName?: string;
        claimed?: string[];
      };
      if (typeof saved.cash === "number") setCash(saved.cash);
      if (typeof saved.reputation === "number") setReputation(saved.reputation);
      if (typeof saved.score === "number") setScore(saved.score);
      if (typeof saved.day === "number") setDay(saved.day);
      if (saved.playerName) setPlayerName(saved.playerName);
      if (Array.isArray(saved.claimed)) setClaimed(saved.claimed);
    } catch {
      // abaikan save rusak
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ cash, reputation, score, day, playerName, claimed }),
    );
  }, [cash, reputation, score, day, playerName, claimed]);

  function selectConversation(id: string) {
    setSelectedId(id);
    setConversations((prev) =>
      prev.map((conv) => (conv.scenario.id === id ? { ...conv, unread: 0 } : conv)),
    );
  }

  function applyEffects(satisfactionDelta: number, reputationDelta: number, cashDelta: number) {
    setReputation((prev) => clamp(prev + reputationDelta, 0, 100));
    setCash((prev) => prev + cashDelta);
    setScore((prev) =>
      Math.max(0, prev + satisfactionDelta * 3 + reputationDelta * 10 + Math.round(cashDelta / 10000)),
    );
  }

  function finishStage(convId: string, customerReply: string, satisfactionDelta: number) {
    setTyping(true);
    window.setTimeout(() => {
      setTyping(false);
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.scenario.id !== convId) return conv;
          const nextSatisfaction = clamp(conv.satisfaction + satisfactionDelta, 0, 100);
          const isLastStage = conv.stage >= conv.scenario.stages.length - 1;
          const messages: Message[] = [
            ...conv.messages,
            { from: "customer", text: customerReply, time: nowTime() },
          ];
          if (!isLastStage) {
            const nextStage = conv.stage + 1;
            messages.push({
              from: "customer",
              text: conv.scenario.stages[nextStage].customerMessage,
              time: nowTime(),
            });
            return { ...conv, satisfaction: nextSatisfaction, stage: nextStage, messages, unread: 0 };
          }
          const resolved = nextSatisfaction >= 60;
          messages.push({
            from: "system",
            text: resolved
              ? `Keluhan selesai. Kepuasan akhir ${nextSatisfaction}/100.`
              : `Keluhan dieskalasi ke supervisor. Kepuasan akhir ${nextSatisfaction}/100.`,
            time: nowTime(),
          });
          return {
            ...conv,
            satisfaction: nextSatisfaction,
            messages,
            status: resolved ? "resolved" : "escalated",
            unread: 0,
          };
        }),
      );
    }, 1100);
  }

  function chooseOption(option: ReplyOption) {
    if (!selected || selected.status !== "active" || typing) return;
    const convId = selected.scenario.id;
    setConversations((prev) =>
      prev.map((conv) =>
        conv.scenario.id === convId
          ? { ...conv, messages: [...conv.messages, { from: "cs", text: option.text, time: nowTime() }] }
          : conv,
      ),
    );
    applyEffects(option.satisfaction, option.reputation, option.cash);
    setNotice(
      `${option.tone}: kepuasan ${option.satisfaction >= 0 ? "+" : ""}${option.satisfaction}, reputasi ${option.reputation >= 0 ? "+" : ""}${option.reputation}, kas ${option.cash >= 0 ? "+" : ""}${rupiah(option.cash)}.`,
    );
    finishStage(convId, option.customerReply, option.satisfaction);
  }

  function sendFreeText() {
    const text = draft.trim();
    if (!text || !selected || selected.status !== "active" || typing) return;
    const lower = text.toLowerCase();
    let satisfaction = 4;
    let reputationDelta = 0;
    let cashDelta = 0;
    let reply = "Oke Kak, terima kasih sudah dibantu. Saya tunggu tindak lanjutnya ya.";

    if (/(maaf|mohon maaf|prihatin)/.test(lower)) satisfaction += 8;
    if (/(sekarang|hari ini|langsung|segera)/.test(lower)) satisfaction += 8;
    if (/(teknisi|cek|lacak|periksa|proses)/.test(lower)) satisfaction += 6;
    if (/(refund|kembali|ganti baru|tukar)/.test(lower)) {
      satisfaction += 12;
      cashDelta -= 150000;
      reply = "Baik Kak, kalau memang diganti/refund saya jadi lebih tenang. Ditunggu prosesnya.";
    }
    if (/(voucher|diskon|kompensasi|potongan)/.test(lower)) {
      satisfaction += 10;
      cashDelta -= 50000;
      reply = "Wah ada kompensasinya, makasih Kak. Lumayan buat ganti rugi waktu saya.";
    }
    if (/(tunggu saja|bukan urusan|bukan tanggung jawab|terserah|maklum)/.test(lower)) {
      satisfaction -= 22;
      reputationDelta -= 5;
      reply = "Kok jawabannya begitu Kak? Saya jadi makin kecewa.";
    }
    if (satisfaction >= 18) reputationDelta += 3;
    else if (satisfaction < 0) reputationDelta -= 2;

    const convId = selected.scenario.id;
    setDraft("");
    setConversations((prev) =>
      prev.map((conv) =>
        conv.scenario.id === convId
          ? { ...conv, messages: [...conv.messages, { from: "cs", text, time: nowTime() }] }
          : conv,
      ),
    );
    applyEffects(satisfaction, reputationDelta, cashDelta);
    setNotice(
      `Balasan bebas dinilai: kepuasan ${satisfaction >= 0 ? "+" : ""}${satisfaction}, reputasi ${reputationDelta >= 0 ? "+" : ""}${reputationDelta}, kas ${rupiah(cashDelta)}.`,
    );
    finishStage(convId, reply, satisfaction);
  }

  function spawnCustomer() {
    if (queueIndex >= SCENARIOS.length) {
      setNotice("Semua pelanggan contoh sudah masuk. Mulai hari baru untuk mengulang antrean dengan skor tetap.");
      return;
    }
    const scenario = SCENARIOS[queueIndex];
    setQueueIndex((prev) => prev + 1);
    setConversations((prev) => [makeConversation(scenario, 1), ...prev]);
    setSelectedId(scenario.id);
    setNotice(`Pelanggan baru masuk: ${scenario.name} — ${scenario.topic}.`);
  }

  function nextDay() {
    setDay((prev) => prev + 1);
    setQueueIndex(5);
    setConversations(
      SCENARIOS.slice(0, 5).map((scenario, index) => makeConversation(scenario, index === 0 ? 0 : 1)),
    );
    setSelectedId(SCENARIOS[0].id);
    setClaimed([]);
    setNotice(`Hari ${day + 1} dimulai. Antrean keluhan baru sudah masuk, reputasi dan kas tetap terbawa.`);
  }

  function claimMission(missionId: string) {
    const mission = MISSIONS.find((item) => item.id === missionId);
    if (!mission || claimed.includes(missionId)) return;
    if ((missionProgress[missionId] ?? 0) < mission.target) return;
    setClaimed((prev) => [...prev, missionId]);
    setCash((prev) => prev + mission.rewardCash);
    setScore((prev) => prev + mission.rewardScore);
    setNotice(`Misi "${mission.title}" selesai. Hadiah ${rupiah(mission.rewardCash)} dan ${mission.rewardScore} skor.`);
  }

  async function handleSaveScore() {
    const message = await saveScore({
      player_name: playerName || "CS Muse",
      score,
      reputation,
      cash,
      day,
    });
    setNotice(message);
    if (supabaseReady) {
      const rows = await fetchLeaderboard().catch(() => []);
      setLeaderboard(rows);
    }
  }

  function resetGame() {
    localStorage.removeItem(STORAGE_KEY);
    setCash(START_CASH);
    setReputation(START_REPUTATION);
    setScore(0);
    setDay(1);
    setClaimed([]);
    setQueueIndex(5);
    setConversations(
      SCENARIOS.slice(0, 5).map((scenario, index) => makeConversation(scenario, index === 0 ? 0 : 1)),
    );
    setSelectedId(SCENARIOS[0].id);
    setNotice("Permainan diulang dari awal.");
  }

  const currentOptions =
    selected && selected.status === "active"
      ? selected.scenario.stages[selected.stage].options
      : [];

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.5 8.5 0 1 1 16.1-3.8Z" />
            </svg>
          </div>
          <div>
            <h1>CS Muse Center</h1>
            <p>Simulasi customer service • Hari {day} • Level {level}</p>
          </div>
        </div>
        <div className="stats" aria-label="Statistik permainan">
          <div><span>Kas</span><strong>{rupiah(cash)}</strong></div>
          <div><span>Reputasi</span><strong>{reputation}/100</strong></div>
          <div><span>Skor</span><strong>{score.toLocaleString("id-ID")}</strong></div>
          <div><span>Selesai</span><strong>{resolvedCount}</strong></div>
          <div className={supabaseReady ? "db-on" : "db-off"}>
            <span>Database</span>
            <strong>{supabaseReady ? "Supabase" : "Demo lokal"}</strong>
          </div>
          <Link className="room-nav-link" href="/room">
            Room Chat →
          </Link>
        </div>
      </header>

      {notice ? <div className="notice" role="status">{notice}</div> : null}

      <section className="workspace">
        <aside className="sidebar" aria-label="Daftar percakapan pelanggan">
          <div className="sidebar-head">
            <div>
              <h2>Percakapan</h2>
              <p>{totalUnread} belum dibaca</p>
            </div>
            <button type="button" className="primary-btn" onClick={spawnCustomer}>
              + Pelanggan
            </button>
          </div>
          <div className="filters" role="tablist" aria-label="Filter percakapan">
            {(["all", "active", "resolved"] as const).map((item) => (
              <button
                key={item}
                type="button"
                className={filter === item ? "filter active" : "filter"}
                onClick={() => setFilter(item)}
              >
                {item === "all" ? "Semua" : item === "active" ? "Aktif" : "Selesai"}
              </button>
            ))}
          </div>
          <div className="conversation-list">
            {visibleConversations.map((conv) => {
              const last = conv.messages[conv.messages.length - 1];
              return (
                <button
                  key={conv.scenario.id}
                  type="button"
                  className={conv.scenario.id === selectedId ? "conv active" : "conv"}
                  onClick={() => selectConversation(conv.scenario.id)}
                >
                  <span className="avatar" style={{ background: conv.scenario.color }}>
                    {initials(conv.scenario.name)}
                    <i className={conv.scenario.online ? "dot online" : "dot"} />
                  </span>
                  <span className="conv-main">
                    <span className="conv-title">
                      <strong>{conv.scenario.name}</strong>
                      <small>{last?.time}</small>
                    </span>
                    <span className="conv-topic">{conv.scenario.topic}</span>
                    <span className="conv-preview">{last?.text}</span>
                    <span className="conv-meta">
                      <em className={`priority ${conv.scenario.priority.toLowerCase()}`}>{conv.scenario.priority}</em>
                      <em>{conv.scenario.channel}</em>
                      <em>{conv.status === "active" ? "Aktif" : conv.status === "resolved" ? "Selesai" : "Eskalasi"}</em>
                    </span>
                  </span>
                  {conv.unread > 0 ? <span className="badge">{conv.unread}</span> : null}
                </button>
              );
            })}
            {visibleConversations.length === 0 ? (
              <p className="empty">Tidak ada percakapan di filter ini.</p>
            ) : null}
          </div>
        </aside>

        <section className="chat-panel" aria-label="Area chat">
          {selected ? (
            <>
              <div className="chat-head">
                <span className="avatar large" style={{ background: selected.scenario.color }}>
                  {initials(selected.scenario.name)}
                  <i className={selected.scenario.online ? "dot online" : "dot"} />
                </span>
                <div>
                  <h2>{selected.scenario.name}</h2>
                  <p>
                    {selected.scenario.online ? "Online" : "Terakhir aktif beberapa menit lalu"} • {selected.scenario.channel} • {selected.scenario.topic}
                  </p>
                </div>
                <span className={`status-pill ${selected.status}`}>
                  {selected.status === "active" ? "Menangani" : selected.status === "resolved" ? "Selesai" : "Eskalasi"}
                </span>
              </div>

              <div className="messages">
                {selected.messages.map((message, index) => (
                  <div key={`${message.time}-${index}`} className={`message-row ${message.from}`}>
                    {message.from === "system" ? (
                      <div className="system-message">{message.text}</div>
                    ) : (
                      <div className="bubble">
                        <p>{message.text}</p>
                        <small>{message.from === "cs" ? "Kamu • " : ""}{message.time}</small>
                      </div>
                    )}
                  </div>
                ))}
                {typing ? (
                  <div className="message-row customer">
                    <div className="bubble typing-bubble" aria-label="Pelanggan sedang mengetik">
                      <span /><span /><span />
                    </div>
                  </div>
                ) : null}
                <div ref={chatEndRef} />
              </div>

              {selected.status === "active" ? (
                <div className="reply-area">
                  <p className="reply-label">Pilih strategi balasan</p>
                  <div className="options">
                    {currentOptions.map((option) => (
                      <button
                        key={option.label}
                        type="button"
                        className="option-card"
                        disabled={typing}
                        onClick={() => chooseOption(option)}
                      >
                        <strong>{option.label}</strong>
                        <span>{option.tone}</span>
                        <small>
                          Kepuasan {option.satisfaction >= 0 ? "+" : ""}{option.satisfaction} •
                          Reputasi {option.reputation >= 0 ? "+" : ""}{option.reputation} •
                          Kas {option.cash >= 0 ? "+" : ""}{rupiah(option.cash)}
                        </small>
                      </button>
                    ))}
                  </div>
                  <div className="composer">
                    <textarea
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          sendFreeText();
                        }
                      }}
                      placeholder="Atau ketik balasanmu sendiri... contoh: Maaf Kak, saya cek sekarang dan kirim teknisi hari ini."
                      rows={2}
                    />
                    <button type="button" className="send-btn" disabled={typing || !draft.trim()} onClick={sendFreeText}>
                      Kirim
                    </button>
                  </div>
                </div>
              ) : (
                <div className="reply-area done-box">
                  <p>
                    Percakapan ini sudah {selected.status === "resolved" ? "selesai" : "dieskalasi"}.
                    Pilih pelanggan lain atau datangkan pelanggan baru.
                  </p>
                  <div className="done-actions">
                    <button type="button" className="primary-btn" onClick={spawnCustomer}>Pelanggan baru</button>
                    <button type="button" className="ghost-btn" onClick={nextDay}>Mulai hari berikutnya</button>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </section>

        <aside className="right-panel" aria-label="Profil pelanggan dan misi">
          {selected ? (
            <section className="card profile-card">
              <h2>Profil Pelanggan</h2>
              <div className="profile-top">
                <span className="avatar large" style={{ background: selected.scenario.color }}>
                  {initials(selected.scenario.name)}
                </span>
                <div>
                  <strong>{selected.scenario.name}</strong>
                  <p>{selected.scenario.channel}</p>
                </div>
              </div>
              <p className="profile-text">{selected.scenario.profile}</p>
              <div className="meter-label">
                <span>Kepuasan</span><strong>{selected.satisfaction}/100</strong>
              </div>
              <div className="meter"><i style={{ width: `${selected.satisfaction}%` }} /></div>
              <div className="meter-label">
                <span>Reputasi toko/kos</span><strong>{reputation}/100</strong>
              </div>
              <div className="meter reputation"><i style={{ width: `${reputation}%` }} /></div>
            </section>
          ) : null}

          <section className="card">
            <h2>Misi Hari Ini</h2>
            <div className="missions">
              {MISSIONS.map((mission) => {
                const progress = missionProgress[mission.id] ?? 0;
                const done = progress >= mission.target;
                const isClaimed = claimed.includes(mission.id);
                const percent = clamp(Math.round((progress / mission.target) * 100), 0, 100);
                return (
                  <article key={mission.id} className="mission">
                    <div>
                      <strong>{mission.title}</strong>
                      <p>{mission.description}</p>
                      <div className="meter small"><i style={{ width: `${percent}%` }} /></div>
                      <small>
                        {mission.id === "cashplus" ? rupiah(progress) : progress} / {mission.id === "cashplus" ? rupiah(mission.target) : mission.target}
                        {" • "}Hadiah {rupiah(mission.rewardCash)}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="claim-btn"
                      disabled={!done || isClaimed}
                      onClick={() => claimMission(mission.id)}
                    >
                      {isClaimed ? "Diklaim" : "Klaim"}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="card">
            <h2>Skor & Supabase</h2>
            <label className="field-label" htmlFor="player-name">Nama pemain</label>
            <input
              id="player-name"
              value={playerName}
              onChange={(event) => setPlayerName(event.target.value)}
              placeholder="Nama kamu"
            />
            <button type="button" className="primary-btn wide" onClick={handleSaveScore}>
              Simpan skor
            </button>
            <p className="hint">
              {supabaseReady
                ? "Supabase terhubung lewat env. Skor masuk ke tabel cs_leaderboard."
                : "Mode demo lokal. Isi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY untuk mengaktifkan Supabase."}
            </p>
            {leaderboard.length > 0 ? (
              <ol className="leaderboard">
                {leaderboard.map((entry, index) => (
                  <li key={`${entry.player_name}-${index}`}>
                    <span>{index + 1}. {entry.player_name}</span>
                    <strong>{entry.score.toLocaleString("id-ID")}</strong>
                  </li>
                ))}
              </ol>
            ) : null}
            <button type="button" className="ghost-btn wide" onClick={resetGame}>
              Ulang permainan
            </button>
          </section>

          <section className="card tips">
            <h2>Tips CS Strategis</h2>
            <ul>
              <li>Empati dulu, solusi cepat, baru kompensasi bila perlu.</li>
              <li>Kompensasi besar menaikkan kepuasan, tapi menggerus kas.</li>
              <li>Jangan menyalahkan pelanggan atau melempar tanggung jawab.</li>
              <li>Balasan bebas dinilai dari kata kunci seperti maaf, sekarang, cek, teknisi, refund, dan voucher.</li>
            </ul>
          </section>
        </aside>
      </section>
    </main>
  );
}
