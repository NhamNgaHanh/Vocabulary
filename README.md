# VocaLearn — Học từ vựng

App React + Vite học từ vựng tiếng Anh, dữ liệu lưu trên **Supabase** (Postgres): flashcard lật thẻ, phát âm (Web Speech API), phát tự động, **ôn tập lặp lại ngắt quãng bằng FSRS** (`ts-fsrs`), thống kê và một chú mèo cảnh 🐱.

## Giao diện & PWA

- Giao diện viết bằng **Tailwind CSS v4** (token màu trong `src/index.css`, tự đổi sáng/tối theo hệ điều hành) + **framer-motion** cho chuyển cảnh, icon **lucide-react**.
- Là **PWA** (`vite-plugin-pwa` + Workbox): cài được lên màn hình chính, mở offline (giao diện, âm thanh, ảnh được cache sẵn; bộ từ lấy bản lưu gần nhất), kết quả ôn khi offline tự gửi lại khi có mạng.
- Khi có bản build mới, app hiện thông báo **"Có phiên bản mới — Cập nhật"** thay vì tự tải lại giữa lúc đang học.
- Cài app: *Cài đặt → Ứng dụng → Cài app* (Chrome/Edge/Android) hoặc Safari → Chia sẻ → *Thêm vào MH chính* (iPhone).
- Service worker chỉ chạy trên bản build (`npm run build && npm run preview`) hoặc GitHub Pages, không chạy ở `npm run dev`.

## Cách học với FSRS

- **Học Từ → Mới hôm nay**: xem trước các từ mới của hôm nay (số lượng = *Từ mới/ngày*, mặc định lấy `app_settings.words_per_day`).
- **Ôn Tập**: trắc nghiệm các từ *đến hạn* + từ mới. Kết quả được chấm thành mức FSRS:
  - sai → **Quên** (hỏi lại sau vài câu, rồi học lại),
  - đúng → **Tốt**, hoặc **Khó** nếu nghĩ quá 10 giây. Từ trả lời đúng coi như đã thuộc: không hỏi lại trong ngày học đó (hẹn sớm nhất sang ngày hôm sau).
  - Trả lời xong app chỉ báo Đúng / Sai rồi tự sang câu: 0,8 giây nếu đúng, 1,5 giây nếu sai.
- FSRS tự tính ngày ôn tiếp theo cho từng từ để giữ **mức nhớ mục tiêu** (mặc định 90%).
- Ngày học bắt đầu lúc **4:00 sáng**, nên học khuya vẫn tính vào hôm trước.
- Từ có `Status = 1` từ trước khi có FSRS được coi là "đã biết" và được rải lịch ôn trong 7 ngày đầu.
- Tiến độ lưu trên trình duyệt **và** đồng bộ lên Supabase (cột `status`, `srs`) → mở app ở máy khác vẫn tiếp tục đúng lịch ôn. Mất mạng thì kết quả nằm trong hàng đợi, có mạng lại tự gửi.

## Cài đặt

```bash
npm install
cp .env.example .env   # điền VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
npm run dev
```

| Lệnh | Mô tả |
|---|---|
| `npm run dev` | Chạy dev server |
| `npm run lint` | ESLint (phải 0 lỗi) |
| `npm run build` | Build vào `dist/` |
| `npm run deploy` | Lint + build + đẩy lên GitHub Pages |

## Deploy lên GitHub Pages

Địa chỉ: **https://nhamngahanh.github.io/Vocabulary/** (`base` trong `vite.config.js` phải trùng tên repo `Vocabulary`, phân biệt hoa thường).

**Cách 1 — Tự động bằng GitHub Actions (khuyên dùng)**: file `.github/workflows/deploy.yml` build & deploy mỗi lần push lên `master`.
1. GitHub → repo → **Settings → Pages → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → New repository secret**, thêm: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (giá trị lấy từ `.env`). Có thể xoá các secret cũ `VITE_SHEET_*`, `VITE_SCRIPT_*`.
3. `git push` → xem tiến trình ở tab **Actions** (~1–2 phút).

**Cách 2 — Từ máy bằng `gh-pages`**: `npm run deploy` (lint + build bằng `.env` trên máy rồi đẩy `dist/` lên nhánh `gh-pages`). Khi dùng cách này, chọn **Settings → Pages → Source: Deploy from a branch → `gh-pages` / root**. Chỉ dùng một trong hai cách.

> Biến `VITE_*` nằm trong file JS công khai sau khi build. Vì vậy chỉ dùng **anon key**; quyền của key này đã bị giới hạn bằng RLS (chỉ đọc và cập nhật tiến độ — xem SUPABASE.md).

## Dữ liệu trên Supabase

Xem **SUPABASE.md**: tạo bảng (`supabase/001_vocabulary_schema.sql`), nạp dữ liệu (`supabase/002_vocabulary_seed.sql`), phân quyền.

| Bảng | Nội dung |
|---|---|
| `vocabulary` | word, meaning, status, ipa, word_type, example, synonyms, antonyms, definitions[], srs, position (thứ tự học) |
| `app_settings` | start_date, words_per_day |

Nhập cả bộ từ từ file Excel/CSV: *Cài đặt → Nhập từ vựng* (cần chạy `supabase/003_import_words.sql` và đặt mã — xem SUPABASE.md). Sửa lẻ từng từ: **Supabase Dashboard → Table Editor → vocabulary** (đặt `position` để xếp thứ tự học), rồi bấm đồng bộ trong app.

## Cấu trúc mã

```
src/
  App.jsx            khung app: header, tab bar, toast, đồng bộ
  Settings.jsx       tab Cài đặt (mục tiêu, cài app, dữ liệu)
  Learn.jsx          học từ mới (flashcard, phát tự động)
  Review.jsx         kiểm tra trắc nghiệm
  Stats.jsx          thống kê
  PetCat.jsx, PetEngine.js, PetStateMachine.js   mèo cảnh
  components/        ui.jsx (Button, Chip, Segmented, RangeField…), FitText
  hooks/usePwa.js    service worker, cài app, trạng thái mạng
  hooks/useVocabData.js   tải + cache (stale-while-revalidate)
  hooks/useSrs.js    kết nối kho FSRS với React + ghi kết quả ôn
  lib/srs.js         FSRS: lưu thẻ, hàng đợi hôm nay, thống kê, sao lưu
  lib/supabase.js    client REST tối giản (PostgREST) — đọc theo trang 1000 dòng, PATCH, RPC
  lib/vocab.js       tải bảng vocabulary + app_settings, chuyển về dạng dữ liệu của app
  lib/syncQueue.js   hàng đợi offline gửi status/srs lên Supabase
  lib/importWords.js đọc file .xlsx/.csv → gọi hàm import_vocabulary
  ImportWords.jsx    hộp thoại nhập từ vựng
  lib/               config, cloze, tts, sound, random, prefs
```

## Phím tắt

- **Học từ**: `←`/`→` chuyển từ · `Space`/`Enter` lật thẻ · `P` phát tự động · `Esc` dừng phát
- **Ôn tập**: `1`–`4` chọn đáp án · `Enter`/`→` câu tiếp · `H`/`G`/`E` = Khó/Tốt/Dễ sau khi trả lời đúng

## Bảo mật

Biến `VITE_*` nằm trong bundle khi build, nên ai cũng xem được anon key. Điều đó an toàn vì RLS chỉ cho anon key **đọc** và **sửa cột `status`, `srs`** (không thêm/xoá/sửa từ được). Tuyệt đối không dùng `service_role` key trong app hay GitHub Secrets — xem [SUPABASE.md](SUPABASE.md).
