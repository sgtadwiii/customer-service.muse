-- Migrasi Kantor AI 3D layout terang + NPC AI + customer service
-- chat room tanpa tag + diskusi chat room + meeting
-- (2026-12-17). Jalankan file ini saja di Supabase SQL Editor;
-- aman diulang, tidak menghapus data dan tidak menimpa pengaturan
-- kantor admin yang sudah tersimpan. Isinya kumulatif untuk kantor:
-- tabel cs_office + tugas + aturan pelayanan + customer service
-- (serviceDesk) + bawaan meeting + tabel catatan meeting +
-- room diskusi kantor KANTOR-AI.
-- Syarat: fungsi admin (cs_admin_verify) dan tabel chat
-- (cs_rooms/cs_room_messages) sudah ada dari schema.sql atau
-- update-2026-12-17.sql sebelumnya.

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
  "meeting": {"topic": "", "participantUsernames": []},
  "serviceDesk": {"enabled": true, "lobbyUsername": "", "greeting": "Halo, selamat datang di layanan pelanggan 👋 Saya {nama}, petugas lobi. Silakan ceritakan kebutuhan atau pertanyaanmu, nanti saya teruskan ke divisi yang tepat ({divisi}) dan dijawab langsung oleh AI agent divisi itu. Tidak perlu men-tag siapa pun, tulis saja di sini.", "clarify": "Boleh dijelaskan sedikit lagi kebutuhanmu? Misalnya soal akun/bantuan, error aplikasi, desain/konten, atau kerja sama, supaya saya teruskan ke divisi yang tepat."},
  "serviceRules": [
    {"id": "layanan-umum", "divisionId": "div-layanan", "label": "Bantuan & akun pengguna",
     "keywords": ["halo", "bantuan", "akun", "login", "password", "daftar", "username"]},
    {"id": "layanan-teknik", "divisionId": "div-teknik", "label": "Teknik & aplikasi",
     "keywords": ["error", "bug", "rusak", "website", "aplikasi", "kode", "server", "tidak bisa", "gagal"]},
    {"id": "layanan-kreatif", "divisionId": "div-kreatif", "label": "Desain & konten",
     "keywords": ["desain", "gambar", "poster", "konten", "video", "logo", "edit foto"]},
    {"id": "layanan-direksi", "divisionId": "div-utama", "label": "Kerja sama & bisnis",
     "keywords": ["kerja sama", "kerjasama", "proposal", "bisnis", "investasi", "sponsor"]}
  ]
}'::jsonb)
on conflict (key) do nothing;

-- Tata letak lama yang belum punya tugas/aturan pengarahan diberi
-- nilai bawaan; pengaturan gedung/divisi/penempatan admin tetap utuh.
update public.cs_office
set layout = layout
  || jsonb_build_object('tasks', coalesce(layout->'tasks', '[]'::jsonb))
  || jsonb_build_object(
       'serviceRules',
       coalesce(layout->'serviceRules', '[
         {"id": "layanan-umum", "divisionId": "div-layanan", "label": "Bantuan & akun pengguna",
          "keywords": ["halo", "bantuan", "akun", "login", "password", "daftar", "username"]},
         {"id": "layanan-teknik", "divisionId": "div-teknik", "label": "Teknik & aplikasi",
          "keywords": ["error", "bug", "rusak", "website", "aplikasi", "kode", "server", "tidak bisa", "gagal"]},
         {"id": "layanan-kreatif", "divisionId": "div-kreatif", "label": "Desain & konten",
          "keywords": ["desain", "gambar", "poster", "konten", "video", "logo", "edit foto"]},
         {"id": "layanan-direksi", "divisionId": "div-utama", "label": "Kerja sama & bisnis",
          "keywords": ["kerja sama", "kerjasama", "proposal", "bisnis", "investasi", "sponsor"]}
       ]'::jsonb)),
  updated_at = now()
where key = 'global'
  and (layout->'tasks' is null or layout->'serviceRules' is null);

-- Customer service chat room tanpa tag (AI lobi + sambutan +
-- klarifikasi) untuk tata letak lama; pengaturan admin tidak ditimpa.
update public.cs_office
set layout = layout || jsonb_build_object(
      'serviceDesk',
      coalesce(layout->'serviceDesk', '{"enabled": true, "lobbyUsername": "", "greeting": "Halo, selamat datang di layanan pelanggan 👋 Saya {nama}, petugas lobi. Silakan ceritakan kebutuhan atau pertanyaanmu, nanti saya teruskan ke divisi yang tepat ({divisi}) dan dijawab langsung oleh AI agent divisi itu. Tidak perlu men-tag siapa pun, tulis saja di sini.", "clarify": "Boleh dijelaskan sedikit lagi kebutuhanmu? Misalnya soal akun/bantuan, error aplikasi, desain/konten, atau kerja sama, supaya saya teruskan ke divisi yang tepat."}'::jsonb)),
  updated_at = now()
where key = 'global'
  and layout->'serviceDesk' is null;

-- Bawaan meeting (peserta + topik) untuk tata letak lama.
update public.cs_office
set layout = layout || jsonb_build_object(
      'meeting',
      coalesce(layout->'meeting', '{"topic": "", "participantUsernames": []}'::jsonb)),
  updated_at = now()
where key = 'global'
  and layout->'meeting' is null;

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

-- ============================================================
-- Catatan/kesimpulan meeting kantor. Publik bisa membaca dan
-- menambah catatan (sama seperti pesan room grup yang memang
-- publik); mengubah/menghapus hanya service_role/admin lewat
-- tabel pesan. Kesimpulan juga selalu diposting ke room diskusi
-- KANTOR-AI, jadi catatan tidak hilang walau tabel ini belum ada.
-- ============================================================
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

-- Room diskusi kantor: room chat biasa berkode KANTOR-AI, dibuat
-- otomatis di sini (dan juga oleh aplikasi bila belum ada).
-- Pesan diskusi/meeting adalah pesan room ini, sama persis dengan
-- yang terlihat di chat room utama.
insert into public.cs_rooms (code, name)
values ('KANTOR-AI', 'Diskusi Kantor AI')
on conflict (code) do nothing;

-- Realtime catatan meeting + kantor.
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

-- Muat ulang cache skema PostgREST agar tabel/fungsi baru
-- langsung dikenali API (tanpa ini RPC bisa PGRST202).
notify pgrst, 'reload schema';

-- Cek hasil: semua harus true.
select
  exists (select 1 from information_schema.tables
          where table_schema='public' and table_name='cs_office') as tabel_kantor_ada,
  exists (select 1 from public.cs_office where key='global') as tata_letak_ada,
  exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname='cs_admin_office_save') as fungsi_simpan_kantor_ada,
  not has_table_privilege('anon','public.cs_office','update') as publik_tidak_bisa_mengubah_kantor,
  exists (select 1 from public.cs_office
          where key='global' and layout ? 'tasks') as tugas_ai_ada,
  exists (select 1 from public.cs_office
          where key='global' and layout ? 'serviceRules') as aturan_pelayanan_ada,
  exists (select 1 from public.cs_office
          where key='global' and layout ? 'meeting') as bawaan_meeting_ada,
  exists (select 1 from information_schema.tables
          where table_schema='public' and table_name='cs_office_meeting_notes') as tabel_catatan_meeting_ada,
  not has_table_privilege('anon','public.cs_office_meeting_notes','delete') as publik_tidak_bisa_menghapus_catatan,
  exists (select 1 from public.cs_rooms where code='KANTOR-AI') as room_diskusi_kantor_ada,
  exists (select 1 from public.cs_office
          where key='global' and layout ? 'serviceDesk') as customer_service_ada;
