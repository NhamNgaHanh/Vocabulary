// Hàng đợi đồng bộ tiến độ học lên Supabase.
// - Lưu trong localStorage nên không mất dữ liệu khi mất mạng / tải lại trang.
// - Gộp theo từ: mỗi dòng chỉ giữ lần cập nhật mới nhất (status + srs).
// - Gửi tuần tự, lỗi mạng thì dừng và thử lại khi có mạng hoặc sau 30 giây.
import { update, rpc, SupabaseError } from "./supabase";
import { isConfigured } from "./config";

const KEY = "vl-sync-queue-v2"; // v1 là hàng đợi cũ của Google Apps Script
const RETRY_MS = 30_000;

const listeners = new Set();
let flushing = false;
let retryTimer = null;

// Bỏ hàng đợi Apps Script cũ (định dạng khác, không còn nơi nhận).
try {
  localStorage.removeItem("vl-sync-queue-v1");
} catch {
  /* bỏ qua */
}

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

function write(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* private mode / hết dung lượng */
  }
  listeners.forEach((fn) => fn(items.length));
}

/** Lọc đúng dòng cần cập nhật: theo id nếu có, không thì theo position. */
const filterFor = (it) => (it.id != null ? `id=eq.${it.id}` : `position=eq.${it.position}`);

/**
 * Xếp hàng cập nhật tiến độ của một từ rồi thử gửi ngay.
 * `patch` gồm các cột được phép sửa: { status?: 0|1, srs?: object|null }.
 */
export function enqueueProgress(word, patch) {
  const id = word.Id ?? null;
  const key = id != null ? `id:${id}` : `pos:${word.Row}`;
  const items = read();
  const prev = items.find((it) => it.key === key);
  const next = { key, id, position: word.Row, word: word.Word, patch: { ...prev?.patch, ...patch }, ts: Date.now() };
  write([...items.filter((it) => it.key !== key), next]);
  flushQueue();
}

export async function flushQueue() {
  if (flushing || !isConfigured) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  flushing = true;
  clearTimeout(retryTimer);
  try {
    let items = read();
    while (items.length) {
      const head = items[0];
      try {
        await update("vocabulary", filterFor(head), head.patch);
      } catch (err) {
        // Lỗi dữ liệu (400/409/422: dòng đã bị xoá, giá trị không hợp lệ…) → bỏ mục đó, không chặn cả hàng đợi.
        if (!(err instanceof SupabaseError) || err.status >= 500 || err.status === 401 || err.status === 403) throw err;
        console.warn("[sync] bỏ qua mục lỗi:", head.word, err.message);
      }
      // Đọc lại: trong lúc chờ có thể đã có cập nhật mới cho chính từ này → chỉ xoá đúng mục vừa gửi.
      items = read().filter((it) => it.key !== head.key || it.ts !== head.ts);
      write(items);
    }
  } catch (err) {
    console.warn("[sync] tạm dừng, sẽ thử lại:", err.message);
    retryTimer = setTimeout(flushQueue, RETRY_MS);
  } finally {
    flushing = false;
  }
}

/** Đặt lại toàn bộ tiến độ trên Supabase (status = 0, srs = null). Trả về số dòng đã đổi. */
export const resetRemoteProgress = () => rpc("reset_progress");

export const pendingCount = () => read().length;

/** Đăng ký nhận số mục đang chờ; trả về hàm huỷ đăng ký. */
export function subscribeQueue(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Xoá các mục đang chờ (dùng khi reset toàn bộ). */
export function clearQueue() {
  write([]);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", flushQueue);
}
