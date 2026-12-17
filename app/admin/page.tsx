"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import {
  AI_PRESETS,
  activeAiAccount,
  clearAiAccounts,
  emptyUsageStats,
  loadAiAccounts,
  makeAiAccount,
  type AiAccount,
  type AiAccountsState,
} from "@/lib/ai-config";
import {
  DEFAULT_SETTINGS,
  fetchSettings,
  normalizeSettings,
  saveLocalSettings,
  type AppSettings,
} from "@/lib/app-settings";
import {
  adminCleanupMessages,
  adminDeleteMessage,
  fetchAdminAiAccounts,
  fetchAdminMessages,
  fetchAdminPhotos,
  saveAdminAiAccounts,
  type AdminMessageRow,
  type AdminPhotoRow,
  adminDeleteAnonHistory,
  adminDeleteProfile,
  adminDeleteRoom,
  adminExists,
  createAdminAccount,
  currentAdmin,
  fetchAdminOverview,
  loginAdmin,
  logoutAdmin,
  saveSettingsRemote,
  type AdminOverview,
} from "@/lib/admin-auth";
import { isSupabaseConfigured } from "@/lib/supabase";

// Halaman khusus admin, wajib login akun admin dulu.
// Isinya: aturan web untuk semua pengguna (tersimpan di Supabase
// cs_settings), multi akun AI/provider, ganti akun aktif, dan
// statistik pemakaian token per akun. API key AI tersimpan di Supabase
// (cs_ai_accounts), hanya bisa dikelola admin login lewat RPC, dan
// dipanggil server route /api/ai memakai SUPABASE_SERVICE_ROLE_KEY
// sehingga key tidak sampai ke browser pengguna. Konfigurasi lokal
// lama dimigrasikan ke Supabase saat admin pertama kali login.
//
// Login admin bukan Supabase Auth: kata sandi ter-hash di cs_admins,
// sesi token ter-hash 7 hari. Akun admin pertama bebas dibuat
// (bootstrap), berikutnya hanya oleh admin yang sedang login.

export default function AdminPage() {
  const [state, setState] = useState<AiAccountsState | null>(null);
  const [editingId, setEditingId] = useState<string>("");
  const [draft, setDraft] = useState<AiAccount>(makeAiAccount());
  const [presetId, setPresetId] = useState("groq");
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState("");
  const [testing, setTesting] = useState(false);
  const [adminUser, setAdminUser] = useState<string | null>(null);
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "create">("login");
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [newAdminUsername, setNewAdminUsername] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [dataBusy, setDataBusy] = useState(false);
  const [authCheckError, setAuthCheckError] = useState("");
  const [aiRemote, setAiRemote] = useState(false);
  const [msgCategory, setMsgCategory] = useState("all");
  const [msgRoom, setMsgRoom] = useState("");
  const [adminMessages, setAdminMessages] = useState<AdminMessageRow[]>([]);
  const [photoCategory, setPhotoCategory] = useState("all");
  const [adminPhotos, setAdminPhotos] = useState<AdminPhotoRow[]>([]);
  const [tablesBusy, setTablesBusy] = useState(false);

  // Semua hooks WAJIB di atas return awal mana pun. useEffect yang
  // diletakkan setelah `if (!state) return ...` membuat jumlah hooks
  // berubah antar-render dan React melempar client-side exception
  // (layar "Application error") begitu state terisi.
  useEffect(() => {
    void (async () => {
      try {
        const [exists, me] = await Promise.all([adminExists(), currentAdmin()]);
        setHasAdmin(exists);
        setAdminUser(me);
        setAuthMode(exists ? "login" : "create");
        setAuthCheckError("");
      } catch (error) {
        // SQL admin belum dijalankan / Supabase error: jangan crash,
        // tetap tampilkan form dengan pesan arahan yang jelas.
        setHasAdmin(false);
        setAdminUser("");
        setAuthMode("create");
        setAuthCheckError(
          error instanceof Error
            ? error.message
            : "Gagal memeriksa akun admin. Jalankan ulang supabase/schema.sql di Supabase SQL Editor, lalu muat ulang halaman ini.",
        );
      }
    })();
    void fetchSettings()
      .then(setSettings)
      .catch(() => setSettings(DEFAULT_SETTINGS));
    try {
      const loaded = loadAiAccounts();
      setState(loaded);
      const active = activeAiAccount(loaded);
      setEditingId(active.id);
      setDraft(active);
      const match = AI_PRESETS.find((preset) => preset.baseUrl && preset.baseUrl === active.baseUrl);
      setPresetId(match ? match.id : "custom");
    } catch {
      // Data AI lama di localStorage rusak: mulai dari konfigurasi kosong.
      const fresh = loadAiAccounts();
      setState(fresh);
      const active = activeAiAccount(fresh);
      setEditingId(active.id);
      setDraft(active);
      setPresetId("custom");
    }
  }, []);

  useEffect(() => {
    if (!adminUser) return;
    let cancelled = false;
    void (async () => {
      try {
        const rows = await fetchAdminAiAccounts();
        if (cancelled) return;
        if (rows.length > 0) {
          const accounts = rows.map((row) => makeAiAccount(row as Partial<AiAccount>));
          const activeRow = (rows as Array<{ id?: string; isActive?: boolean; usage?: unknown }>).find((r) => r.isActive);
          const usage: AiAccountsState["usage"] = {};
          for (const row of rows as Array<{ id?: string; usage?: AiAccountsState["usage"][string] }>) {
            if (row.id && row.usage) usage[row.id] = { ...emptyUsageStats(), ...row.usage };
          }
          const next: AiAccountsState = { accounts, activeId: activeRow?.id || accounts[0].id, usage };
          setState(next); setAiRemote(true);
          const active = activeAiAccount(next);
          setEditingId(active.id); setDraft(active);
        } else {
          // Migrasi konfigurasi lokal lama ke Supabase, lalu hapus lokal.
          const local = loadAiAccounts();
          if (local.accounts.some((a) => a.apiKey)) {
            await saveAdminAiAccounts(local);
            clearAiAccounts();
            if (!cancelled) { setState(local); setAiRemote(true); setStatus("Konfigurasi AI lama dimigrasikan ke Supabase dan dihapus dari Supabase."); }
          } else if (!cancelled) setAiRemote(true);
        }
      } catch {
        if (!cancelled) setStatus("Gagal memuat AI dari Supabase. Jalankan supabase/ai-fix.sql di SQL Editor, lalu muat ulang halaman ini.");
      }
      void loadAdminTables();
    })();
    setDataBusy(true);
    fetchAdminOverview()
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch((error) => {
        if (!cancelled) {
          setStatus(
            error instanceof Error
              ? error.message
              : "Gagal memuat data. Pastikan supabase/schema.sql terbaru sudah dijalankan di Supabase SQL Editor.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setDataBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [adminUser]);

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
    setState(next);
    if (message) setStatus(message);
    void saveAdminAiAccounts(next)
      .then(() => setAiRemote(true))
      .catch((error) => setStatus(error instanceof Error ? `Gagal menyimpan AI ke Supabase. ${error.message}` : "Gagal menyimpan AI ke Supabase."));
    return next;
  }

  async function loadAdminTables() {
    setTablesBusy(true);
    try {
      const [msgs, photos] = await Promise.all([
        fetchAdminMessages(msgCategory, msgRoom.trim()),
        fetchAdminPhotos(photoCategory),
      ]);
      setAdminMessages(msgs);
      setAdminPhotos(photos);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal memuat tabel pesan/foto.");
    } finally {
      setTablesBusy(false);
    }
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
      `Akun "${account.label}" dihapus dari Supabase.`,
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
        ? `Akun "${draft.label}" tersimpan di Supabase${state!.activeId === editingId ? " dan sedang aktif di room" : ""}.`
        : "Tersimpan, tetapi API key masih kosong jadi akun ini belum bisa menjawab.",
    );
    selectAccount(saved.accounts.find((item) => item.id === editingId) || draft);
  }

  function handleDeleteAll() {
    clearAiAccounts();
    const account = makeAiAccount({ label: "Akun AI 1" });
    const fresh: AiAccountsState = { accounts: [account], activeId: account.id, usage: {} };
    persist(fresh, "Semua akun AI, API key, dan statistik token sudah dihapus dari Supabase.");
    selectAccount(account);
  }

  async function handleAuth(event: FormEvent) {
    event.preventDefault();
    setAuthBusy(true);
    setStatus("");
    try {
      if (authMode === "create") {
        await createAdminAccount(authUsername, authPassword);
        const me = await loginAdmin(authUsername, authPassword);
        setAdminUser(me);
        setHasAdmin(true);
        setStatus(`Akun admin @${me} dibuat dan kamu sudah login.`);
      } else {
        const me = await loginAdmin(authUsername, authPassword);
        setAdminUser(me);
        setStatus(`Login admin berhasil. Halo, @${me}.`);
      }
      setAuthPassword("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Login admin gagal.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function loadOverview() {
    setDataBusy(true);
    try {
      setOverview(await fetchAdminOverview());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal memuat data.");
    } finally {
      setDataBusy(false);
    }
  }

  async function runDataAction(confirmText: string, action: () => Promise<string>) {
    if (!window.confirm(confirmText)) return;
    setDataBusy(true);
    try {
      setStatus(await action());
      setOverview(await fetchAdminOverview());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal menghapus data.");
    } finally {
      setDataBusy(false);
    }
  }

  async function handleLogout() {
    await logoutAdmin();
    setAdminUser("");
    setAuthMode("login");
    setStatus("Sudah keluar dari admin.");
  }

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    setSettingsBusy(true);
    try {
      const normalized = normalizeSettings(settings);
      await saveSettingsRemote(normalized);
      saveLocalSettings(normalized);
      setSettings(normalized);
      setStatus(
        isSupabaseConfigured()
          ? "Aturan web tersimpan dan berlaku untuk semua pengguna."
          : "Aturan tersimpan di Supabase (mode demo lokal).",
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal menyimpan aturan.");
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleCreateAnotherAdmin(event: FormEvent) {
    event.preventDefault();
    setAuthBusy(true);
    try {
      const username = await createAdminAccount(newAdminUsername, newAdminPassword);
      setNewAdminUsername("");
      setNewAdminPassword("");
      setStatus(`Akun admin @${username} dibuat. Dia bisa login dengan kata sandinya.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Gagal membuat akun admin.");
    } finally {
      setAuthBusy(false);
    }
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
    setStatus(`Menghubungi ${account.baseUrl} dengan model ${account.model} lewat server...`);
    try {
      // Beri waktu simpan ke Supabase sebelum server membaca akun ini.
      await saveAdminAiAccounts(saved);
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "Balas singkat: halo, koneksi berhasil.", accountId: account.id }),
      });
      const data = (await response.json().catch(() => null)) as {
        reply?: string; error?: string;
        usage?: { promptTokens: number; completionTokens: number; totalTokens: number } | null;
      } | null;
      if (!response.ok || !data?.reply) throw new Error(data?.error || "Tes koneksi gagal.");
      setStatus(
        `Tes berhasil. Jawaban AI: "${data.reply.slice(0, 200)}"` +
          (data.usage
            ? ` Token terpakai: ${data.usage.totalTokens} (prompt ${data.usage.promptTokens} + jawaban ${data.usage.completionTokens}).`
            : " Penyedia tidak mengembalikan data token untuk panggilan ini."),
      );
      const rows = await fetchAdminAiAccounts().catch(() => []);
      if (rows.length) {
        const usage: AiAccountsState["usage"] = {};
        for (const row of rows as Array<{ id?: string; usage?: AiAccountsState["usage"][string] }>) {
          if (row.id && row.usage) usage[row.id] = { ...emptyUsageStats(), ...row.usage };
        }
        setState((prev) => (prev ? { ...prev, usage } : prev));
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Tes koneksi gagal.");
    } finally {
      setTesting(false);
    }
  }

  const activePreset = AI_PRESETS.find((preset) => preset.id === presetId);
  const editingUsage = state.usage[editingId] || emptyUsageStats();

  // Gerbang login admin: aturan web dan pengaturan AI hanya tampil
  // setelah login. Akun admin pertama dibuat dari form ini.
  if (adminUser === null || hasAdmin === null) {
    return (
      <main className="app-shell room-shell">
        <p className="hint">Memeriksa login admin...</p>
      </main>
    );
  }
  if (!adminUser) {
    return (
      <main className="app-shell room-shell">
        <header className="topbar room-topbar">
          <div className="brand">
            <div>
              <h1>{authMode === "create" ? "Buat akun admin" : "Login admin"}</h1>
              <p>
                {authMode === "create"
                  ? "Akun admin pertama untuk mengatur aturan web dan AI."
                  : "Masuk untuk mengatur aturan web dan AI."}
              </p>
            </div>
          </div>
          <Link className="room-back-link" href="/">
            ← Ke chat room
          </Link>
        </header>
        {authCheckError ? (
          <div className="notice" role="alert">
            {authCheckError} Setelah SQL dijalankan, muat ulang halaman ini.
          </div>
        ) : null}
        {status ? (
          <div className="notice" role="status">
            {status}
          </div>
        ) : null}
        <section className="room-join card admin-wide">
          <form onSubmit={handleAuth} className="room-join-form">
            <label>
              Username admin
              <input
                value={authUsername}
                onChange={(event) => setAuthUsername(event.target.value)}
                placeholder="mis. sgtadwii"
                autoComplete="username"
                maxLength={32}
              />
            </label>
            <label>
              Kata sandi admin
              <input
                type="password"
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                placeholder="Minimal 6 karakter"
                autoComplete={authMode === "create" ? "new-password" : "current-password"}
                maxLength={128}
              />
            </label>
            <button type="submit" className="primary-btn room-join-btn" disabled={authBusy}>
              {authBusy
                ? "Memproses..."
                : authMode === "create"
                  ? "Buat akun admin & login"
                  : "Login admin"}
            </button>
          </form>
          <p className="hint">
            Kata sandi disimpan ter-hash, tidak pernah mentah. Ini login admin sederhana,
            bukan Supabase Auth: tidak ada reset kata sandi lewat email, jadi simpan kata
            sandinya baik-baik.
            {hasAdmin
              ? " Akun admin baru hanya bisa dibuat admin yang sudah login."
              : " Segera buat akun admin pertama agar orang lain tidak mengambilnya."}
          </p>
        </section>
      </main>
    );
  }

  const toggle = (
    key: keyof AppSettings,
    title: string,
    hint: string,
  ) => (
    <label className="admin-toggle">
      <input
        type="checkbox"
        checked={Boolean(settings[key])}
        onChange={(event) =>
          setSettings((prev) => ({ ...prev, [key]: event.target.checked }))
        }
      />
      <span>
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
    </label>
  );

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
            <h1>Admin Muse Chat</h1>
            <p>Login sebagai @{adminUser} • aturan web, AI, dan token</p>
          </div>
        </div>
        <div className="room-head-actions">
          <span className={active.apiKey ? "room-mode on" : "room-mode off"}>
            Aktif: {active.label}
            {active.apiKey ? "" : " (API key kosong)"}
          </span>
          <button type="button" className="ghost-btn" onClick={() => void handleLogout()}>
            Keluar admin
          </button>
          <Link className="room-back-link" href="/">
            ← Ke chat room
          </Link>
        </div>
      </header>

      <section className="admin-warning" role="alert">
        <strong>Konfigurasi AI, baca dulu:</strong>
        <ul>
          <li>
            API key tersimpan di <strong>Supabase</strong> (cs_ai_accounts), bukan di browser.
            Pengguna biasa tidak bisa membacanya; AI dipanggil server route /api/ai.
          </li>
          <li>
            Server butuh env <strong>SUPABASE_SERVICE_ROLE_KEY</strong> di Vercel
            (Settings, Environment Variables, tanpa awalan NEXT_PUBLIC_), lalu redeploy.
            Tanpa itu AI belum bisa menjawab walau key sudah diisi di sini.
          </li>
          <li>
            Muse/Meta AI tidak menyediakan API key publik untuk ditempel. Pakai API key
            penyedia kompatibel OpenAI (Groq/Gemini/OpenRouter/OpenAI), nama AI bebas
            mis. Muse, lalu pengguna men-tag @muse atau @ai di room.
          </li>
          <li>
            Statistik token di halaman ini hanya terlihat di sini, tidak ditampilkan ke pengguna
            room biasa. Angka token berasal dari respons penyedia; bila penyedia tidak
            mengembalikan data usage, panggilan tetap dihitung tanpa token.
          </li>
          <li>Jangan bagikan API key atau service role key ke siapa pun.</li>
        </ul>
      </section>

      {status ? (
        <div className="center-popup-backdrop" onClick={() => setStatus("")}>
          <div className="center-popup" role="status" onClick={(event) => event.stopPropagation()}>
            <p>{status}</p>
            <button type="button" className="primary-btn" onClick={() => setStatus("")}>Oke</button>
          </div>
        </div>
      ) : null}

      <nav className="admin-nav" aria-label="Bagian admin">
        <a href="#aturan">Aturan web</a>
        <a href="#data">Kendali data</a>
        <a href="#pesan">Tabel pesan</a>
        <a href="#foto">Tabel foto</a>
        <a href="#ai">Akun AI</a>
        <a href="#admin-baru">Admin lain</a>
      </nav>

      <section id="aturan" className="room-join card admin-wide admin-section">
        <h2>Aturan web</h2>
        <p className="hint">
          Berlaku untuk semua pengguna
          {isSupabaseConfigured() ? " dan tersimpan di Supabase." : " di browser ini (demo lokal)."}
        </p>
        <form onSubmit={handleSaveSettings} className="room-join-form">
          <label>
            Pesan terhapus setelah (jam)
            <input
              type="number"
              min={1}
              max={720}
              value={settings.messageTtlHours}
              onChange={(event) =>
                setSettings((prev) => ({
                  ...prev,
                  messageTtlHours: Number(event.target.value) || 12,
                }))
              }
            />
            <span className="hint">
              Bawaan 12 jam. Contoh: 24 = 1 hari, 168 = 1 minggu. Pembersihan jalan saat
              room dibuka pengguna.
            </span>
          </label>
          <div className="admin-settings-grid">
            {toggle("anonymousEnabled", "Chat anonymous dibuka", "Matikan untuk menutup pencarian pasangan anonymous.")}
            {toggle("anonAllowDelete", "Hapus pesan di anonymous", "Pengguna bisa menghapus pesan sendiri untuk semua orang.")}
            {toggle("anonAllowRecall", "Tarik pesan di anonymous", "Pengguna bisa menarik pesan sendiri, isinya diganti tanda ditarik.")}
            {toggle(
              "anonStayAfterPartnerLeaves",
              "Pasangan keluar, chat tidak otomatis keluar",
              "Pengguna bisa tetap membaca ulang chat dan mencari pasangan dari dalam room.",
            )}
            {toggle(
              "anonHistoryForAccounts",
              "Riwayat anonymous untuk akun login",
              "Akun berprofil bisa membuka lagi chat anonymous lama. Tamu tanpa akun: keluar = hilang.",
            )}
            {toggle("photoSharingEnabled", "Kirim foto", "Izinkan berbagi foto di chat.")}
            {toggle(
              "photoViewOnceEnabled",
              "Foto sekali lihat",
              "Pilihan foto yang dihapus dari database setelah penerima membukanya.",
            )}
            {toggle("voiceEnabled", "Pesan suara", "Izinkan rekam dan kirim pesan suara.")}
            {toggle("groupAllowDelete", "Hapus pesan di room grup", "Pengguna bisa menghapus pesan sendiri di room grup untuk semua orang.")}
            {toggle("groupAllowRecall", "Tarik pesan di room grup", "Pengguna bisa menarik pesan sendiri di room grup.")}
          </div>
          <label>
            Username admin terverifikasi (centang biru)
            <textarea
              value={settings.verifiedUsernames.join(", ")}
              onChange={(event) =>
                setSettings((prev) => ({
                  ...prev,
                  verifiedUsernames: event.target.value
                    .split(/[\s,]+/)
                    .map((item) => item.replace(/^@+/, "").toLowerCase())
                    .filter(Boolean),
                }))
              }
              placeholder="mis. sgtadwii, admin"
              rows={2}
            />
            <span className="hint">
              Pisahkan dengan koma. Username ini tampil dengan centang biru di room
              Diskusi Bersama Admin, room lain, dan daftar online. Pastikan username
              profilnya sama persis.
            </span>
          </label>
          <label>
            Pengumuman di halaman awal (boleh kosong)
            <input
              value={settings.announcement}
              onChange={(event) =>
                setSettings((prev) => ({ ...prev, announcement: event.target.value }))
              }
              placeholder="mis. Selamat datang di Muse Chat"
              maxLength={200}
            />
          </label>
          <button type="submit" className="primary-btn room-join-btn" disabled={settingsBusy}>
            {settingsBusy ? "Menyimpan aturan..." : "Simpan aturan web"}
          </button>
        </form>
      </section>


      <section id="data" className="room-join card admin-wide admin-section">
        <h2>Kendali data</h2>
        <p className="hint">
          Pengguna aktif, list username, dan daftar room. Hapus data di sini
          permanen dan selalu minta konfirmasi. Chat pribadi terenkripsi
          end-to-end tidak bisa dibaca admin, isinya hanya ciphertext di
          database; room grup dan anonymous bisa dimoderasi dari sini.
        </p>
        <div className="admin-data-actions">
          <button type="button" className="ghost-btn" disabled={dataBusy} onClick={() => void loadOverview()}>
            {dataBusy ? "Memuat..." : "↻ Muat ulang data"}
          </button>
          <button
            type="button"
            className="ghost-btn"
            disabled={dataBusy}
            onClick={() =>
              void runDataAction(
                `Bersihkan pesan lebih tua dari ${settings.messageTtlHours} jam di semua room?`,
                async () =>
                  `${await adminCleanupMessages(settings.messageTtlHours)} pesan lama dibersihkan.`,
              )
            }
          >
            🧹 Bersihkan pesan lama
          </button>
          <button
            type="button"
            className="ghost-btn danger-btn"
            disabled={dataBusy}
            onClick={() =>
              void runDataAction(
                "Hapus SEMUA riwayat chat anonymous dari database? Tindakan ini tidak bisa dibatalkan.",
                async () =>
                  `${await adminDeleteAnonHistory("")} pesan anonymous dihapus.`,
              )
            }
          >
            🗑 Hapus semua riwayat anonymous
          </button>
        </div>
        {overview ? (
          <>
            <div className="admin-stats-row">
              <span>👤 {overview.stats.profile_count} pengguna</span>
              <span>💬 {overview.stats.room_count} room</span>
              <span>✉️ {overview.stats.message_count} pesan</span>
              <span>🎭 {overview.stats.anon_message_count} pesan anonymous</span>
              <span>🎭 {overview.stats.anon_room_count} room anonymous</span>
            </div>

            <h3>Pengguna & username</h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Username</th><th>Nama</th><th>Negara</th><th>Status</th>
                    <th>Pesan</th><th>Terakhir aktif</th><th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.profiles.map((profile) => {
                    const active =
                      profile.last_seen_at &&
                      Date.now() - new Date(profile.last_seen_at).getTime() < 5 * 60 * 1000;
                    return (
                      <tr key={profile.username}>
                        <td>
                          @{profile.username}
                          {settings.verifiedUsernames.includes(profile.username) ? (
                            <span className="verified-badge" title="Admin terverifikasi">✓</span>
                          ) : null}
                        </td>
                        <td>{profile.display_name || "-"}</td>
                        <td>{profile.country_code}</td>
                        <td>{active ? "🟢 aktif" : "⚪ tidak aktif"}</td>
                        <td>{profile.message_count}</td>
                        <td>
                          {profile.last_seen_at
                            ? new Date(profile.last_seen_at).toLocaleString("id-ID")
                            : "-"}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="ghost-btn mini-btn"
                            disabled={dataBusy}
                            onClick={() =>
                              void runDataAction(
                                `Hapus riwayat anonymous milik @${profile.username}?`,
                                async () =>
                                  `${await adminDeleteAnonHistory(profile.username)} pesan anonymous @${profile.username} dihapus.`,
                              )
                            }
                          >
                            Hapus riwayat anon
                          </button>{" "}
                          <button
                            type="button"
                            className="ghost-btn mini-btn danger-btn"
                            disabled={dataBusy}
                            onClick={() =>
                              void runDataAction(
                                `Hapus pengguna @${profile.username} beserta pesan yang memakai username itu? Tidak bisa dibatalkan.`,
                                async () => {
                                  await adminDeleteProfile(profile.username);
                                  return `Pengguna @${profile.username} dihapus.`;
                                },
                              )
                            }
                          >
                            Hapus pengguna
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <h3>Daftar room</h3>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Kode</th><th>Nama</th><th>Kunci</th><th>Pesan</th>
                    <th>Pesan terakhir</th><th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.rooms.map((room) => (
                    <tr key={room.code}>
                      <td>{room.code}</td>
                      <td>{room.name || "-"}</td>
                      <td>{room.locked ? "🔒" : "-"}</td>
                      <td>{room.message_count}</td>
                      <td>
                        {room.last_message_at
                          ? new Date(room.last_message_at).toLocaleString("id-ID")
                          : "-"}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ghost-btn mini-btn danger-btn"
                          disabled={dataBusy}
                          onClick={() =>
                            void runDataAction(
                              `Hapus room ${room.code} beserta ${room.message_count} pesannya? Tidak bisa dibatalkan.`,
                              async () => {
                                await adminDeleteRoom(room.code);
                                return `Room ${room.code} dihapus.`;
                              },
                            )
                          }
                        >
                          Hapus room
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {overview.anonQueue.length > 0 ? (
              <>
                <h3>Antrean anonymous sekarang</h3>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr><th>Username</th><th>Negara</th><th>Status</th><th>Room</th><th>Diperbarui</th></tr>
                    </thead>
                    <tbody>
                      {overview.anonQueue.map((entry, index) => (
                        <tr key={`${entry.room_code}-${index}`}>
                          <td>{entry.username ? `@${entry.username}` : "(tamu)"}</td>
                          <td>{entry.country_code}</td>
                          <td>{entry.status}</td>
                          <td>{entry.room_code || "-"}</td>
                          <td>{new Date(entry.updated_at).toLocaleString("id-ID")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <p className="hint">
            {dataBusy
              ? "Memuat data..."
              : "Data belum dimuat. Bila gagal, jalankan ulang supabase/schema.sql terbaru."}
          </p>
        )}
      </section>

      <section id="pesan" className="room-join card admin-wide admin-section">
        <h2>Tabel pesan (cs_room_messages)</h2>
        <p className="hint">Riwayat chat grup, anonymous, dan chat pribadi. Filter per kategori atau kode room. Isi chat pribadi terenkripsi tampil sebagai ciphertext, admin tidak bisa membacanya.</p>
        <div className="admin-filters">
          <select value={msgCategory} onChange={(e) => setMsgCategory(e.target.value)} aria-label="Kategori pesan">
            <option value="all">Semua</option><option value="room">Room grup</option>
            <option value="anon">Anonymous</option><option value="dm">Chat pribadi</option>
          </select>
          <input value={msgRoom} onChange={(e) => setMsgRoom(e.target.value)} placeholder="Kode room, mis. DISKUSI-ADMIN" />
          <button type="button" className="ghost-btn" disabled={tablesBusy} onClick={() => void loadAdminTables()}>
            {tablesBusy ? "Memuat..." : "Tampilkan"}
          </button>
        </div>
        <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Waktu</th><th>Room</th><th>Jenis</th><th>Pengirim</th><th>Isi</th><th>Aksi</th></tr></thead>
          <tbody>
            {adminMessages.map((m) => (
              <tr key={m.id}>
                <td>{new Date(m.created_at).toLocaleString("id-ID")}</td>
                <td>{m.room_code}</td><td>{m.category}/{m.kind}</td>
                <td>{m.sender_name}{m.sender_username ? ` @${m.sender_username}` : ""}</td>
                <td>{m.recalled ? "🚫 Ditarik" : m.category === "dm" ? "🔐 Terenkripsi" : m.body}
                  {m.reply_to_sender ? <><br /><small>↩ {m.reply_to_sender}: {m.reply_to_body}</small></> : null}
                  {m.has_image ? " 📷" : ""}{m.has_audio ? " 🎤" : ""}</td>
                <td><button type="button" className="ghost-btn mini-btn danger-btn" disabled={tablesBusy}
                  onClick={() => void runDataAction("Hapus pesan ini permanen?", async () => { await adminDeleteMessage(m.id); await loadAdminTables(); return "Pesan dihapus."; })}>
                  Hapus</button></td>
              </tr>
            ))}
            {adminMessages.length === 0 ? <tr><td colSpan={6}>Belum ada pesan pada filter ini.</td></tr> : null}
          </tbody>
        </table></div>
      </section>

      <section id="foto" className="room-join card admin-wide admin-section">
        <h2>Tabel foto grup & anonymous</h2>
        <p className="hint">Foto sekali lihat yang sudah dilihat datanya sudah dihapus dari database, jadi pratinjaunya kosong dan statusnya tampil apa adanya.</p>
        <div className="admin-filters">
          <select value={photoCategory} onChange={(e) => setPhotoCategory(e.target.value)} aria-label="Kategori foto">
            <option value="all">Semua</option><option value="room">Room grup</option><option value="anon">Anonymous</option>
          </select>
          <button type="button" className="ghost-btn" disabled={tablesBusy} onClick={() => void loadAdminTables()}>
            {tablesBusy ? "Memuat..." : "Tampilkan"}
          </button>
        </div>
        <div className="admin-photo-grid">
          {adminPhotos.map((photo) => (
            <article key={photo.id} className="admin-photo-card">
              {photo.image_data ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo.image_data} alt="Foto chat" loading="lazy" onClick={() => window.open(photo.image_data || "", "_blank")} />
              ) : <p className="hint">👁 Sekali lihat, sudah dilihat{photo.viewed_at ? ` ${new Date(photo.viewed_at).toLocaleString("id-ID")}` : ""}, data foto terhapus.</p>}
              <span>{photo.category} • {photo.room_code}</span>
              <span>{photo.sender_name}{photo.sender_username ? ` @${photo.sender_username}` : ""}</span>
              <span>{new Date(photo.created_at).toLocaleString("id-ID")}{photo.view_once ? " • sekali lihat" : ""}</span>
              <button type="button" className="ghost-btn mini-btn danger-btn" disabled={tablesBusy}
                onClick={() => void runDataAction("Hapus foto/pesan ini permanen?", async () => { await adminDeleteMessage(photo.id); await loadAdminTables(); return "Foto dihapus."; })}>
                Hapus</button>
            </article>
          ))}
          {adminPhotos.length === 0 ? <p className="hint">Belum ada foto pada filter ini.</p> : null}
        </div>
      </section>

      <section id="admin-baru" className="room-join card admin-wide admin-section">
        <h2>Buat akun admin lain</h2>
        <form onSubmit={handleCreateAnotherAdmin} className="room-join-form">
          <label>
            Username admin baru
            <input
              value={newAdminUsername}
              onChange={(event) => setNewAdminUsername(event.target.value)}
              placeholder="mis. admin2"
              maxLength={32}
            />
          </label>
          <label>
            Kata sandi admin baru
            <input
              type="password"
              value={newAdminPassword}
              onChange={(event) => setNewAdminPassword(event.target.value)}
              placeholder="Minimal 6 karakter"
              autoComplete="new-password"
              maxLength={128}
            />
          </label>
          <button type="submit" className="primary-btn" disabled={authBusy}>
            Buat akun admin
          </button>
        </form>
      </section>

      <section id="ai" className="room-join card admin-wide admin-section">
        <h2>Akun AI di Supabase ({state.accounts.length})</h2>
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
              persist({ ...state, usage: {} }, "Statistik token semua akun direset di Supabase.");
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
            Simpan akun ini ke Supabase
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
