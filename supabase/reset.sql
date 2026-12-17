-- RESET TOTAL skema Muse Chat Room
-- Peringatan: semua tabel cs_* dihapus beserta datanya, lalu dibuat ulang dari nol.
-- Jalankan di Supabase Dashboard > SQL Editor.

drop table if exists public.cs_office_meeting_notes cascade;
drop table if exists public.cs_office cascade;
drop table if exists public.cs_ai_accounts cascade;
drop table if exists public.cs_admin_sessions cascade;
drop table if exists public.cs_admins cascade;
drop table if exists public.cs_settings cascade;
drop table if exists public.cs_anon_queue cascade;
drop table if exists public.cs_profiles cascade;
drop table if exists public.cs_room_messages cascade;
drop table if exists public.cs_rooms cascade;
drop table if exists public.cs_conversations cascade;
drop table if exists public.cs_sessions cascade;
drop table if exists public.cs_leaderboard cascade;

-- Skema Supabase untuk Muse Chat Room
-- Jalankan di Supabase Dashboard > SQL Editor.
-- Tabel yang dipakai aplikasi sekarang: cs_rooms dan cs_room_messages.
-- Tabel cs_leaderboard, cs_sessions, cs_conversations adalah peninggalan
-- simulasi customer service lama dan sudah tidak dipakai aplikasi;
-- dibiarkan di sini agar data lama tidak hilang, boleh dihapus manual.

create extension if not exists "pgcrypto";

-- Papan skor pemain
create table if not exists public.cs_leaderboard (
  id uuid primary key default gen_random_uuid(),
  player_name text not null default 'CS Muse',
  score integer not null default 0,
  reputation integer not null default 100,
  cash bigint not null default 0,
  day integer not null default 1,
  created_at timestamptz not null default now()
);

-- Riwayat sesi permainan (opsional, untuk pengembangan berikutnya)
create table if not exists public.cs_sessions (
  id uuid primary key default gen_random_uuid(),
  player_name text not null default 'CS Muse',
  day integer not null default 1,
  cash bigint not null default 5000000,
  reputation integer not null default 92,
  score integer not null default 0,
  resolved_count integer not null default 0,
  state jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Riwayat percakapan pelanggan (opsional)
create table if not exists public.cs_conversations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.cs_sessions (id) on delete cascade,
  customer_name text not null,
  channel text not null,
  topic text not null,
  satisfaction integer not null default 50,
  status text not null default 'active',
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.cs_leaderboard enable row level security;
alter table public.cs_sessions enable row level security;
alter table public.cs_conversations enable row level security;

-- Kebijakan publik sederhana untuk demo/game.
-- Untuk produksi, persempit dengan autentikasi Supabase Auth.
drop policy if exists "leaderboard read" on public.cs_leaderboard;
create policy "leaderboard read" on public.cs_leaderboard
  for select using (true);

drop policy if exists "leaderboard insert" on public.cs_leaderboard;
create policy "leaderboard insert" on public.cs_leaderboard
  for insert with check (true);

drop policy if exists "sessions all" on public.cs_sessions;
create policy "sessions all" on public.cs_sessions
  for all using (true) with check (true);

drop policy if exists "conversations all" on public.cs_conversations;
create policy "conversations all" on public.cs_conversations
  for all using (true) with check (true);

create index if not exists cs_leaderboard_score_idx
  on public.cs_leaderboard (score desc);

-- ============================================================
-- Room Chat: akun 1 chat dengan akun 2 dalam 1 web
-- Jalankan bagian ini juga di Supabase Dashboard > SQL Editor
-- bila project Supabase sudah dibuat sebelum fitur room chat ada.
-- ============================================================

create table if not exists public.cs_rooms (
  code text primary key,
  name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.cs_room_messages (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.cs_rooms (code) on delete cascade,
  sender_name text not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

alter table public.cs_rooms enable row level security;
alter table public.cs_room_messages enable row level security;

drop policy if exists "rooms read" on public.cs_rooms;
create policy "rooms read" on public.cs_rooms
  for select using (true);

drop policy if exists "rooms insert" on public.cs_rooms;
create policy "rooms insert" on public.cs_rooms
  for insert with check (true);

drop policy if exists "rooms update" on public.cs_rooms;
create policy "rooms update" on public.cs_rooms
  for update using (true) with check (true);

drop policy if exists "room messages read" on public.cs_room_messages;
create policy "room messages read" on public.cs_room_messages
  for select using (true);

drop policy if exists "room messages insert" on public.cs_room_messages;
create policy "room messages insert" on public.cs_room_messages
  for insert with check (true);

create index if not exists cs_room_messages_room_created_idx
  on public.cs_room_messages (room_code, created_at);

-- Aktifkan Supabase Realtime untuk pesan room chat (aman dijalankan ulang).
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'cs_room_messages'
  ) then
    alter publication supabase_realtime add table public.cs_room_messages;
  end if;
end
$$;

-- Izin akses untuk publishable/anon key dari frontend.
-- Tanpa grant ini muncul error "permission denied for table ...".
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.cs_rooms to anon, authenticated;
grant select, insert on public.cs_room_messages to anon, authenticated;
grant select, insert on public.cs_leaderboard to anon, authenticated;
grant select, insert, update, delete on public.cs_sessions to anon, authenticated;
grant select, insert, update, delete on public.cs_conversations to anon, authenticated;

-- ============================================================
-- Fitur lanjutan chat room (WAJIB jalankan ulang file ini di
-- Supabase SQL Editor agar fitur baru tidak error):
-- profil username + foto, centang dibaca, reaksi emoji, pesan
-- suara, chat anonymous acak, chat pribadi @username, dan
-- pembersihan pesan lebih tua dari 12 jam dari sisi klien.
-- ============================================================

-- Profil pengguna sederhana (username unik + foto profil kecil).
-- Catatan: tanpa Supabase Auth, ini klaim username demo, bukan akun aman.
create table if not exists public.cs_profiles (
  username text primary key check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null default '',
  avatar_data text not null default '' check (char_length(avatar_data) <= 90000),
  country_code text not null default 'XX' check (char_length(country_code) = 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Kolom tambahan pesan: username pengirim, jenis pesan, suara,
-- reaksi emoji, dan daftar pembaca (centang dibaca + waktu dibaca).
alter table public.cs_room_messages
  add column if not exists sender_username text not null default '';
alter table public.cs_room_messages
  add column if not exists kind text not null default 'text'
  check (kind in ('text', 'voice'));
alter table public.cs_room_messages
  add column if not exists audio_data text
  check (audio_data is null or char_length(audio_data) <= 950000);
alter table public.cs_room_messages
  add column if not exists audio_duration integer not null default 0
  check (audio_duration between 0 and 120);
alter table public.cs_room_messages
  add column if not exists reactions jsonb not null default '{}'::jsonb;
alter table public.cs_room_messages
  add column if not exists read_by jsonb not null default '[]'::jsonb;

-- Antrean pencocokan chat anonymous acak.
create table if not exists public.cs_anon_queue (
  session_id text primary key,
  username text not null default '',
  country_code text not null default 'XX' check (char_length(country_code) = 2),
  status text not null default 'waiting' check (status in ('waiting', 'matched')),
  partner_session text,
  partner_country text not null default 'XX',
  room_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cs_anon_queue_waiting_idx
  on public.cs_anon_queue (status, created_at);
create index if not exists cs_room_messages_created_idx
  on public.cs_room_messages (created_at);

alter table public.cs_profiles enable row level security;
alter table public.cs_anon_queue enable row level security;

drop policy if exists "profiles read" on public.cs_profiles;
create policy "profiles read" on public.cs_profiles
  for select using (true);
drop policy if exists "profiles insert" on public.cs_profiles;
create policy "profiles insert" on public.cs_profiles
  for insert with check (true);
drop policy if exists "profiles update" on public.cs_profiles;
create policy "profiles update" on public.cs_profiles
  for update using (true) with check (true);

drop policy if exists "anon queue all" on public.cs_anon_queue;
create policy "anon queue all" on public.cs_anon_queue
  for all using (true) with check (true);

-- Pesan kini boleh diperbarui (reaksi + tanda dibaca) dan dihapus
-- (pembersihan otomatis pesan lebih tua dari 12 jam dari klien).
drop policy if exists "room messages update" on public.cs_room_messages;
create policy "room messages update" on public.cs_room_messages
  for update using (true) with check (true);
drop policy if exists "room messages delete" on public.cs_room_messages;
create policy "room messages delete" on public.cs_room_messages
  for delete using (true);
drop policy if exists "rooms delete" on public.cs_rooms;
create policy "rooms delete" on public.cs_rooms
  for delete using (true);

-- Realtime untuk antrean anonymous dan profil (aman dijalankan ulang).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'cs_anon_queue'
  ) then
    alter publication supabase_realtime add table public.cs_anon_queue;
  end if;
end
$$;

-- Izin akses publishable/anon key untuk tabel/kolom baru.
grant select, insert, update on public.cs_profiles to anon, authenticated;
grant select, insert, update, delete on public.cs_anon_queue to anon, authenticated;
grant select, insert, update, delete on public.cs_room_messages to anon, authenticated;
grant select, insert, update, delete on public.cs_rooms to anon, authenticated;

-- Opsional, pembersihan 12 jam yang sesungguhnya di server:
-- aktifkan ekstensi pg_cron di Supabase (Database > Extensions),
-- lalu jalankan perintah berikut sekali. Tanpa ini, pembersihan
-- dilakukan klien setiap ada pengguna membuka room.
-- select cron.schedule(
--   'hapus-pesan-lebih-12-jam',
--   '*/30 * * * *',
--   $$delete from public.cs_room_messages
--     where created_at < now() - interval '12 hours'$$
-- );

-- ============================================================
-- Kunci room + share foto (WAJIB jalankan ulang file ini di
-- Supabase SQL Editor agar fitur baru tidak error).
--
-- Kunci room: kata sandi TIDAK disimpan mentah. Klien menghitung
-- hash SHA-256(salt + kata sandi); yang disimpan hanya hash+salt.
-- Kolom password_hash sengaja tidak bisa dibaca peran anon:
-- verifikasi dan ganti kunci lewat fungsi server di bawah.
-- Batas jujur: ini penghalang masuk lewat aplikasi, bukan
-- enkripsi end-to-end. Orang yang tahu kode room tetap bisa
-- mencoba menebak kata sandi lewat fungsi verifikasi, jadi pakai
-- kata sandi yang tidak gampang ditebak.
-- ============================================================

alter table public.cs_rooms
  add column if not exists password_hash text;
alter table public.cs_rooms
  add column if not exists password_salt text;

-- Foto: JPEG terkompres di klien, disimpan sebagai data URL di
-- baris pesan (sama seperti suara), ikut dibersihkan 12 jam.
alter table public.cs_room_messages
  add column if not exists image_data text
  check (image_data is null or char_length(image_data) <= 950000);
alter table public.cs_room_messages
  drop constraint if exists cs_room_messages_kind_check;
alter table public.cs_room_messages
  add constraint cs_room_messages_kind_check
  check (kind in ('text', 'voice', 'photo'));

-- Verifikasi kata sandi room di server; hash tidak pernah keluar.
create or replace function public.cs_verify_room_password(p_code text, p_hash text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.cs_rooms
    where code = p_code and password_hash is not null and password_hash = p_hash
  );
$$;

-- Pasang / ganti / hapus kunci. Bila room sudah terkunci, hash
-- kata sandi saat ini wajib cocok. p_new_hash null = hapus kunci.
create or replace function public.cs_set_room_lock(
  p_code text,
  p_current_hash text,
  p_new_hash text,
  p_new_salt text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hash text;
begin
  select password_hash into v_hash from public.cs_rooms where code = p_code;
  if not found then
    return false;
  end if;
  if v_hash is not null and (p_current_hash is null or p_current_hash <> v_hash) then
    return false;
  end if;
  update public.cs_rooms
  set password_hash = p_new_hash, password_salt = p_new_salt
  where code = p_code;
  return true;
end;
$$;

revoke all on function public.cs_verify_room_password(text, text) from public;
revoke all on function public.cs_set_room_lock(text, text, text, text) from public;
grant execute on function public.cs_verify_room_password(text, text) to anon, authenticated;
grant execute on function public.cs_set_room_lock(text, text, text, text) to anon, authenticated;

-- Batasi kolom cs_rooms yang bisa diakses anon: password_hash
-- tidak termasuk, jadi hash tidak bisa dibaca dari frontend.
revoke select, insert, update on public.cs_rooms from anon, authenticated;
grant select (code, name, created_at, password_salt) on public.cs_rooms to anon, authenticated;
grant insert (code, name, created_at, password_hash, password_salt) on public.cs_rooms to anon, authenticated;
grant update (name) on public.cs_rooms to anon, authenticated;

-- Identitas sesi tab/browser pengirim: penentu bubble kanan (kita)
-- dan kiri (lawan), karena di anonymous kedua pihak sama-sama
-- bernama "Orang Asing". Grant tabel yang sudah ada mencakup
-- kolom baru ini; policy RLS pesan tidak berubah.
alter table public.cs_room_messages
  add column if not exists sender_session text not null default '';

-- ============================================================
-- Admin login + aturan web + foto sekali lihat + tarik pesan
-- (WAJIB jalankan ulang file ini di Supabase SQL Editor).
--
-- Akun admin: kata sandi hanya hash SHA-256(salt + kata sandi),
-- sesi hanya hash token. Tabel admin tidak bisa dibaca/ditulis
-- langsung oleh anon; semua lewat fungsi security definer.
-- Akun admin PERTAMA boleh dibuat siapa saja (bootstrap), akun
-- berikutnya hanya oleh admin yang sedang login.
-- Batas jujur: ini bukan Supabase Auth. Tidak ada verifikasi
-- email, reset kata sandi, atau pembatasan percobaan login.
-- ============================================================

create table if not exists public.cs_admins (
  username text primary key check (username ~ '^[a-z0-9_]{3,32}$'),
  password_hash text not null,
  password_salt text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.cs_admin_sessions (
  token_hash text primary key,
  username text not null references public.cs_admins (username) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

-- Aturan web yang diatur admin, berlaku untuk semua pengguna.
create table if not exists public.cs_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.cs_settings (key, value)
values ('global', '{}'::jsonb)
on conflict (key) do nothing;

-- Foto sekali lihat + pesan ditarik.
alter table public.cs_room_messages
  add column if not exists view_once boolean not null default false;
alter table public.cs_room_messages
  add column if not exists viewed_at timestamptz;
alter table public.cs_room_messages
  add column if not exists recalled boolean not null default false;

alter table public.cs_admins enable row level security;
alter table public.cs_admin_sessions enable row level security;
alter table public.cs_settings enable row level security;

-- Aturan boleh dibaca semua pengguna; menulis hanya lewat RPC admin.
drop policy if exists "settings read" on public.cs_settings;
create policy "settings read" on public.cs_settings
  for select using (true);

revoke all on public.cs_admins from anon, authenticated;
revoke all on public.cs_admin_sessions from anon, authenticated;
revoke insert, update, delete on public.cs_settings from anon, authenticated;
grant select on public.cs_settings to anon, authenticated;

create or replace function public.cs_admin_exists()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (select 1 from public.cs_admins);
$$;

create or replace function public.cs_admin_salt(p_username text)
returns text
language sql
security definer
set search_path = public
as $$
  select password_salt from public.cs_admins where username = p_username;
$$;

create or replace function public.cs_admin_verify(p_token_hash text)
returns text
language sql
security definer
set search_path = public
as $$
  select username from public.cs_admin_sessions
  where token_hash = p_token_hash and expires_at > now();
$$;

create or replace function public.cs_admin_register(
  p_username text,
  p_hash text,
  p_salt text,
  p_session_token_hash text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Bootstrap: admin pertama bebas dibuat. Setelah itu wajib sesi admin.
  if exists (select 1 from public.cs_admins)
     and public.cs_admin_verify(coalesce(p_session_token_hash, '')) is null then
    return false;
  end if;
  insert into public.cs_admins (username, password_hash, password_salt)
  values (p_username, p_hash, p_salt)
  on conflict (username) do nothing;
  return found;
end;
$$;

create or replace function public.cs_admin_login(
  p_username text,
  p_hash text,
  p_token_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.cs_admins
    where username = p_username and password_hash = p_hash
  ) then
    return false;
  end if;
  delete from public.cs_admin_sessions where expires_at <= now();
  insert into public.cs_admin_sessions (token_hash, username, expires_at)
  values (p_token_hash, p_username, now() + interval '7 days')
  on conflict (token_hash) do update
    set username = excluded.username, expires_at = excluded.expires_at;
  return true;
end;
$$;

create or replace function public.cs_admin_logout(p_token_hash text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.cs_admin_sessions where token_hash = p_token_hash;
$$;

create or replace function public.cs_update_settings(
  p_token_hash text,
  p_value jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return false;
  end if;
  insert into public.cs_settings (key, value, updated_at)
  values ('global', coalesce(p_value, '{}'::jsonb), now())
  on conflict (key) do update
    set value = excluded.value, updated_at = now();
  return true;
end;
$$;

revoke all on function public.cs_admin_exists() from public;
revoke all on function public.cs_admin_salt(text) from public;
revoke all on function public.cs_admin_verify(text) from public;
revoke all on function public.cs_admin_register(text, text, text, text) from public;
revoke all on function public.cs_admin_login(text, text, text) from public;
revoke all on function public.cs_admin_logout(text) from public;
revoke all on function public.cs_update_settings(text, jsonb) from public;
grant execute on function public.cs_admin_exists() to anon, authenticated;
grant execute on function public.cs_admin_salt(text) to anon, authenticated;
grant execute on function public.cs_admin_verify(text) to anon, authenticated;
grant execute on function public.cs_admin_register(text, text, text, text) to anon, authenticated;
grant execute on function public.cs_admin_login(text, text, text) to anon, authenticated;
grant execute on function public.cs_admin_logout(text) to anon, authenticated;
grant execute on function public.cs_update_settings(text, jsonb) to anon, authenticated;

-- Realtime aturan: perubahan admin langsung berlaku ke pengguna online.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'cs_settings'
  ) then
    alter publication supabase_realtime add table public.cs_settings;
  end if;
end
$$;

-- ============================================================
-- Diskusi Bersama Admin + centang biru + kendali data admin +
-- enkripsi end-to-end chat pribadi
-- (WAJIB jalankan ulang file ini di Supabase SQL Editor).
--
-- Room bawaan DISKUSI-ADMIN dibuat otomatis saat pertama diketuk.
-- Centang biru diatur admin lewat cs_settings.verifiedUsernames.
-- Kendali data hanya lewat RPC security definer dengan sesi admin.
--
-- Enkripsi: chat pribadi dienkripsi di browser peserta (ECDH
-- P-256 + AES-GCM, kunci privat hanya di browser). Database dan
-- admin hanya melihat ciphertext; admin TIDAK bisa membaca chat
-- pribadi terenkripsi. Room grup dan anonymous tidak terenkripsi
-- end-to-end agar admin bisa memoderasi. Tidak ada pintu belakang.
-- ============================================================

alter table public.cs_profiles
  add column if not exists public_key text
  check (public_key is null or char_length(public_key) <= 2000);
alter table public.cs_profiles
  add column if not exists last_seen_at timestamptz;

-- Ciphertext lebih panjang dari teks biasa: longgarkan batas kolom.
alter table public.cs_room_messages
  drop constraint if exists cs_room_messages_body_check;
alter table public.cs_room_messages
  add constraint cs_room_messages_body_check
  check (char_length(body) between 1 and 4000);
alter table public.cs_room_messages
  drop constraint if exists cs_room_messages_audio_data_check;
alter table public.cs_room_messages
  add constraint cs_room_messages_audio_data_check
  check (audio_data is null or char_length(audio_data) <= 1400000);
alter table public.cs_room_messages
  drop constraint if exists cs_room_messages_image_data_check;
alter table public.cs_room_messages
  add constraint cs_room_messages_image_data_check
  check (image_data is null or char_length(image_data) <= 1400000);

grant select, insert, update on public.cs_profiles to anon, authenticated;

-- Ringkasan data untuk halaman admin: pengguna, room, antrean
-- anonymous, dan statistik. Wajib sesi admin yang sah.
create or replace function public.cs_admin_overview(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return null;
  end if;
  return jsonb_build_object(
    'profiles', coalesce((
      select jsonb_agg(row_to_json(p) order by p.last_seen_at desc nulls last)
      from (
        select pr.username, pr.display_name, pr.country_code,
               (pr.avatar_data <> '') as has_avatar,
               (pr.public_key is not null and pr.public_key <> '') as has_public_key,
               pr.created_at, pr.updated_at, pr.last_seen_at,
               (select count(*) from public.cs_room_messages m
                 where m.sender_username = pr.username) as message_count
        from public.cs_profiles pr
        order by pr.last_seen_at desc nulls last
        limit 200
      ) p
    ), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(row_to_json(r) order by r.last_message_at desc nulls last)
      from (
        select rm.code, rm.name,
               (rm.password_hash is not null) as locked,
               rm.created_at,
               (select count(*) from public.cs_room_messages m
                 where m.room_code = rm.code) as message_count,
               (select max(m.created_at) from public.cs_room_messages m
                 where m.room_code = rm.code) as last_message_at
        from public.cs_rooms rm
        order by last_message_at desc nulls last
        limit 200
      ) r
    ), '[]'::jsonb),
    'anonQueue', coalesce((
      select jsonb_agg(row_to_json(q) order by q.updated_at desc)
      from (
        select username, country_code, status, room_code, updated_at
        from public.cs_anon_queue
        order by updated_at desc
        limit 100
      ) q
    ), '[]'::jsonb),
    'stats', jsonb_build_object(
      'profile_count', (select count(*) from public.cs_profiles),
      'room_count', (select count(*) from public.cs_rooms),
      'message_count', (select count(*) from public.cs_room_messages),
      'anon_message_count', (select count(*) from public.cs_room_messages
                              where room_code like 'ANON-%'),
      'anon_room_count', (select count(*) from public.cs_rooms
                           where code like 'ANON-%')
    )
  );
end;
$$;

create or replace function public.cs_admin_delete_profile(
  p_token_hash text,
  p_username text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return false;
  end if;
  delete from public.cs_room_messages where sender_username = p_username;
  delete from public.cs_anon_queue where username = p_username;
  delete from public.cs_profiles where username = p_username;
  return found;
end;
$$;

create or replace function public.cs_admin_delete_room(
  p_token_hash text,
  p_code text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return false;
  end if;
  delete from public.cs_rooms where code = p_code;
  return found;
end;
$$;

-- Hapus riwayat anonymous. p_username null/kosong = semua.
-- Riwayat milik satu pengguna dikenali dari antrean anonymous-nya
-- (username + room_code), karena pesan anonymous tanpa username.
create or replace function public.cs_admin_delete_anon_history(
  p_token_hash text,
  p_username text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return -1;
  end if;
  if p_username is null or p_username = '' then
    delete from public.cs_room_messages where room_code like 'ANON-%';
    get diagnostics v_count = row_count;
    delete from public.cs_rooms where code like 'ANON-%';
    delete from public.cs_anon_queue where true;
  else
    delete from public.cs_room_messages
    where room_code in (
      select room_code from public.cs_anon_queue
      where username = p_username and room_code is not null
    );
    get diagnostics v_count = row_count;
    delete from public.cs_rooms
    where code in (
      select room_code from public.cs_anon_queue
      where username = p_username and room_code is not null
    );
    delete from public.cs_anon_queue where username = p_username;
  end if;
  return v_count;
end;
$$;

create or replace function public.cs_admin_cleanup_messages(
  p_token_hash text,
  p_ttl_hours integer default 12
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return -1;
  end if;
  delete from public.cs_room_messages
  where created_at < now() - make_interval(hours => greatest(1, least(coalesce(p_ttl_hours, 12), 720)));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.cs_admin_overview(text) from public;
revoke all on function public.cs_admin_delete_profile(text, text) from public;
revoke all on function public.cs_admin_delete_room(text, text) from public;
revoke all on function public.cs_admin_delete_anon_history(text, text) from public;
revoke all on function public.cs_admin_cleanup_messages(text, integer) from public;
grant execute on function public.cs_admin_overview(text) to anon, authenticated;
grant execute on function public.cs_admin_delete_profile(text, text) to anon, authenticated;
grant execute on function public.cs_admin_delete_room(text, text) to anon, authenticated;
grant execute on function public.cs_admin_delete_anon_history(text, text) to anon, authenticated;
grant execute on function public.cs_admin_cleanup_messages(text, integer) to anon, authenticated;

-- ============================================================
-- Reply, tag @username, API AI di Supabase, tabel pesan/foto admin,
-- fondasi bot musik (WAJIB jalankan ulang file ini).
-- API key AI TIDAK bisa dibaca pengguna biasa: tabel cs_ai_accounts
-- tertutup untuk anon, admin mengelolanya lewat RPC sesi admin, dan
-- server membaca akun aktif memakai SUPABASE_SERVICE_ROLE_KEY
-- (env server Vercel, JANGAN beri awalan NEXT_PUBLIC_).
-- ============================================================

alter table public.cs_room_messages add column if not exists reply_to_id uuid;
alter table public.cs_room_messages add column if not exists reply_to_sender text not null default '';
alter table public.cs_room_messages add column if not exists reply_to_body text not null default '';
alter table public.cs_room_messages add column if not exists mentions text[] not null default '{}';

create table if not exists public.cs_ai_accounts (
  id text primary key,
  label text not null default 'Akun AI',
  name text not null default 'Muse AI',
  api_key text not null default '',
  base_url text not null default 'https://api.openai.com/v1',
  model text not null default 'gpt-4o-mini',
  is_active boolean not null default false,
  usage jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.cs_ai_accounts enable row level security;
revoke all on public.cs_ai_accounts from anon, authenticated;
-- Server route /api/ai membaca akun aktif sebagai service_role
-- (kunci sb_secret_... / service_role legacy). Beri grant eksplisit
-- agar tidak bergantung default privileges project.
grant select, insert, update, delete on public.cs_ai_accounts to service_role;

create or replace function public.cs_admin_ai_list(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash,'')) is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',id,'label',label,'name',name,'apiKey',api_key,'baseUrl',base_url,
    'model',model,'isActive',is_active,'usage',usage) order by updated_at)
    from public.cs_ai_accounts),'[]'::jsonb);
end; $$;

create or replace function public.cs_admin_ai_save(p_token_hash text, p_state jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare item jsonb; v_active text := coalesce(p_state->>'activeId','');
begin
  if public.cs_admin_verify(coalesce(p_token_hash,'')) is null then return false; end if;
  -- Satu-satunya akun otomatis aktif, dan activeId yang tidak cocok
  -- dengan akun mana pun diarahkan ke akun pertama ber-API-key.
  if jsonb_array_length(coalesce(p_state->'accounts','[]'::jsonb)) = 1 then
    v_active := coalesce(p_state->'accounts'->0->>'id', v_active);
  elsif not exists (
    select 1 from jsonb_array_elements(coalesce(p_state->'accounts','[]'::jsonb)) a
    where a->>'id' = v_active
  ) then
    select a->>'id' into v_active
    from jsonb_array_elements(coalesce(p_state->'accounts','[]'::jsonb)) a
    where coalesce(a->>'apiKey','') <> '' limit 1;
  end if;
  delete from public.cs_ai_accounts where true;
  for item in select * from jsonb_array_elements(coalesce(p_state->'accounts','[]'::jsonb)) loop
    insert into public.cs_ai_accounts(id,label,name,api_key,base_url,model,is_active,usage,updated_at)
    values (item->>'id', coalesce(nullif(item->>'label',''),'Akun AI'),
      coalesce(nullif(item->>'name',''),'Muse AI'), coalesce(item->>'apiKey',''),
      coalesce(nullif(item->>'baseUrl',''),'https://api.openai.com/v1'),
      coalesce(nullif(item->>'model',''),'gpt-4o-mini'),
      (item->>'id') = v_active,
      coalesce(p_state->'usage'->(item->>'id'),'{}'::jsonb), now())
    on conflict (id) do update set label=excluded.label,name=excluded.name,
      api_key=excluded.api_key,base_url=excluded.base_url,model=excluded.model,
      is_active=excluded.is_active,usage=excluded.usage,updated_at=now();
  end loop;
  return true;
end; $$;

-- Riwayat cs_room_messages untuk admin, filter kategori + room.
-- p_category: all | room | anon | dm. Body DM terenkripsi tetap
-- ciphertext; admin tidak bisa membaca chat pribadi.
create or replace function public.cs_admin_messages(
  p_token_hash text, p_category text default 'all',
  p_room_code text default '', p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash,'')) is null then return null; end if;
  return coalesce((select jsonb_agg(row_to_json(m) order by m.created_at desc) from (
    select id, room_code, sender_name, sender_username, left(body,500) as body,
      coalesce(kind,'text') as kind, view_once, viewed_at, recalled,
      reply_to_sender, left(reply_to_body,200) as reply_to_body, mentions,
      (image_data is not null and image_data <> '') as has_image,
      (audio_data is not null and audio_data <> '') as has_audio,
      audio_duration, created_at,
      case when room_code like 'ANON-%' then 'anon'
           when room_code like 'DM-%' then 'dm' else 'room' end as category
    from public.cs_room_messages
    where (coalesce(p_room_code,'')='' or room_code=p_room_code)
      and (coalesce(p_category,'all')='all'
        or (p_category='anon' and room_code like 'ANON-%')
        or (p_category='dm' and room_code like 'DM-%')
        or (p_category='room' and room_code not like 'ANON-%' and room_code not like 'DM-%'))
    order by created_at desc
    limit greatest(1, least(coalesce(p_limit,200),500))
  ) m),'[]'::jsonb);
end; $$;

-- Tabel foto grup + anonymous untuk admin. Foto sekali lihat yang
-- sudah dilihat: image_data sudah dihapus, status viewed_at tampil.
create or replace function public.cs_admin_photos(
  p_token_hash text, p_category text default 'all', p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash,'')) is null then return null; end if;
  return coalesce((select jsonb_agg(row_to_json(m) order by m.created_at desc) from (
    select id, room_code, sender_name, sender_username, left(body,300) as body,
      view_once, viewed_at, image_data, created_at,
      case when room_code like 'ANON-%' then 'anon'
           when room_code like 'DM-%' then 'dm' else 'room' end as category
    from public.cs_room_messages
    where coalesce(kind,'text')='photo'
      and room_code not like 'DM-%'
      and (coalesce(p_category,'all')='all'
        or (p_category='anon' and room_code like 'ANON-%')
        or (p_category='room' and room_code not like 'ANON-%'))
    order by created_at desc
    limit greatest(1, least(coalesce(p_limit,100),200))
  ) m),'[]'::jsonb);
end; $$;

create or replace function public.cs_admin_delete_message(p_token_hash text, p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash,'')) is null then return false; end if;
  delete from public.cs_room_messages where id=p_id;
  return found;
end; $$;

revoke all on function public.cs_admin_ai_list(text) from public;
revoke all on function public.cs_admin_ai_save(text,jsonb) from public;
revoke all on function public.cs_admin_messages(text,text,text,integer) from public;
revoke all on function public.cs_admin_photos(text,text,integer) from public;
revoke all on function public.cs_admin_delete_message(text,uuid) from public;
grant execute on function public.cs_admin_ai_list(text) to anon, authenticated;
grant execute on function public.cs_admin_ai_save(text,jsonb) to anon, authenticated;
grant execute on function public.cs_admin_messages(text,text,text,integer) to anon, authenticated;
grant execute on function public.cs_admin_photos(text,text,integer) to anon, authenticated;
grant execute on function public.cs_admin_delete_message(text,uuid) to anon, authenticated;

-- Muat ulang cache skema PostgREST agar fungsi/tabel baru
-- langsung dikenali API (tanpa ini RPC bisa PGRST202).
notify pgrst, 'reload schema';


-- ============================================================
-- Update 2026-12-17 (sama dengan supabase/update-2026-12-17.sql):
-- kata sandi akun user, edit username admin, multi AI aktif +
-- username AI, lencana kustom. Aman dijalankan ulang.
-- ============================================================

-- --- 1. Kata sandi akun username pengguna -------------------
-- Hash SHA-256(salt + kata sandi), tidak pernah teks biasa.
-- Kolom hash/salt TIDAK boleh terbaca pengguna biasa: grant tabel
-- cs_profiles diganti grant per kolom tanpa kolom kata sandi.
-- Akses kata sandi hanya lewat fungsi RPC di bawah.
alter table public.cs_profiles
  add column if not exists password_hash text;
alter table public.cs_profiles
  add column if not exists password_salt text;

revoke select, insert, update on public.cs_profiles from anon, authenticated;
grant select (username, display_name, avatar_data, country_code,
              public_key, last_seen_at, created_at, updated_at)
  on public.cs_profiles to anon, authenticated;
grant insert (username, display_name, avatar_data, country_code,
              public_key, last_seen_at, created_at, updated_at)
  on public.cs_profiles to anon, authenticated;
grant update (username, display_name, avatar_data, country_code,
              public_key, last_seen_at, updated_at)
  on public.cs_profiles to anon, authenticated;

-- Salt akun (null = akun belum punya kata sandi / tidak ada).
create or replace function public.cs_profile_salt(p_username text)
returns text language sql security definer set search_path = public as $$
  select password_salt from public.cs_profiles
  where username = lower(coalesce(p_username, ''))
    and password_hash is not null;
$$;

-- Cek kata sandi akun: klien mengirim hash(salt + kata sandi).
create or replace function public.cs_profile_verify_password(
  p_username text, p_hash text)
returns boolean language sql security definer set search_path = public as $$
  select exists (
    select 1 from public.cs_profiles
    where username = lower(coalesce(p_username, ''))
      and password_hash is not null
      and password_hash = coalesce(p_hash, '')
  );
$$;

-- Pasang/ganti kata sandi akun sendiri. Bila akun sudah punya kata
-- sandi, wajib menyertakan hash kata sandi lama yang benar.
-- Batas jujur: akun yang BELUM punya kata sandi bisa dipasangi kata
-- sandi pertama oleh siapa pun yang tahu usernamenya (belum ada
-- login sungguhan/Supabase Auth); admin bisa reset dari /admin.
create or replace function public.cs_profile_set_password(
  p_username text, p_hash text, p_salt text, p_current_hash text default '')
returns boolean language plpgsql security definer set search_path = public as $$
declare v_old text;
begin
  select password_hash into v_old from public.cs_profiles
  where username = lower(coalesce(p_username, ''));
  if not found then return false; end if;
  if v_old is not null and v_old <> coalesce(p_current_hash, '') then
    return false;
  end if;
  if coalesce(p_hash, '') = '' or coalesce(p_salt, '') = '' then
    return false;
  end if;
  update public.cs_profiles
  set password_hash = p_hash, password_salt = p_salt, updated_at = now()
  where username = lower(coalesce(p_username, ''));
  return found;
end; $$;

-- --- 2. Admin: ganti username + reset kata sandi user --------
-- Ganti username ikut memindahkan pesan, tag/mentions, antrean
-- anonymous, lencana di cs_settings, dan kode room chat pribadi.
-- Chat pribadi lama yang terenkripsi memakai kunci browser lama,
-- jadi setelah ganti username pesan pribadi lama mungkin tidak
-- bisa dibuka lagi (kunci privat terikat username di browser).
create or replace function public.cs_admin_rename_user(
  p_token_hash text, p_old text, p_new text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_old text := lower(coalesce(p_old, ''));
  v_new text := lower(coalesce(p_new, ''));
  v_room record;
  v_other text;
  v_code text;
  v_settings jsonb;
  v_badges jsonb;
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return 'sesi_tidak_sah';
  end if;
  if v_new !~ '^[a-z0-9_]{3,24}$' then return 'username_tidak_valid'; end if;
  if v_old = v_new then return 'sama'; end if;
  if not exists (select 1 from public.cs_profiles where username = v_old) then
    return 'tidak_ditemukan';
  end if;
  if exists (select 1 from public.cs_profiles where username = v_new) then
    return 'sudah_dipakai';
  end if;
  update public.cs_profiles set username = v_new, updated_at = now()
  where username = v_old;
  update public.cs_room_messages set sender_username = v_new
  where sender_username = v_old;
  update public.cs_room_messages
  set mentions = array_replace(mentions, v_old, v_new)
  where mentions @> array[v_old];
  update public.cs_anon_queue set username = v_new
  where username = v_old;
  -- Room chat pribadi: DM-<a>-<b> urut abjad, hitung ulang kodenya.
  for v_room in
    select code from public.cs_rooms
    where code like 'DM-%'
      and (code like 'DM-' || replace(upper(v_old), '_', '\_') || '-%'
           or code like '%-' || replace(upper(v_old), '_', '\_'))
  loop
    v_other := lower(replace(replace(v_room.code, 'DM-', ''),
                             upper(v_old), ''));
    v_other := trim(both '-' from v_other);
    if v_other = '' or v_other = v_new then continue; end if;
    v_code := 'DM-' || upper(least(v_new, v_other)) || '-'
              || upper(greatest(v_new, v_other));
    if v_code = v_room.code then continue; end if;
    if exists (select 1 from public.cs_rooms where code = v_code) then
      continue;
    end if;
    update public.cs_room_messages set room_code = v_code
    where room_code = v_room.code;
    update public.cs_rooms set code = v_code where code = v_room.code;
  end loop;
  -- Lencana + centang biru di cs_settings ikut pindah username.
  select value into v_settings from public.cs_settings where key = 'global';
  if v_settings is not null then
    if v_settings ? 'verifiedUsernames' then
      v_settings := jsonb_set(v_settings, '{verifiedUsernames}',
        coalesce((select jsonb_agg(case when x = v_old then v_new else x end)
                  from jsonb_array_elements_text(v_settings->'verifiedUsernames') x),
                 '[]'::jsonb));
    end if;
    v_badges := coalesce(v_settings->'userBadges', '{}'::jsonb);
    if v_badges ? v_old then
      v_badges := (v_badges - v_old)
                  || jsonb_build_object(v_new, v_badges->v_old);
      v_settings := jsonb_set(v_settings, '{userBadges}', v_badges);
    end if;
    update public.cs_settings set value = v_settings, updated_at = now()
    where key = 'global';
  end if;
  return 'ok';
end; $$;

-- Admin reset kata sandi user. p_hash kosong = hapus kata sandi.
create or replace function public.cs_admin_reset_user_password(
  p_token_hash text, p_username text, p_hash text, p_salt text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return false;
  end if;
  update public.cs_profiles
  set password_hash = nullif(coalesce(p_hash, ''), ''),
      password_salt = nullif(coalesce(p_salt, ''), ''),
      updated_at = now()
  where username = lower(coalesce(p_username, ''));
  return found;
end; $$;

-- Ringkasan admin kini menyertakan status kata sandi user
-- (hanya boolean, hash tidak pernah keluar).
create or replace function public.cs_admin_overview(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return null;
  end if;
  return jsonb_build_object(
    'profiles', coalesce((
      select jsonb_agg(row_to_json(p) order by p.last_seen_at desc nulls last)
      from (
        select pr.username, pr.display_name, pr.country_code,
               (pr.avatar_data <> '') as has_avatar,
               (pr.public_key is not null and pr.public_key <> '') as has_public_key,
               (pr.password_hash is not null) as has_password,
               pr.created_at, pr.updated_at, pr.last_seen_at,
               (select count(*) from public.cs_room_messages m
                 where m.sender_username = pr.username) as message_count
        from public.cs_profiles pr
        order by pr.last_seen_at desc nulls last
        limit 200
      ) p
    ), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(row_to_json(r) order by r.last_message_at desc nulls last)
      from (
        select rm.code, rm.name,
               (rm.password_hash is not null) as locked,
               rm.created_at,
               (select count(*) from public.cs_room_messages m
                 where m.room_code = rm.code) as message_count,
               (select max(m.created_at) from public.cs_room_messages m
                 where m.room_code = rm.code) as last_message_at
        from public.cs_rooms rm
        order by last_message_at desc nulls last
        limit 200
      ) r
    ), '[]'::jsonb),
    'anonQueue', coalesce((
      select jsonb_agg(row_to_json(q) order by q.updated_at desc)
      from (
        select username, country_code, status, room_code, updated_at
        from public.cs_anon_queue
        order by updated_at desc
        limit 100
      ) q
    ), '[]'::jsonb),
    'stats', jsonb_build_object(
      'profile_count', (select count(*) from public.cs_profiles),
      'room_count', (select count(*) from public.cs_rooms),
      'message_count', (select count(*) from public.cs_room_messages),
      'anon_message_count', (select count(*) from public.cs_room_messages
                              where room_code like 'ANON-%'),
      'anon_room_count', (select count(*) from public.cs_rooms
                           where code like 'ANON-%')
    )
  );
end; $$;

-- --- 3. Multi AI aktif bersamaan + username tiap AI ----------
-- is_active sekarang per akun (boleh banyak aktif sekaligus),
-- is_primary = AI utama yang menjawab @muse dan @ai.
alter table public.cs_ai_accounts
  add column if not exists username text not null default '';
alter table public.cs_ai_accounts
  add column if not exists is_primary boolean not null default false;

-- Isi username akun lama yang kosong dari namanya, dan jadikan
-- akun aktif lama sebagai AI utama (data lama tidak dihapus).
update public.cs_ai_accounts
set username = left(regexp_replace(lower(name), '[^a-z0-9_]', '', 'g'), 24)
where username = '';
update public.cs_ai_accounts set username = 'muse'
where username = '' or length(username) < 3;
update public.cs_ai_accounts set is_primary = true
where id = (select id from public.cs_ai_accounts
            where is_active order by updated_at limit 1)
  and not exists (select 1 from public.cs_ai_accounts where is_primary);
-- Username AI lama yang kembar diberi akhiran angka.
update public.cs_ai_accounts a
set username = left(a.username, 20) || d.rn::text
from (select id, row_number() over (partition by username order by updated_at) as rn
      from public.cs_ai_accounts) d
where a.id = d.id and d.rn > 1;

create or replace function public.cs_admin_ai_list(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash,'')) is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',id,'label',label,'name',name,'username',username,'apiKey',api_key,
    'baseUrl',base_url,'model',model,'isActive',is_active,
    'isPrimary',is_primary,'usage',usage) order by updated_at)
    from public.cs_ai_accounts),'[]'::jsonb);
end; $$;

create or replace function public.cs_admin_ai_save(p_token_hash text, p_state jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  item jsonb;
  v_primary text := coalesce(p_state->>'activeId','');
  v_username text;
  v_seen text[] := '{}';
  v_n integer := 0;
begin
  if public.cs_admin_verify(coalesce(p_token_hash,'')) is null then return false; end if;
  -- AI utama harus salah satu akun yang disimpan; bila tidak cocok,
  -- pakai akun aktif pertama ber-API-key, lalu akun pertama.
  if not exists (
    select 1 from jsonb_array_elements(coalesce(p_state->'accounts','[]'::jsonb)) a
    where a->>'id' = v_primary
  ) then
    select a->>'id' into v_primary
    from jsonb_array_elements(coalesce(p_state->'accounts','[]'::jsonb)) a
    where coalesce((a->>'isActive')::boolean, false)
      and coalesce(a->>'apiKey','') <> '' limit 1;
    if v_primary is null then
      v_primary := coalesce(p_state->'accounts'->0->>'id', '');
    end if;
  end if;
  delete from public.cs_ai_accounts where true;
  for item in select * from jsonb_array_elements(coalesce(p_state->'accounts','[]'::jsonb)) loop
    v_n := v_n + 1;
    v_username := left(regexp_replace(
      lower(coalesce(item->>'username','')), '[^a-z0-9_]', '', 'g'), 24);
    if length(v_username) < 3 then
      v_username := 'ai' || v_n::text;
    end if;
    -- Username AI tidak boleh kembar: tambahkan angka bila perlu.
    while v_username = any(v_seen) loop
      v_username := left(v_username, 22) || v_n::text;
    end loop;
    v_seen := v_seen || v_username;
    insert into public.cs_ai_accounts(
      id,label,name,username,api_key,base_url,model,is_active,is_primary,usage,updated_at)
    values (item->>'id', coalesce(nullif(item->>'label',''),'Akun AI'),
      coalesce(nullif(item->>'name',''),'Muse AI'), v_username,
      coalesce(item->>'apiKey',''),
      coalesce(nullif(item->>'baseUrl',''),'https://api.openai.com/v1'),
      coalesce(nullif(item->>'model',''),'gpt-4o-mini'),
      -- Akun lama tanpa field isActive: yang utama dianggap aktif.
      coalesce((item->>'isActive')::boolean, (item->>'id') = v_primary),
      (item->>'id') = v_primary,
      coalesce(p_state->'usage'->(item->>'id'),'{}'::jsonb), now())
    on conflict (id) do update set label=excluded.label,name=excluded.name,
      username=excluded.username,api_key=excluded.api_key,
      base_url=excluded.base_url,model=excluded.model,
      is_active=excluded.is_active,is_primary=excluded.is_primary,
      usage=excluded.usage,updated_at=now();
  end loop;
  return true;
end; $$;

revoke all on function public.cs_profile_salt(text) from public;
revoke all on function public.cs_profile_verify_password(text,text) from public;
revoke all on function public.cs_profile_set_password(text,text,text,text) from public;
revoke all on function public.cs_admin_rename_user(text,text,text) from public;
revoke all on function public.cs_admin_reset_user_password(text,text,text,text) from public;
grant execute on function public.cs_profile_salt(text) to anon, authenticated;
grant execute on function public.cs_profile_verify_password(text,text) to anon, authenticated;
grant execute on function public.cs_profile_set_password(text,text,text,text) to anon, authenticated;
grant execute on function public.cs_admin_rename_user(text,text,text) to anon, authenticated;
grant execute on function public.cs_admin_reset_user_password(text,text,text,text) to anon, authenticated;
grant execute on function public.cs_admin_overview(text) to anon, authenticated;
grant execute on function public.cs_admin_ai_list(text) to anon, authenticated;
grant execute on function public.cs_admin_ai_save(text,jsonb) to anon, authenticated;

-- Muat ulang cache skema PostgREST agar fungsi/kolom baru
-- langsung dikenali API (tanpa ini RPC bisa PGRST202).
notify pgrst, 'reload schema';

-- Cek hasil: semua harus true.
select
  exists (select 1 from information_schema.columns
          where table_schema='public' and table_name='cs_profiles'
            and column_name='password_hash') as kolom_password_user_ada,
  not has_column_privilege('anon','public.cs_profiles','password_hash','select')
    as hash_password_tidak_terbaca_anon,
  exists (select 1 from information_schema.columns
          where table_schema='public' and table_name='cs_ai_accounts'
            and column_name='username') as kolom_username_ai_ada,
  exists (select 1 from information_schema.columns
          where table_schema='public' and table_name='cs_ai_accounts'
            and column_name='is_primary') as kolom_ai_utama_ada;

-- ============================================================
-- Kantor 3D AI agent (halaman /kantor): gedung bertingkat,
-- ruangan per divisi, penempatan AI agent (boleh merangkap
-- 2 divisi), tugas AI, dan aturan pengarahan kantor pelayanan
-- diatur admin.
-- Tata letak disimpan satu dokumen JSON di cs_office; publik
-- hanya membaca, penulisan wajib sesi admin lewat RPC.
-- Aman dijalankan ulang, tidak menghapus data.
-- ============================================================

create table if not exists public.cs_office (
  key text primary key,
  layout jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.cs_office enable row level security;

drop policy if exists "office read" on public.cs_office;
create policy "office read" on public.cs_office
  for select to anon, authenticated using (true);

grant usage on schema public to anon, authenticated;
grant select on public.cs_office to anon, authenticated;
revoke insert, update, delete on public.cs_office from anon, authenticated;
grant select, insert, update, delete on public.cs_office to service_role;

-- Tata letak bawaan hanya diisi bila belum ada; pengaturan admin
-- yang sudah tersimpan tidak ditimpa saat file ini dijalankan ulang.
insert into public.cs_office (key, layout)
values ('global', '{
  "title": "Kantor AI Muse",
  "divisions": [
    {"id": "div-utama", "name": "Direksi", "color": "#a78bfa", "icon": "👑"},
    {"id": "div-layanan", "name": "Layanan Pengguna", "color": "#00a884", "icon": "💬"},
    {"id": "div-teknik", "name": "Teknik", "color": "#53bdeb", "icon": "🛠️"},
    {"id": "div-kreatif", "name": "Kreatif", "color": "#f59e0b", "icon": "🎨"}
  ],
  "buildings": [
    {
      "id": "gedung-a", "name": "Gedung A", "floors": 3,
      "rooms": [
        {"id": "ruang-direksi", "name": "Ruang Direksi", "divisionId": "div-utama", "floor": 3},
        {"id": "ruang-layanan", "name": "Ruang Layanan", "divisionId": "div-layanan", "floor": 2},
        {"id": "ruang-teknik", "name": "Ruang Teknik", "divisionId": "div-teknik", "floor": 2},
        {"id": "ruang-kreatif", "name": "Studio Kreatif", "divisionId": "div-kreatif", "floor": 1},
        {"id": "ruang-rapat", "name": "Ruang Rapat", "divisionId": "div-utama", "floor": 1}
      ]
    },
    {
      "id": "gedung-b", "name": "Gedung B", "floors": 2,
      "rooms": [
        {"id": "ruang-riset", "name": "Lab Riset AI", "divisionId": "div-teknik", "floor": 2},
        {"id": "ruang-konten", "name": "Ruang Konten", "divisionId": "div-kreatif", "floor": 1},
        {"id": "ruang-bantuan", "name": "Meja Bantuan", "divisionId": "div-layanan", "floor": 1}
      ]
    }
  ],
  "placements": [],
  "tasks": [],
  "serviceRules": [
    {"id": "layanan-umum", "divisionId": "div-layanan", "label": "Bantuan & akun pengguna",
     "keywords": ["halo", "bantuan", "akun", "login", "password", "daftar", "username"]},
    {"id": "layanan-teknik", "divisionId": "div-teknik", "label": "Teknik & aplikasi",
     "keywords": ["error", "bug", "rusak", "website", "aplikasi", "kode", "server", "tidak bisa", "gagal"]},
    {"id": "layanan-kreatif", "divisionId": "div-kreatif", "label": "Desain & konten",
     "keywords": ["desain", "gambar", "poster", "konten", "video", "logo", "edit foto"]},
    {"id": "layanan-direksi", "divisionId": "div-utama", "label": "Kerja sama & bisnis",
     "keywords": ["kerja sama", "kerjasama", "proposal", "bisnis", "investasi", "sponsor"]}
  ],
  "serviceDesk": {"enabled": true, "lobbyUsername": "", "greeting": "Halo, selamat datang di layanan pelanggan 👋 Saya {nama}, petugas lobi. Silakan ceritakan kebutuhan atau pertanyaanmu, nanti saya teruskan ke divisi yang tepat ({divisi}) dan dijawab langsung oleh AI agent divisi itu. Tidak perlu men-tag siapa pun, tulis saja di sini.", "clarify": "Boleh dijelaskan sedikit lagi kebutuhanmu? Misalnya soal akun/bantuan, error aplikasi, desain/konten, atau kerja sama, supaya saya teruskan ke divisi yang tepat."}
}'::jsonb)
on conflict (key) do nothing;

-- Simpan tata letak kantor; wajib sesi admin yang sah.
create or replace function public.cs_admin_office_save(
  p_token_hash text, p_layout jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if public.cs_admin_verify(coalesce(p_token_hash, '')) is null then
    return false;
  end if;
  if p_layout is null or jsonb_typeof(p_layout) <> 'object'
     or pg_column_size(p_layout) > 200000 then
    return false;
  end if;
  insert into public.cs_office (key, layout, updated_at)
  values ('global', p_layout, now())
  on conflict (key) do update
    set layout = excluded.layout, updated_at = now()
    where true;
  return true;
end; $$;

revoke all on function public.cs_admin_office_save(text, jsonb) from public;
grant execute on function public.cs_admin_office_save(text, jsonb)
  to anon, authenticated;

-- Realtime kantor: perubahan tata letak admin langsung tampil
-- di halaman /kantor pengguna yang sedang membuka.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'cs_office'
  ) then
    alter publication supabase_realtime add table public.cs_office;
  end if;
end
$$;

-- Muat ulang cache skema PostgREST agar tabel/fungsi baru
-- langsung dikenali API (tanpa ini RPC bisa PGRST202).
notify pgrst, 'reload schema';

-- ============================================================
-- Kantor AI 3D: bawaan meeting, customer service chat room,
-- catatan meeting, dan room diskusi kantor KANTOR-AI
-- (lihat update-2026-12-17-kantor-cs.sql).
-- ============================================================
update public.cs_office
set layout = layout || jsonb_build_object(
      'meeting',
      coalesce(layout->'meeting', '{"topic": "", "participantUsernames": []}'::jsonb)),
  updated_at = now()
where key = 'global'
  and layout->'meeting' is null;

-- Customer service chat room tanpa tag (AI lobi + sambutan +
-- klarifikasi) untuk tata letak lama; pengaturan admin tidak ditimpa.
update public.cs_office
set layout = layout || jsonb_build_object(
      'serviceDesk',
      coalesce(layout->'serviceDesk', '{"enabled": true, "lobbyUsername": "", "greeting": "Halo, selamat datang di layanan pelanggan 👋 Saya {nama}, petugas lobi. Silakan ceritakan kebutuhan atau pertanyaanmu, nanti saya teruskan ke divisi yang tepat ({divisi}) dan dijawab langsung oleh AI agent divisi itu. Tidak perlu men-tag siapa pun, tulis saja di sini.", "clarify": "Boleh dijelaskan sedikit lagi kebutuhanmu? Misalnya soal akun/bantuan, error aplikasi, desain/konten, atau kerja sama, supaya saya teruskan ke divisi yang tepat."}'::jsonb)),
  updated_at = now()
where key = 'global'
  and layout->'serviceDesk' is null;

create table if not exists public.cs_office_meeting_notes (
  id uuid primary key default gen_random_uuid(),
  topic text not null default '',
  conclusion text not null default '',
  participants text[] not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.cs_office_meeting_notes enable row level security;

drop policy if exists "meeting notes read" on public.cs_office_meeting_notes;
create policy "meeting notes read" on public.cs_office_meeting_notes
  for select to anon, authenticated using (true);
drop policy if exists "meeting notes insert" on public.cs_office_meeting_notes;
create policy "meeting notes insert" on public.cs_office_meeting_notes
  for insert to anon, authenticated with check (
    char_length(topic) <= 200 and char_length(conclusion) <= 8000
  );

grant usage on schema public to anon, authenticated;
grant select, insert on public.cs_office_meeting_notes to anon, authenticated;
revoke update, delete on public.cs_office_meeting_notes from anon, authenticated;
grant select, insert, update, delete on public.cs_office_meeting_notes to service_role;

insert into public.cs_rooms (code, name)
values ('KANTOR-AI', 'Diskusi Kantor AI')
on conflict (code) do nothing;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'cs_office_meeting_notes'
  ) then
    alter publication supabase_realtime add table public.cs_office_meeting_notes;
  end if;
end
$$;

notify pgrst, 'reload schema';
