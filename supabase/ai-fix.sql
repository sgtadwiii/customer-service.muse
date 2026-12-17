-- Perbaikan khusus simpan AI di /admin + hapus riwayat anonymous.
-- Jalankan file ini saja di Supabase Dashboard > SQL Editor bila
-- simpan akun AI error 21000 (DELETE requires a WHERE clause).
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
  pg_get_functiondef('public.cs_admin_delete_anon_history(text,text)'::regprocedure)
    like '%delete from public.cs_anon_queue where true%' as hapus_anon_sudah_diperbaiki;
