import { useEffect, useState, useSyncExternalStore } from "react";
import { srsStore, reviewWord, statusForCard, markStatusSent } from "../lib/srs";
import { enqueueProgress } from "../lib/syncQueue";

/** Re-render khi dữ liệu FSRS thay đổi (kể cả từ tab khác). Trả về số phiên bản. */
export const useSrsVersion = () => useSyncExternalStore(srsStore.subscribe, srsStore.getSnapshot, () => 0);

/** Thời gian hiện tại, tự cập nhật mỗi phút (để qua 4:00 sáng là sang ngày học mới). */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    const onVisible = () => document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs]);
  return now;
}

/**
 * Ghi một lần ôn vào FSRS và xếp hàng đồng bộ lên Supabase (bảng vocabulary):
 * - status: 1 khi từ vào giai đoạn ôn dài hạn, 0 khi chưa/bị quên;
 * - srs: toàn bộ trạng thái FSRS → máy khác mở app sẽ nhận lịch ôn mới nhất.
 */
export function recordReview(word, rating) {
  const res = reviewWord(word, rating);
  const status = statusForCard(res.card);
  enqueueProgress(word, { status: Number(status), srs: res.stored });
  markStatusSent(word, status);
  return res;
}
