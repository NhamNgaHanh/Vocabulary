// Đọc bộ từ vựng từ Supabase (bảng vocabulary + app_settings) và chuyển về
// đúng dạng dữ liệu mà phần còn lại của app đang dùng.
import { selectAll, rest } from "./supabase";
import { DEFAULT_WORDS_PER_DAY } from "./config";

const COLUMNS = "id,position,word,meaning,status,ipa,word_type,example,synonyms,antonyms,definitions,srs";
const clean = (s) => (s == null ? "" : String(s).trim());

/** Một dòng của bảng vocabulary → đối tượng từ dùng trong app. */
export function mapRow(r) {
  return {
    Id: r.id,
    Row: r.position, // thứ tự học từ mới (giữ tên "Row" cho tương thích)
    Word: clean(r.word),
    Meaning: clean(r.meaning),
    Status: String(r.status ?? 0),
    IPA: clean(r.ipa).replace(/^\/+|\/+$/g, ""),
    Type: clean(r.word_type).toLowerCase(),
    Example: clean(r.example),
    Synonyms: clean(r.synonyms),
    Antonyms: clean(r.antonyms),
    Notes: (r.definitions ?? []).map((d) => clean(d)).filter(Boolean),
    Srs: r.srs ? JSON.stringify(r.srs) : "", // trạng thái FSRS đã lưu trên Supabase
  };
}

export async function fetchVocab(signal) {
  const [rows, settings] = await Promise.all([
    selectAll("vocabulary", { select: COLUMNS, order: "position.asc,id.asc", signal }),
    rest("app_settings?select=start_date,words_per_day&id=eq.1", { signal }).then(({ data }) => data?.[0] ?? null),
  ]);
  const perDay = Number(settings?.words_per_day);
  return {
    words: rows.map(mapRow).filter((w) => w.Word && w.Meaning),
    settings: {
      startDate: settings?.start_date ?? "",
      wordsPerDay: Number.isFinite(perDay) && perDay > 0 ? perDay : DEFAULT_WORDS_PER_DAY,
    },
  };
}
