-- =====================================================================
-- VocaLearn — Nhập từ vựng từ file Excel / CSV (xoá hết rồi nhập lại, hoặc thêm vào cuối)
-- Chạy SAU 001_vocabulary_schema.sql. Chạy lại nhiều lần vẫn an toàn.
--
-- Vì app không đăng nhập và anon key nằm công khai trong bundle, thao tác
-- xoá/nhập được bảo vệ bằng MÃ NHẬP DỮ LIỆU (chỉ lưu dạng băm bcrypt,
-- anon không đọc được). Sai 5 lần trong 15 phút → khoá 15 phút.
--
-- SAU KHI CHẠY FILE NÀY, đặt mã (ít nhất 6 ký tự) bằng một query riêng:
--     select private.set_import_pin('mã-bí-mật-của-bạn');
-- Muốn đổi mã: chạy lại câu trên với mã mới.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- Schema riêng, KHÔNG mở qua API (Supabase chỉ mở schema public).
create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table if not exists private.import_pin (
  id         smallint    primary key default 1 check (id = 1),
  pin_hash   text        not null,
  updated_at timestamptz not null default now()
);

create table if not exists private.import_attempts (
  at timestamptz not null default now(),
  ok boolean     not null
);

-- ---------------------------------------------------------------------
-- Đặt / đổi mã (chỉ chạy được trong SQL Editor, anon không gọi được)
-- ---------------------------------------------------------------------
create or replace function private.set_import_pin(new_pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if length(btrim(coalesce(new_pin, ''))) < 6 then
    raise exception 'Mã phải có ít nhất 6 ký tự';
  end if;
  insert into private.import_pin (id, pin_hash)
  values (1, extensions.crypt(btrim(new_pin), extensions.gen_salt('bf', 10)))
  on conflict (id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  delete from private.import_attempts;
  return 'Đã đặt mã nhập dữ liệu';
end;
$$;

revoke all on function private.set_import_pin(text) from public;
revoke all on function private.set_import_pin(text) from anon, authenticated;

-- ---------------------------------------------------------------------
-- Nhập từ vựng
--   p_pin            mã nhập dữ liệu
--   p_rows           mảng JSON: [{word, meaning, status, ipa, word_type, example,
--                                 synonyms, antonyms, definitions: [..]}, ...]
--   p_mode           'replace' = xoá toàn bộ từ cũ rồi nhập; 'append' = thêm vào cuối
--   p_keep_progress  (replace) từ mới trùng tên từ cũ được giữ status + srs
--
-- Sai mã KHÔNG raise lỗi mà trả về {ok:false,...} để lần thử sai vẫn được ghi lại.
-- Mọi lỗi khác raise → cả giao dịch huỷ, dữ liệu cũ còn nguyên.
-- ---------------------------------------------------------------------
create or replace function public.import_vocabulary(
  p_pin text,
  p_rows jsonb,
  p_mode text default 'replace',
  p_keep_progress boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash      text;
  v_fails     integer;
  v_total     integer;
  v_deleted   integer := 0;
  v_inserted  integer := 0;
  v_kept      integer := 0;
  v_base      integer := 0;
begin
  -- 1) Kiểm tra mã
  select pin_hash into v_hash from private.import_pin where id = 1;
  if v_hash is null then
    return jsonb_build_object('ok', false, 'error', 'no_pin');
  end if;

  delete from private.import_attempts where at < now() - interval '1 day';
  select count(*) into v_fails
    from private.import_attempts
   where not ok and at > now() - interval '15 minutes';
  if v_fails >= 5 then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;

  if extensions.crypt(btrim(coalesce(p_pin, '')), v_hash) <> v_hash then
    insert into private.import_attempts (ok) values (false);
    return jsonb_build_object('ok', false, 'error', 'wrong_pin', 'remaining', greatest(0, 4 - v_fails));
  end if;
  delete from private.import_attempts where not ok;

  -- 2) Kiểm tra dữ liệu
  if p_mode not in ('replace', 'append') then
    raise exception 'p_mode phải là replace hoặc append';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'p_rows phải là mảng JSON';
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total = 0 then raise exception 'File không có từ nào'; end if;
  if v_total > 20000 then raise exception 'Tối đa 20.000 từ mỗi lần nhập (file có %)', v_total; end if;

  drop table if exists pg_temp.vl_import;
  create temp table vl_import on commit drop as
  select e.ord::integer                                           as ord,
         btrim(r.word)                                            as word,
         btrim(r.meaning)                                         as meaning,
         case when r.status = 1 then 1 else 0 end::smallint       as status,
         nullif(btrim(r.ipa), '')                                 as ipa,
         case when lower(btrim(r.word_type)) in (
                'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition',
                'conjunction', 'interjection', 'determiner', 'phrase')
              then lower(btrim(r.word_type)) end                  as word_type,
         nullif(btrim(r.example), '')                             as example,
         nullif(btrim(r.synonyms), '')                            as synonyms,
         nullif(btrim(r.antonyms), '')                            as antonyms,
         coalesce(array(select btrim(d) from unnest(r.definitions) d where btrim(d) <> ''), '{}') as definitions
    from jsonb_array_elements(p_rows) with ordinality as e(item, ord)
   cross join lateral jsonb_to_record(e.item) as r(
           word text, meaning text, status integer, ipa text, word_type text,
           example text, synonyms text, antonyms text, definitions text[])
   where btrim(coalesce(r.word, '')) <> '' and btrim(coalesce(r.meaning, '')) <> '';

  if not exists (select 1 from vl_import) then
    raise exception 'File không có dòng nào đủ cả từ và nghĩa';
  end if;

  -- 3) Ghi
  if p_mode = 'replace' then
    drop table if exists pg_temp.vl_keep;
    create temp table vl_keep on commit drop as
    select distinct on (lower(word)) lower(word) as k, status, srs
      from public.vocabulary
     where p_keep_progress and (status <> 0 or srs is not null)
     order by lower(word), (srs ->> 'last_review') desc nulls last, status desc;

    delete from public.vocabulary where id is not null;   -- "where" để qua được pg-safeupdate
    get diagnostics v_deleted = row_count;

    insert into public.vocabulary
      (position, word, meaning, status, ipa, word_type, example, synonyms, antonyms, definitions, srs)
    select row_number() over (order by i.ord), i.word, i.meaning,
           coalesce(k.status, i.status), i.ipa, i.word_type, i.example, i.synonyms, i.antonyms,
           i.definitions, k.srs
      from vl_import i
      left join vl_keep k on k.k = lower(i.word)
     order by i.ord;
    get diagnostics v_inserted = row_count;

    select count(*) into v_kept from vl_import i join vl_keep k on k.k = lower(i.word);
  else
    select coalesce(max(position), 0) into v_base from public.vocabulary;

    insert into public.vocabulary
      (position, word, meaning, status, ipa, word_type, example, synonyms, antonyms, definitions)
    select v_base + row_number() over (order by i.ord), i.word, i.meaning, i.status,
           i.ipa, i.word_type, i.example, i.synonyms, i.antonyms, i.definitions
      from vl_import i
     where not exists (     -- bỏ qua từ đã có (trùng cả từ lẫn nghĩa)
             select 1 from public.vocabulary v
              where lower(v.word) = lower(i.word) and lower(v.meaning) = lower(i.meaning))
     order by i.ord;
    get diagnostics v_inserted = row_count;
  end if;

  insert into private.import_attempts (ok) values (true);

  return jsonb_build_object(
    'ok', true,
    'mode', p_mode,
    'deleted', v_deleted,
    'inserted', v_inserted,
    'kept_progress', v_kept,
    'skipped', v_total - v_inserted
  );
end;
$$;

revoke all on function public.import_vocabulary(text, jsonb, text, boolean) from public;
grant execute on function public.import_vocabulary(text, jsonb, text, boolean) to anon, authenticated;
