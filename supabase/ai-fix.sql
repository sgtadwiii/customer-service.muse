-- Perbaikan khusus simpan AI di /admin.
-- Jalankan file ini saja di Supabase Dashboard > SQL Editor bila
-- simpan akun AI error. Aman dijalankan ulang, tidak menghapus data,
-- dan tidak menyentuh tabel chat/admin lain. Syarat: login admin
-- sudah bisa (tabel cs_admins/cs_admin_sessions dan fungsi
-- cs_admin_verify dari schema.sql sudah ada).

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
  delete from public.cs_ai_accounts;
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

-- Muat ulang cache skema PostgREST agar fungsi baru langsung
-- dikenali API (tanpa ini simpan AI bisa gagal PGRST202).
notify pgrst, 'reload schema';
