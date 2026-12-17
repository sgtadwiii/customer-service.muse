-- ============================================================
-- Update 2026-12-17: bubble bersih + info pengguna, aturan web
-- grid, edit username + kata sandi akun pengguna, multi AI aktif
-- bersamaan dengan username masing-masing, lencana kustom.
-- Jalankan file ini saja di Supabase Dashboard > SQL Editor.
-- Aman dijalankan ulang, TIDAK menghapus data (tidak perlu reset).
-- Semua DELETE/UPDATE di sini punya WHERE (pengaman safe deletes
-- Supabase menolak DELETE tanpa WHERE dengan error 21000).
-- Syarat: schema.sql versi sebelumnya sudah pernah dijalankan
-- (tabel cs_profiles, cs_ai_accounts, cs_admins dan fungsi
-- cs_admin_verify sudah ada).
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
