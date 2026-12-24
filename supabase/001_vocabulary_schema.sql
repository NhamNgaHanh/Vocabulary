-- =====================================================================
-- VocaLearn — schema Supabase (Postgres) theo mẫu file Vocabulary.xlsx
-- Chạy 1 lần trong Supabase → SQL Editor → New query → Run.
-- Chế độ: một người dùng, KHÔNG đăng nhập (dùng anon key như Google Sheet).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Bảng từ vựng — mỗi dòng của Sheet1 là một dòng ở đây
-- ---------------------------------------------------------------------
--   Excel           →  Supabase
--   A Word          →  word
--   B Meaning       →  meaning
--   C Status        →  status        (0 = chưa thuộc, 1 = đang ôn dài hạn)
--   F IPA           →  ipa           ("N/A" được đổi thành NULL)
--   G Type          →  word_type     (noun / verb / adjective / adverb …)
--   H Example       →  example
--   I Synonyms      →  synonyms
--   J Antonyms      →  antonyms
--   K Phonetic*     →  definitions   (*cột này thực chất chứa định nghĩa, tách theo dấu "|")
--   (thứ tự dòng)   →  position      (dòng 2 của Sheet = 1)
--   (cột L, app)    →  srs           (trạng thái FSRS dạng JSON, tuỳ chọn)
create table if not exists public.vocabulary (
  id           bigint generated always as identity primary key,
  position     integer     not null,
  word         text        not null check (length(btrim(word)) > 0),
  meaning      text        not null,
  status       smallint    not null default 0 check (status in (0, 1)),
  ipa          text,
  word_type    text        check (word_type in (
                 'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition',
                 'conjunction', 'interjection', 'determiner', 'phrase')),
  example      text,
  synonyms     text,
  antonyms     text,
  definitions  text[]      not null default '{}',
  srs          jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table  public.vocabulary             is 'Bộ từ vựng VocaLearn (chuyển từ Google Sheet "Sheet1").';
comment on column public.vocabulary.position    is 'Thứ tự học từ mới (dòng trong Sheet, bắt đầu từ 1).';
comment on column public.vocabulary.status      is '0 = chưa thuộc, 1 = đang ôn dài hạn (FSRS state Review).';
comment on column public.vocabulary.definitions is 'Các định nghĩa tiếng Anh (cột K của Sheet, tách theo "|").';
comment on column public.vocabulary.srs         is 'Trạng thái FSRS của từ (JSON do app ghi), NULL = chưa học.';

create index if not exists vocabulary_position_idx   on public.vocabulary (position);
create index if not exists vocabulary_word_lower_idx on public.vocabulary (lower(word));
create index if not exists vocabulary_status_idx     on public.vocabulary (status);

-- ---------------------------------------------------------------------
-- 2) Cài đặt chung — thay cho ô D1 (ngày bắt đầu) và E1 (số từ/ngày)
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  id             smallint    primary key default 1 check (id = 1),  -- chỉ có 1 dòng
  start_date     date,
  words_per_day  integer     not null default 20 check (words_per_day between 1 and 500),
  updated_at     timestamptz not null default now()
);

insert into public.app_settings (id, start_date, words_per_day)
values (1, date '2026-05-25', 30)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 3) Tự cập nhật cột updated_at
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists vocabulary_set_updated_at on public.vocabulary;
create trigger vocabulary_set_updated_at
  before update on public.vocabulary
  for each row execute function public.set_updated_at();

drop trigger if exists app_settings_set_updated_at on public.app_settings;
create trigger app_settings_set_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 4) Bảo mật (Row Level Security + quyền theo cột)
--    App dùng anon key công khai, nên chỉ cho phép:
--      • đọc toàn bộ từ vựng và cài đặt;
--      • sửa DUY NHẤT 2 cột tiến độ: status, srs.
--    Thêm / sửa nội dung / xoá từ: làm trong Supabase Dashboard (Table Editor)
--    hoặc bằng service_role key — không bao giờ đưa key đó vào app.
-- ---------------------------------------------------------------------
alter table public.vocabulary   enable row level security;
alter table public.app_settings enable row level security;

drop policy if exists "Ai cũng đọc được từ vựng"   on public.vocabulary;
drop policy if exists "Cập nhật tiến độ học"         on public.vocabulary;
drop policy if exists "Ai cũng đọc được cài đặt"    on public.app_settings;

create policy "Ai cũng đọc được từ vựng"
  on public.vocabulary for select
  to anon, authenticated
  using (true);

create policy "Cập nhật tiến độ học"
  on public.vocabulary for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "Ai cũng đọc được cài đặt"
  on public.app_settings for select
  to anon, authenticated
  using (true);

-- Supabase mặc định cấp mọi quyền cho anon trên bảng mới → thu hồi rồi cấp lại đúng phần cần.
revoke all on public.vocabulary   from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;
grant select on public.vocabulary   to anon, authenticated;
grant select on public.app_settings to anon, authenticated;
grant update (status, srs) on public.vocabulary to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) Hàm reset tiến độ (thay cho action "resetstatus" của Apps Script)
--    Gọi từ app:  supabase.rpc('reset_progress')
--    Lưu ý: ai có anon key đều gọi được hàm này (giống Apps Script hiện tại).
-- ---------------------------------------------------------------------
create or replace function public.reset_progress()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  update public.vocabulary
     set status = 0, srs = null
   where status <> 0 or srs is not null;
  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.reset_progress() from public;
grant execute on function public.reset_progress() to anon, authenticated;
