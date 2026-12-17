-- Migrasi Kantor AI 3D: tugas AI, balon chat, kantor pelayanan,
-- AI merangkap 2 divisi (2026-12-17).
-- Jalankan file ini saja di Supabase SQL Editor; aman diulang,
-- tidak menghapus data dan tidak menimpa pengaturan kantor admin
-- yang sudah tersimpan (tugas dan aturan pengarahan bawaan hanya
-- ditambahkan bila belum ada di tata letak tersimpan).
-- Syarat: fungsi admin (cs_admin_verify) sudah ada dari schema.sql
-- atau update-2026-12-17.sql sebelumnya.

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

-- Cek hasil: semua harus true.
select
  exists (select 1 from information_schema.tables
          where table_schema='public' and table_name='cs_office') as tabel_kantor_ada,
  exists (select 1 from public.cs_office where key='global') as tata_letak_ada,
  exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname='cs_admin_office_save') as fungsi_simpan_kantor_ada,
  not has_table_privilege('anon','public.cs_office','update') as publik_tidak_bisa_mengubah,
  exists (select 1 from public.cs_office
          where key='global' and layout ? 'tasks') as tugas_ai_ada,
  exists (select 1 from public.cs_office
          where key='global' and layout ? 'serviceRules') as aturan_pelayanan_ada;
