// Cấu hình đọc từ biến môi trường (.env trên máy, GitHub Secrets khi deploy).
// Lưu ý: biến VITE_* được nhúng vào bundle khi build — chỉ dùng anon key (công khai),
// KHÔNG BAO GIỜ đặt service_role key ở đây.
const env = import.meta.env;

// Làm sạch giá trị: bỏ khoảng trắng/xuống dòng và dấu ngoặc kép thừa khi dán vào GitHub Secrets.
const clean = (v) => String(v ?? "").trim().replace(/^["']|["']$/g, "").trim();

/** Ví dụ: https://abcdefghijkl.supabase.co (Project Settings → API → Project URL) */
export const SUPABASE_URL = clean(env.VITE_SUPABASE_URL).replace(/\/+$/, "");
/** Project Settings → API → anon public key */
export const SUPABASE_ANON_KEY = clean(env.VITE_SUPABASE_ANON_KEY);

export const DEFAULT_WORDS_PER_DAY = 20;

/** Đường dẫn tới file trong /public, tự thêm `base` của Vite (vd. /Vocabulary/). */
export const publicUrl = (path) => `${env.BASE_URL}${path.replace(/^\//, "")}`;

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
