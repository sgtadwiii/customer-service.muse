-- Skema Supabase untuk Simulasi Customer Service Muse
-- Jalankan di Supabase Dashboard > SQL Editor.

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
