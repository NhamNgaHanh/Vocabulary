# Đưa bộ từ vựng lên Supabase

Thư mục `supabase/` có 2 file SQL tạo database giống hệt file `Vocabulary.xlsx` (Sheet1):

| File | Nội dung |
|---|---|
| `supabase/001_vocabulary_schema.sql` | Tạo bảng `vocabulary`, bảng `app_settings`, quyền truy cập (RLS) và hàm `reset_progress()` |
| `supabase/002_vocabulary_seed.sql` | Nạp 1.592 từ lấy từ `Vocabulary.xlsx` |

Chế độ: **một người dùng, không đăng nhập** — app đọc bằng *anon key* công khai, giống Google Sheet hiện tại.

## Cấu trúc bảng

### `vocabulary` — mỗi dòng của Sheet1

| Cột Excel | Cột Supabase | Kiểu | Ghi chú |
|---|---|---|---|
| (thứ tự dòng) | `position` | integer | Dòng 2 của Sheet = 1. App lấy từ mới theo thứ tự này |
| A Word | `word` | text | Bắt buộc |
| B Meaning | `meaning` | text | Bắt buộc |
| C Status | `status` | smallint | 0 = chưa thuộc, 1 = đang ôn dài hạn. Ô trống → 0 |
| F IPA | `ipa` | text | "N/A" được đổi thành trống (NULL) |
| G Type | `word_type` | text | noun / verb / adjective / adverb … |
| H Example | `example` | text | |
| I Synonyms | `synonyms` | text | |
| J Antonyms | `antonyms` | text | |
| K "Phonetic" | `definitions` | text[] | Cột này thực chất chứa **định nghĩa**; được tách theo dấu `\|` thành danh sách |
| (cột L của app) | `srs` | jsonb | Trạng thái FSRS, NULL = chưa học |
| — | `id`, `created_at`, `updated_at` | | Tự sinh; `updated_at` tự cập nhật khi sửa |

### `app_settings` — thay cho ô D1, E1

| Cột | Giá trị ban đầu |
|---|---|
| `start_date` | 2026-05-25 (ô D1) |
| `words_per_day` | 30 (ô E1) |

## Quyền truy cập với anon key

| Việc | Được phép? |
|---|---|
| Đọc từ vựng, đọc cài đặt | ✅ |
| Cập nhật `status`, `srs` (tiến độ học) | ✅ |
| Sửa nội dung từ, thêm, xoá từ, sửa cài đặt | ❌ — làm trong Supabase Dashboard |
| Gọi `reset_progress()` (đặt lại toàn bộ tiến độ) | ✅ — thay cho action `resetstatus` của Apps Script |

> Vì không có đăng nhập, **ai có anon key đều đọc được từ vựng, cập nhật tiến độ và reset tiến độ** — giống hệt Google Sheet + Apps Script hiện tại. Họ **không** sửa/xoá được nội dung từ. Nếu sau này muốn bảo vệ tiến độ, chuyển sang chế độ có đăng nhập (Supabase Auth).
> **Không bao giờ** đưa `service_role` key vào app hay GitHub Secrets.

## Cách tạo

1. Vào https://supabase.com → **New project** (chọn region *Southeast Asia (Singapore)* cho nhanh).
2. Mở **SQL Editor → New query**, dán toàn bộ `supabase/001_vocabulary_schema.sql` → **Run**.
3. Mở query mới, dán `supabase/002_vocabulary_seed.sql` → **Run** (file ~700 KB, chạy vài giây).
   - Nếu SQL Editor báo file quá lớn: mở file bằng VS Code, chạy từng khối `insert … values` (mỗi khối 200 từ), nhớ chạy cả dòng `begin;`/`truncate` ở đầu khi làm lần đầu.
4. Kiểm tra: **Table Editor → vocabulary** phải có **1.592** dòng; hoặc chạy
   `select count(*), count(*) filter (where status = 1) from vocabulary;` → `1592 | 33`.
5. Lấy thông tin kết nối ở **Project Settings → API**: *Project URL* và *anon public key* — dùng cho bước chuyển app sang Supabase.

## Kết nối app

1. Lấy ở **Project Settings → API**: *Project URL* và *anon public* key.
2. Trên máy: tạo file `.env` ở thư mục gốc dự án:
   ```
   VITE_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
   ```
3. GitHub → **Settings → Secrets and variables → Actions → Repository secrets**: thêm `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (có thể xoá các secret `VITE_SHEET_*`, `VITE_SCRIPT_*` cũ).

App đọc toàn bộ bảng `vocabulary` (theo trang 1000 dòng) + `app_settings`, và mỗi lần ôn sẽ `PATCH` hai cột `status`, `srs` của đúng từ đó. Nút *Reset toàn bộ tiến độ* gọi hàm `reset_progress()`. Mất mạng thì kết quả nằm trong hàng đợi trên máy, có mạng lại tự gửi.

Lần đầu mở bản mới, tiến độ FSRS đang có trên trình duyệt (từ thời Google Sheet) mà Supabase chưa có sẽ tự được đẩy lên.

Chạy lại `001` bất cứ lúc nào cũng an toàn (không mất dữ liệu). Chạy lại `002` sẽ **xoá và nạp lại** toàn bộ từ (mất tiến độ đã lưu trong `status`/`srs`).

## Nhập từ vựng từ Excel / CSV (trong app)

*Cài đặt → Dữ liệu & đồng bộ → Nhập từ vựng (Excel / CSV)*. Hai cách:

- **Xoá hết & thay mới**: xoá toàn bộ từ trên Supabase rồi nhập file theo đúng thứ tự dòng. Bật *Giữ tiến độ của từ trùng tên* thì từ đã học có trong file mới vẫn giữ `status` + lịch ôn FSRS.
- **Thêm vào cuối**: thêm sau các từ hiện có, bỏ qua từ đã có (trùng cả từ lẫn nghĩa).

Cả thao tác chạy trong một giao dịch: lỗi giữa chừng thì dữ liệu cũ còn nguyên.

**Cài đặt một lần** (SQL Editor):

1. Chạy `supabase/003_import_words.sql`.
2. Đặt mã nhập dữ liệu (ít nhất 6 ký tự) bằng một query riêng:
   ```sql
   select private.set_import_pin('mã-bí-mật-của-bạn');
   ```
   Mã chỉ lưu dạng băm bcrypt trong schema `private` (API không đọc được). Sai 5 lần trong 15 phút → khoá 15 phút. Quên mã thì chạy lại câu trên với mã mới.

**Định dạng file**: dòng đầu là tiêu đề cột, thứ tự cột tuỳ ý. Bắt buộc *Word* + *Meaning*; tuỳ chọn *Status* (1 = đã thuộc), *IPA*, *Type* (noun/verb/adj/adv… hoặc danh từ/động từ…), *Example*, *Synonyms*, *Antonyms*, *Definitions* (ngăn bằng `|`). Nhận cả tiêu đề tiếng Việt (Từ, Nghĩa, Loại từ, Ví dụ, Đồng nghĩa…). File `Vocabulary.xlsx` gốc nhập được nguyên trạng. Trong hộp thoại có nút *Tải file mẫu (CSV)*. Tối đa 20.000 từ mỗi lần; file `.xls` cũ cần lưu lại thành `.xlsx` hoặc `.csv`.

## Lưu ý về dữ liệu trong file Excel

- **Dòng 921**: ô Word đang là số `0` (nghĩa: *sự hoàn trả chi phí* — có lẽ là *reimbursement*). Đã nạp nguyên trạng là `"0"`; sửa lại trong Table Editor hoặc trong Excel rồi sinh lại.
- **219 từ bị trùng** (92 từ trùng cả nghĩa, 127 từ trùng nhưng nghĩa khác, ví dụ *qualified*: "đủ điều kiện" / "đủ tiêu chuẩn"). Đã nạp đủ cả hai bản để giữ đúng như Sheet; app gộp tiến độ theo từ nên không ảnh hưởng việc ôn.
- 230 từ có IPA là "N/A", 50 từ chưa có Type/định nghĩa, 500 từ chưa có câu ví dụ.
