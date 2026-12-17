-- Perbaikan khusus simpan AI di /admin + hapus riwayat anonymous.
-- Versi 2026-12-17: multi AI aktif bersamaan + username tiap AI.
-- Untuk update lengkap (kata sandi user, lencana, edit username)
-- jalankan supabase/update-2026-12-17.sql.
-- Jalankan file ini saja di Supabase Dashboard > SQL Editor bila
-- simpan akun AI error 21000 (DELETE requires a WHERE clause), atau
-- AI di room bilang belum dikonfigurasi padahal akun sudah tersimpan
-- (grant service_role + akun tunggal otomatis aktif ada di sini).
-- Aman dijalankan ulang dan tidak menghapus data: file ini hanya
-- membuat ulang fungsi-fungsinya dengan DELETE ... WHERE true.
-- Syarat: login admin sudah bisa (tabel cs_admins/cs_admin_sessions
-- dan fungsi cs_admin_verify dari schema.sql sudah ada).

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


revoke all on function public.cs_admin_ai_list(text) from public;
revoke all on function public.cs_admin_ai_save(text,jsonb) from public;
grant execute on function public.cs_admin_ai_list(text) to anon, authenticated;
grant execute on function public.cs_admin_ai_save(text,jsonb) to anon, authenticated;

-- Fungsi kedua yang kena error 21000 yang sama: hapus riwayat
-- anonymous di admin (delete antrean tanpa WHERE). Dibuat ulang di
-- sini supaya sekali Run file ini, dua-duanya beres tanpa perlu
-- menjalankan schema.sql penuh. Definisi sama persis dengan
-- schema.sql terbaru; menjalankan file ini tidak menghapus riwayat
-- apa pun, penghapusan hanya terjadi saat admin menekan tombolnya.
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

revoke all on function public.cs_admin_delete_anon_history(text, text) from public;
grant execute on function public.cs_admin_delete_anon_history(text, text) to anon, authenticated;

-- Muat ulang cache skema PostgREST agar fungsi baru langsung
-- dikenali API (tanpa ini simpan AI bisa gagal PGRST202).
notify pgrst, 'reload schema';

-- Cek hasil: dua-duanya harus true. Kalau ada yang false, fungsi
-- lama belum terganti, jalankan ulang seluruh file ini.
select
  pg_get_functiondef('public.cs_admin_ai_save(text,jsonb)'::regprocedure)
    like '%delete from public.cs_ai_accounts where true%' as simpan_ai_sudah_diperbaiki,
  has_table_privilege('service_role','public.cs_ai_accounts','select') as server_bisa_baca_akun_ai,
  pg_get_functiondef('public.cs_admin_delete_anon_history(text,text)'::regprocedure)
    like '%delete from public.cs_anon_queue where true%' as hapus_anon_sudah_diperbaiki;
