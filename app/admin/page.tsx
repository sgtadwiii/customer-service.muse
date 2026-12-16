"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import {
  AI_PRESETS,
  activeAiAccount,
  callAiFromBrowser,
  clearAiAccounts,
  emptyUsageStats,
  loadAiAccounts,
  makeAiAccount,
  resetAiUsage,
  saveAiAccounts,
  type AiAccount,
  type AiAccountsState,
} from "@/lib/ai-config";

// Halaman khusus admin: multi akun AI/provider, ganti akun aktif, dan
// statistik pemakaian token per akun. Semua tersimpan di localStorage
// browser admin ini. API key dan token TIDAK ditampilkan ke pengguna
// room biasa; halaman ini satu-satunya tempat melihatnya.
// Env server (AI_API_KEY di Vercel) tetap cadangan bila akun aktif
// di browser ini tidak punya API key.

export default function AdminPage() {
  const [state, setState] = useState<AiAccountsState | null>(null);
  const [editingId, setEditingId] = useState<string>("");
  const [draft, setDraft] = useState<AiAccount>(makeAiAccount());
  const [presetId, setPresetId] = useState("groq");
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState("");
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const loaded = loadAiAccounts();
    setState(loaded);
    const active = activeAiAccount(loaded);
    setEditingId(active.id);
    setDraft(active);
    const match = AI_PRESETS.find((preset) => preset.baseUrl && preset.baseUrl === active.baseUrl);
    setPresetId(match ? match.id : "custom");
  }, []);

  if (!state) {
    return (
      <main className="app-shell room-shell">
        <p className="hint">Memuat konfigurasi admin...</p>
      </main>
    );
  }

  const active = activeAiAccount(state);
  const totalUsage = state.accounts.reduce(
    (sum, account) => {
      const usage = state.usage[account.id] || emptyUsageStats();
      return {
        calls: sum.calls + usage.calls,
        promptTokens: sum.promptTokens + usage.promptTokens,
        completionTokens: sum.completionTokens + usage.completionTokens,
        totalTokens: sum.totalTokens + usage.totalTokens,
      };
    },
    { calls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  );

  function persist(next: AiAccountsState, message?: string) {
    const saved = saveAiAccounts(next);
    setState(saved);
    if (message) setStatus(message);
    return saved;
  }

  function selectAccount(account: AiAccount) {
    setEditingId(account.id);
    setDraft(account);
    const match = AI_PRESETS.find((preset) => preset.baseUrl && preset.baseUrl === account.baseUrl);
    setPresetId(match ? match.id : "custom");
    setShowKey(false);
  }

  function addAccount() {
    const account = makeAiAccount({ label: `Akun AI ${state!.accounts.length + 1}` });
    const next = persist(
      { ...state!, accounts: [...state!.accounts, account] },
      "Akun AI baru ditambahkan. Isi label, nama AI, dan API key-nya, lalu simpan.",
    );
    selectAccount(next.accounts[next.accounts.length - 1]);
  }

  function deleteAccount(account: AiAccount) {
    if (state!.accounts.length <= 1) {
      setStatus("Minimal harus ada satu akun AI. Gunakan Hapus semua API key untuk mengosongkan.");
      return;
    }
    const accounts = state!.accounts.filter((item) => item.id !== account.id);
    const usage = { ...state!.usage };
    delete usage[account.id];
    const next = persist(
      {
        accounts,
        activeId: state!.activeId === account.id ? accounts[0].id : state!.activeId,
        usage,
      },
      `Akun "${account.label}" dihapus dari browser ini.`,
    );
    selectAccount(activeAiAccount(next));
  }

  function setActive(account: AiAccount) {
    persist(
      { ...state!, activeId: account.id },
      `Akun aktif sekarang "${account.label}" (${account.name}, model ${account.model}). Room akan memakai akun ini.`,
    );
    selectAccount(account);
  }

  function applyPreset(id: string) {
    setPresetId(id);
    const preset = AI_PRESETS.find((item) => item.id === id);
    if (!preset || id === "custom") return;
    setDraft((prev) => ({ ...prev, baseUrl: preset.baseUrl, model: preset.model }));
  }

  function handleSave(event: FormEvent) {
    event.preventDefault();
    const accounts = state!.accounts.map((item) => (item.id === editingId ? draft : item));
    const saved = persist(
      { ...state!, accounts },
      draft.apiKey
        ? `Akun "${draft.label}" tersimpan di browser ini${state!.activeId === editingId ? " dan sedang aktif di room" : ""}.`
        : "Tersimpan, tetapi API key masih kosong jadi akun ini belum bisa menjawab.",
    );
    selectAccount(saved.accounts.find((item) => item.id === editingId) || draft);
  }

  function handleDeleteAll() {
    clearAiAccounts();
    const fresh = loadAiAccounts();
    setState(fresh);
    selectAccount(activeAiAccount(fresh));
    setStatus("Semua akun AI, API key, dan statistik token sudah dihapus dari browser ini.");
  }

  async function handleTest() {
    const accounts = state!.accounts.map((item) => (item.id === editingId ? draft : item));
    const saved = persist({ ...state!, accounts });
    const account = saved.accounts.find((item) => item.id === editingId) || draft;
    if (!account.apiKey) {
      setStatus("Isi API key dulu sebelum tes koneksi.");
      return;
    }
    setTesting(true);
    setStatus(`Menghubungi ${account.baseUrl} dengan model ${account.model}...`);
    try {
      const { reply, usage } = await callAiFromBrowser(
        account,
        "Balas singkat: halo, koneksi berhasil.",
        [],
      );
      setState(loadAiAccounts());
      setStatus(
        `Tes berhasil. Jawaban AI: "${reply.slice(0, 200)}"` +
          (usage
            ? ` Token terpakai: ${usage.totalTokens} (prompt ${usage.promptTokens} + jawaban ${usage.completionTokens}).`
            : " Penyedia tidak mengembalikan data token untuk panggilan ini."),
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Tes koneksi gagal.");
    } finally {
      setTesting(false);
    }
  }

  const activePreset = AI_PRESETS.find((preset) => preset.id === presetId);
  const editingUsage = state.usage[editingId] || emptyUsageStats();

  return (
    <main className="app-shell room-shell">
      <header className="topbar room-topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" />
            </svg>
          </div>
          <div>
            <h1>Admin AI Agent</h1>
            <p>Multi akun AI, ganti akun aktif, dan lihat pemakaian token</p>
          </div>
        </div>
        <div className="room-head-actions">
          <span className={active.apiKey ? "room-mode on" : "room-mode off"}>
            Aktif: {active.label}
            {active.apiKey ? "" : " (API key kosong)"}
          </span>
          <Link className="room-back-link" href="/">
            ← Ke chat room
          </Link>
        </div>
      </header>

      <section className="admin-warning" role="alert">
        <strong>Peringatan keamanan, baca dulu:</strong>
        <ul>
          <li>
            Semua API key akun AI <strong>tersimpan di browser perangkat ini</strong> (localStorage)
            dan AI dipanggil langsung dari browser.
          </li>
          <li>
            Siapa pun yang bisa membuka browser ini bisa melihat API key-nya, termasuk lewat
            DevTools. Hanya untuk pemakaian pribadi/demo di perangkat sendiri.
          </li>
          <li>
            Statistik token di halaman ini hanya terlihat di sini, tidak ditampilkan ke pengguna
            room biasa. Angka token berasal dari respons penyedia; bila penyedia tidak
            mengembalikan data usage, panggilan tetap dihitung tanpa token.
          </li>
          <li>Jangan dipakai di komputer bersama, dan jangan bagikan API key ke siapa pun.</li>
        </ul>
      </section>

      {status ? (
        <div className="notice" role="status">
          {status}
        </div>
      ) : null}

      <section className="room-join card admin-wide">
        <h2>Akun AI tersimpan ({state.accounts.length})</h2>
        <div className="ai-account-list">
          {state.accounts.map((account) => {
            const usage = state.usage[account.id] || emptyUsageStats();
            const isActive = account.id === state.activeId;
            const isEditing = account.id === editingId;
            return (
              <article
                key={account.id}
                className={isEditing ? "ai-account-card editing" : "ai-account-card"}
              >
                <div className="ai-account-head">
                  <strong>{account.label}</strong>
                  {isActive ? <em className="ai-tag">Aktif di room</em> : null}
                  <span className={account.apiKey ? "dot-online" : "dot-offline"} aria-hidden="true" />
                </div>
                <p className="hint">
                  {account.name} • {account.model}
                  <br />
                  {account.baseUrl}
                  <br />
                  API key: {account.apiKey ? "terisi" : "kosong"}
                </p>
                <p className="token-stats">
                  🪙 {usage.totalTokens.toLocaleString("id-ID")} token • {usage.calls} panggilan
                  <br />
                  <span className="hint">
                    prompt {usage.promptTokens.toLocaleString("id-ID")} + jawaban{" "}
                    {usage.completionTokens.toLocaleString("id-ID")}
                    {usage.callsWithoutUsage > 0
                      ? ` • ${usage.callsWithoutUsage} panggilan tanpa data token`
                      : ""}
                    {usage.lastUsedAt
                      ? ` • terakhir ${new Date(usage.lastUsedAt).toLocaleString("id-ID")}`
                      : ""}
                  </span>
                </p>
                <div className="ai-account-actions">
                  <button type="button" className="ghost-btn mini-btn" onClick={() => selectAccount(account)}>
                    Edit
                  </button>
                  {!isActive ? (
                    <button type="button" className="ghost-btn mini-btn" onClick={() => setActive(account)}>
                      Jadikan aktif
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ghost-btn mini-btn danger-btn"
                    onClick={() => deleteAccount(account)}
                  >
                    Hapus akun
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        <div className="admin-actions">
          <button type="button" className="primary-btn" onClick={addAccount}>
            + Tambah akun AI
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              resetAiUsage();
              setState(loadAiAccounts());
              setStatus("Statistik token semua akun direset.");
            }}
          >
            Reset statistik token
          </button>
        </div>
        <p className="hint">
          Total semua akun: 🪙 {totalUsage.totalTokens.toLocaleString("id-ID")} token dari{" "}
          {totalUsage.calls} panggilan (prompt {totalUsage.promptTokens.toLocaleString("id-ID")} +
          jawaban {totalUsage.completionTokens.toLocaleString("id-ID")}).
        </p>
      </section>

      <section className="room-join card admin-wide">
        <h2>Edit akun: {draft.label}</h2>
        <p className="hint">
          Token akun ini: 🪙 {editingUsage.totalTokens.toLocaleString("id-ID")} dari{" "}
          {editingUsage.calls} panggilan.
        </p>
        <form onSubmit={handleSave} className="room-join-form">
          <label>
            Label akun (hanya untuk admin)
            <input
              value={draft.label}
              onChange={(event) => setDraft((prev) => ({ ...prev, label: event.target.value }))}
              placeholder="mis. Groq utama"
              maxLength={60}
            />
          </label>

          <label>
            Penyedia AI
            <select
              className="admin-select"
              value={presetId}
              onChange={(event) => applyPreset(event.target.value)}
            >
              {AI_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
            {activePreset ? <span className="hint">{activePreset.note}</span> : null}
          </label>

          <label>
            Nama AI di room
            <input
              value={draft.name}
              onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="Muse AI"
              maxLength={40}
            />
          </label>

          <label>
            API key
            <span className="room-code-row">
              <input
                type={showKey ? "text" : "password"}
                value={draft.apiKey}
                onChange={(event) => setDraft((prev) => ({ ...prev, apiKey: event.target.value }))}
                placeholder="Tempel API key dari penyedia pilihanmu"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="ghost-btn" onClick={() => setShowKey((prev) => !prev)}>
                {showKey ? "Sembunyikan" : "Lihat"}
              </button>
            </span>
          </label>

          <label>
            Base URL API
            <input
              value={draft.baseUrl}
              onChange={(event) => setDraft((prev) => ({ ...prev, baseUrl: event.target.value }))}
              placeholder="https://api.groq.com/openai/v1"
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <label>
            Model
            <input
              value={draft.model}
              onChange={(event) => setDraft((prev) => ({ ...prev, model: event.target.value }))}
              placeholder="llama-3.3-70b-versatile"
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          <button type="submit" className="primary-btn room-join-btn">
            Simpan akun ini di browser
          </button>
        </form>

        <div className="admin-actions">
          <button type="button" className="ghost-btn" onClick={handleTest} disabled={testing}>
            {testing ? "Mengetes..." : "Tes koneksi AI"}
          </button>
          {state.activeId !== editingId ? (
            <button type="button" className="ghost-btn" onClick={() => setActive(draft)}>
              Jadikan akun aktif
            </button>
          ) : null}
          <button type="button" className="ghost-btn danger-btn" onClick={handleDeleteAll}>
            Hapus semua API key
          </button>
          <Link className="ghost-btn admin-room-link" href="/">
            Buka chat room
          </Link>
        </div>
      </section>
    </main>
  );
}
