import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { X, FileSpreadsheet, FileDown, TriangleAlert, KeyRound, Loader2, CircleCheck } from "lucide-react";
import { Button, Chip, Segmented, Toggle } from "./components/ui";
import { cx } from "./lib/cx";
import { parseWordFile, importVocabulary, templateCsv, FIELD_LABELS } from "./lib/importWords";

const fmt = (n) => n.toLocaleString("vi");

/**
 * Hộp thoại nhập từ vựng từ Excel / CSV:
 * chọn file → xem trước → chọn "Thay toàn bộ" / "Thêm vào cuối" → nhập mã → gửi.
 * onBeforeImport: đẩy hết tiến độ đang chờ lên Supabase trước khi xoá.
 * onDone(result, options): app dọn kho FSRS / tải lại dữ liệu.
 */
export default function ImportWords({ total, online, onClose, onBeforeImport, onDone }) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("replace");
  const [keepProgress, setKeepProgress] = useState(true);
  const [pin, setPin] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !sending && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const pick = async (f) => {
    setFile(f);
    setPreview(null);
    setError("");
    setParsing(true);
    try {
      setPreview(await parseWordFile(f));
    } catch (err) {
      setError(err.message || "Không đọc được file");
    } finally {
      setParsing(false);
    }
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([templateCsv()], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "vocalearn-mau.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const submit = async () => {
    if (!preview || !pin.trim()) return;
    const n = preview.words.length;
    if (mode === "replace" && !window.confirm(`Xoá toàn bộ ${fmt(total)} từ hiện có và thay bằng ${fmt(n)} từ trong file?\nKhông thể hoàn tác.`)) return;
    setSending(true);
    setError("");
    try {
      await onBeforeImport?.();
      const result = await importVocabulary({ pin: pin.trim(), words: preview.words, mode, keepProgress: mode === "replace" && keepProgress });
      await onDone(result, { mode, keepProgress: mode === "replace" && keepProgress });
    } catch (err) {
      setError(err instanceof TypeError ? "Không có kết nối mạng" : err.message || "Nhập dữ liệu thất bại");
      if (err.code === "wrong_pin") setPin("");
      setSending(false);
    }
  };

  const n = preview?.words.length ?? 0;

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-sm sm:items-center sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={(e) => e.target === e.currentTarget && !sending && onClose()}
      data-pet-ignore
      data-modal
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        className="scroll-soft flex max-h-[92dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-t-[2rem] bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-pop sm:rounded-[2rem]"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", damping: 28, stiffness: 340 }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="import-title" className="font-display text-lg font-bold text-ink">
              Nhập từ vựng từ file
            </h2>
            <p className="text-xs text-muted">Excel (.xlsx) hoặc CSV — cần ít nhất cột Word và Meaning</p>
          </div>
          <button type="button" aria-label="Đóng" onClick={onClose} disabled={sending} className="tap grid size-9 place-items-center rounded-xl text-muted hover:bg-surface-2">
            <X size={18} />
          </button>
        </div>

        {/* Chọn file */}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={sending}
          className={cx(
            "tap flex items-center gap-3 rounded-2xl border-2 border-dashed p-4 text-left transition-colors",
            preview ? "border-good/40 bg-good-soft/50" : "border-line bg-surface-2 hover:border-brand/40",
          )}
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface text-brand shadow-card">
            {parsing ? <Loader2 size={22} className="animate-spin" /> : <FileSpreadsheet size={22} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink">{file ? file.name : "Chọn file .xlsx hoặc .csv"}</span>
            <span className="block text-xs text-muted">
              {parsing ? "Đang đọc file…" : preview ? `${fmt(n)} từ hợp lệ · bấm để chọn file khác` : "Dòng đầu là tiêu đề cột (Word, Meaning, IPA, Type, Example…)"}
            </span>
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) pick(f);
          }}
        />
        {!preview && (
          <button type="button" onClick={downloadTemplate} className="-mt-2 flex items-center gap-1.5 self-start px-1 text-xs font-semibold text-brand-ink hover:underline">
            <FileDown size={14} /> Tải file mẫu (CSV)
          </button>
        )}

        {/* Xem trước */}
        {preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {preview.fields.map((f) => (
                <Chip key={f} tone="brand">
                  {FIELD_LABELS[f]}
                </Chip>
              ))}
              {!preview.hasHeader && <Chip tone="warn">Không có dòng tiêu đề — đọc theo thứ tự cột A, B…</Chip>}
            </div>

            <div className="overflow-hidden rounded-2xl border border-line">
              <table className="w-full table-fixed text-left text-[13px]">
                <tbody>
                  {preview.words.slice(0, 5).map((w, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="w-2/5 truncate px-3 py-2 font-semibold text-ink">{w.word}</td>
                      <td className="truncate px-3 py-2 text-ink-2">{w.meaning}</td>
                      <td className="w-20 px-3 py-2 text-right text-[11px] text-muted">{w.word_type ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {n > 5 && <p className="bg-surface-2 px-3 py-1.5 text-center text-xs text-muted">… và {fmt(n - 5)} từ khác</p>}
            </div>

            {(preview.skipped.length > 0 || preview.duplicates > 0 || preview.unknownTypes > 0 || preview.sameWordDiffMeaning > 0) && (
              <ul className="space-y-1 rounded-2xl bg-warn-soft px-3.5 py-2.5 text-xs text-warn">
                {preview.duplicates > 0 && <li>• Bỏ {fmt(preview.duplicates)} dòng trùng hoàn toàn (cùng từ, cùng nghĩa)</li>}
                {preview.skipped.length > 0 && (
                  <li>
                    • Bỏ {fmt(preview.skipped.length)} dòng lỗi:{" "}
                    {preview.skipped
                      .slice(0, 3)
                      .map((s) => `dòng ${s.line} (${s.reason})`)
                      .join(", ")}
                    {preview.skipped.length > 3 ? "…" : ""}
                  </li>
                )}
                {preview.sameWordDiffMeaning > 0 && <li>• {fmt(preview.sameWordDiffMeaning)} từ xuất hiện nhiều lần với nghĩa khác nhau (vẫn giữ)</li>}
                {preview.unknownTypes > 0 && <li>• {fmt(preview.unknownTypes)} từ có loại từ không nhận ra → để trống</li>}
              </ul>
            )}

            {/* Cách nhập */}
            <Segmented
              id="import-mode"
              className="w-full"
              value={mode}
              onChange={setMode}
              items={[
                { value: "replace", label: "Xoá hết & thay mới" },
                { value: "append", label: "Thêm vào cuối" },
              ]}
            />
            {mode === "replace" ? (
              <>
                <p className="flex gap-2 rounded-2xl bg-bad-soft px-3.5 py-2.5 text-xs leading-relaxed text-bad">
                  <TriangleAlert size={16} className="mt-px shrink-0" />
                  <span>
                    Xoá toàn bộ <b>{fmt(total)}</b> từ đang có trên Supabase rồi nhập <b>{fmt(n)}</b> từ mới theo đúng thứ tự trong file.
                  </span>
                </p>
                <Toggle checked={keepProgress} onChange={setKeepProgress} label="Giữ tiến độ của từ trùng tên" hint="Từ đã học có trong file mới vẫn giữ lịch ôn FSRS. Tắt để học lại từ đầu." />
              </>
            ) : (
              <p className="rounded-2xl bg-info-soft px-3.5 py-2.5 text-xs leading-relaxed text-info">
                Thêm {fmt(n)} từ vào sau {fmt(total)} từ hiện có. Từ đã có (trùng cả từ và nghĩa) sẽ được bỏ qua.
              </p>
            )}

            {/* Mã */}
            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-ink">
                <KeyRound size={15} /> Mã nhập dữ liệu
              </span>
              <input
                type="password"
                autoComplete="current-password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder="Mã đã đặt trên Supabase"
                className="h-11 w-full rounded-2xl border border-line bg-surface-2 px-4 text-sm text-ink outline-none placeholder:text-muted focus:border-brand"
              />
            </label>
          </div>
        )}

        {error && <p className="rounded-2xl bg-bad-soft px-3.5 py-2.5 text-xs font-medium leading-relaxed text-bad">{error}</p>}

        {preview && (
          <Button variant={mode === "replace" ? "danger" : "primary"} size="lg" className="w-full" onClick={submit} disabled={sending || !pin.trim() || !online}>
            {sending ? <Loader2 size={18} className="animate-spin" /> : <CircleCheck size={18} />}
            {!online ? "Cần có mạng để nhập" : sending ? "Đang nhập…" : mode === "replace" ? `Xoá hết & nhập ${fmt(n)} từ` : `Thêm ${fmt(n)} từ`}
          </Button>
        )}
      </motion.div>
    </motion.div>
  );
}
