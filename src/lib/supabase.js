// Client REST tối giản cho Supabase (PostgREST) — không cần thư viện @supabase/supabase-js.
// Chỉ dùng anon key: quyền đã được giới hạn bằng RLS trong supabase/001_vocabulary_schema.sql.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config";

const PAGE = 1000; // Supabase trả tối đa 1000 dòng mỗi lần → tải theo trang

// Key mới dạng "sb_publishable_…" không phải JWT → chỉ gửi ở header `apikey`
// (gửi kèm "Authorization: Bearer sb_…" sẽ bị Supabase từ chối vì không xác minh được JWT).
// Key anon kiểu cũ (JWT, bắt đầu bằng "eyJ") thì gửi cả hai header như trước.
const AUTH_HEADER = SUPABASE_ANON_KEY.startsWith("eyJ") ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {};

/** Dịch lỗi PostgREST sang thông báo dễ hiểu. */
function explain(status, body) {
  const msg = body?.message || body?.hint || body?.error || "";
  if (status === 401 || /jwt|api key|apikey/i.test(msg)) return "key sai hoặc đã bị đổi — kiểm tra VITE_SUPABASE_ANON_KEY (publishable key hoặc anon key)";
  if (status === 404 || body?.code === "42P01" || body?.code === "PGRST205" || body?.code === "PGRST202")
    return "chưa có bảng/hàm trên Supabase — chạy file supabase/001_vocabulary_schema.sql";
  if (status === 403 || body?.code === "42501") return "không có quyền — chạy lại file supabase/001_vocabulary_schema.sql để cấp quyền";
  return msg || `HTTP ${status}`;
}

export class SupabaseError extends Error {
  constructor(status, body) {
    super(`Supabase ${status}: ${explain(status, body)}`);
    this.status = status;
    this.body = body;
  }
}

/** Gọi REST API. `path` dạng "vocabulary?select=*". */
export async function rest(path, { method = "GET", body, headers = {}, signal } = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    signal,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      ...AUTH_HEADER,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new SupabaseError(res.status, data);
  return { data, res };
}

/** Đọc toàn bộ một bảng (tự phân trang theo 1000 dòng). */
export async function selectAll(table, { select = "*", order, signal } = {}) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const q = `${table}?select=${encodeURIComponent(select)}${order ? `&order=${order}` : ""}&offset=${from}&limit=${PAGE}`;
    const { data } = await rest(q, { signal });
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/** Cập nhật các dòng khớp `filter` (vd. "position=eq.12"). Trả về số dòng đã đổi. */
export async function update(table, filter, patch) {
  const { data } = await rest(`${table}?${filter}&select=id`, {
    method: "PATCH",
    body: patch,
    headers: { Prefer: "return=representation" },
  });
  return Array.isArray(data) ? data.length : 0;
}

/** Gọi hàm (RPC) trong Postgres, vd. rpc("reset_progress"). */
export async function rpc(fn, args = {}) {
  const { data } = await rest(`rpc/${fn}`, { method: "POST", body: args });
  return data;
}
