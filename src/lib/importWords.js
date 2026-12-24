// Đọc file Excel (.xlsx) / CSV chứa từ vựng → mảng dòng gửi lên hàm import_vocabulary.
// Thư viện đọc file chỉ được tải khi cần (dynamic import) để app không nặng thêm.
import { rpc } from "./supabase";

export const MAX_ROWS = 20000;

/** Tiêu đề cột được nhận (so sánh sau khi bỏ dấu, viết thường, bỏ ký tự đặc biệt). */
const ALIASES = {
  word: ["word", "words", "tu", "tuvung", "tumoi", "english", "tienganh", "term", "vocabulary", "vocab"],
  meaning: ["meaning", "meanings", "nghia", "nghiatiengviet", "tiengviet", "vietnamese", "translation", "dich", "ynghia"],
  status: ["status", "trangthai", "dathuoc", "learned"],
  ipa: ["ipa", "phienam", "pronunciation", "phatam"],
  word_type: ["type", "wordtype", "loaitu", "tuloai", "pos", "partofspeech"],
  example: ["example", "examples", "vidu", "cauvidu", "sentence"],
  synonyms: ["synonyms", "synonym", "dongnghia", "tudongnghia"],
  antonyms: ["antonyms", "antonym", "trainghia", "tutrainghia"],
  definitions: ["definitions", "definition", "dinhnghia", "giaithich"],
};

export const FIELD_LABELS = {
  word: "Từ",
  meaning: "Nghĩa",
  status: "Trạng thái",
  ipa: "IPA",
  word_type: "Loại từ",
  example: "Ví dụ",
  synonyms: "Đồng nghĩa",
  antonyms: "Trái nghĩa",
  definitions: "Định nghĩa",
};

/** Bố cục cột của file Vocabulary.xlsx gốc (dùng khi file không có dòng tiêu đề). */
const DEFAULT_LAYOUT = { word: 0, meaning: 1, status: 2, ipa: 5, word_type: 6, example: 7, synonyms: 8, antonyms: 9, definitions: 10 };

const TYPE_MAP = {
  n: "noun", noun: "noun", danhtu: "noun",
  v: "verb", verb: "verb", dongtu: "verb", phrasalverb: "phrase",
  adj: "adjective", adjective: "adjective", tinhtu: "adjective",
  adv: "adverb", adverb: "adverb", trangtu: "adverb",
  pron: "pronoun", pronoun: "pronoun", daitu: "pronoun",
  prep: "preposition", preposition: "preposition", gioitu: "preposition",
  conj: "conjunction", conjunction: "conjunction", lientu: "conjunction",
  interj: "interjection", interjection: "interjection", thantu: "interjection",
  det: "determiner", determiner: "determiner", hantu: "determiner",
  phr: "phrase", phrase: "phrase", idiom: "phrase", cumtu: "phrase", thanhngu: "phrase",
};

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

function cellText(v) {
  if (v == null) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return String(v).replace(/\r\n?/g, "\n").trim();
}

/** Tìm dòng tiêu đề trong 10 dòng đầu → { headerIndex, columns: {field: colIndex} } hoặc null. */
function detectHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const cols = {};
    const keys = (rows[r] ?? []).map(norm);
    keys.forEach((k, c) => {
      if (!k) return;
      for (const [field, list] of Object.entries(ALIASES)) {
        if (cols[field] == null && list.includes(k)) cols[field] = c;
      }
    });
    if (cols.word != null && cols.meaning != null) {
      // "Phonetic": trong file gốc cột K tên Phonetic nhưng chứa định nghĩa (đã có cột IPA riêng).
      const ph = keys.findIndex((k) => k === "phonetic" || k === "phonetics");
      if (ph >= 0) {
        if (cols.ipa != null && cols.definitions == null) cols.definitions = ph;
        else if (cols.ipa == null) cols.ipa = ph;
      }
      return { headerIndex: r, columns: cols };
    }
  }
  return null;
}

const toStatus = (v) => {
  const k = norm(v);
  return ["1", "10", "true", "x", "yes", "co", "dathuoc", "learned", "review"].includes(k) ? 1 : 0;
};

function toType(v) {
  const k = norm(v);
  if (!k) return { value: null, unknown: false };
  const t = TYPE_MAP[k];
  return { value: t ?? null, unknown: !t };
}

const cleanIpa = (v) => {
  const s = cellText(v);
  return /^n\/?a$/i.test(s) ? "" : s.replace(/^[/[]+|[/\]]+$/g, "").trim();
};

const splitDefinitions = (v) =>
  cellText(v)
    .split(/\s*\|\s*|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Chuyển mảng 2 chiều (dòng × cột) → kết quả xem trước. */
export function rowsToWords(table) {
  const rows = (table ?? []).filter((r) => Array.isArray(r));
  const header = detectHeader(rows);
  const columns = header?.columns ?? DEFAULT_LAYOUT;
  const start = header ? header.headerIndex + 1 : 0;
  const get = (row, field) => (columns[field] == null ? "" : row[columns[field]]);

  const words = [];
  const skipped = [];
  const seen = new Set();
  let duplicates = 0;
  let unknownTypes = 0;
  let sameWordDiffMeaning = 0;
  const wordCount = new Map();

  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    const line = i + 1; // số dòng như trong Excel
    const word = cellText(get(row, "word")).replace(/\s+/g, " ");
    const meaning = cellText(get(row, "meaning"));
    if (!word && !meaning && row.every((c) => cellText(c) === "")) continue; // dòng trống
    if (!word) {
      skipped.push({ line, reason: "Thiếu từ" });
      continue;
    }
    if (!/\p{L}/u.test(word)) {
      skipped.push({ line, reason: `Từ không hợp lệ: "${word}"` });
      continue;
    }
    if (!meaning) {
      skipped.push({ line, reason: `"${word}" thiếu nghĩa` });
      continue;
    }
    const key = `${word.toLowerCase()}\u0000${meaning.toLowerCase()}`;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    const lw = word.toLowerCase();
    wordCount.set(lw, (wordCount.get(lw) ?? 0) + 1);
    if (wordCount.get(lw) === 2) sameWordDiffMeaning++;

    const type = toType(get(row, "word_type"));
    if (type.unknown) unknownTypes++;
    words.push({
      word,
      meaning,
      status: toStatus(get(row, "status")),
      ipa: cleanIpa(get(row, "ipa")),
      word_type: type.value,
      example: cellText(get(row, "example")),
      synonyms: cellText(get(row, "synonyms")),
      antonyms: cellText(get(row, "antonyms")),
      definitions: splitDefinitions(get(row, "definitions")),
    });
  }

  if (words.length > MAX_ROWS) throw new Error(`File có ${words.length} từ — tối đa ${MAX_ROWS.toLocaleString("vi")} từ mỗi lần nhập`);

  return {
    words,
    skipped,
    duplicates,
    unknownTypes,
    sameWordDiffMeaning,
    hasHeader: Boolean(header),
    fields: Object.keys(columns).filter((f) => columns[f] != null && (header || words.some((w) => hasValue(w[f])))),
  };
}

const hasValue = (v) => (Array.isArray(v) ? v.length > 0 : v != null && v !== "" && v !== 0);

async function readCsv(file) {
  const { default: Papa } = await import("papaparse");
  let text = await file.text();
  text = text.replace(/^\uFEFF/, "");
  const res = Papa.parse(text, { skipEmptyLines: "greedy" });
  if (res.errors?.length && !res.data?.length) throw new Error(`CSV lỗi: ${res.errors[0].message}`);
  return res.data;
}

async function readXlsx(file) {
  const { default: readExcelFile } = await import("read-excel-file/universal-single-thread");
  const sheets = await readExcelFile(file);
  const first = sheets.find((s) => s.data?.some((r) => r.some((c) => c != null && c !== ""))) ?? sheets[0];
  if (!first) throw new Error("File Excel không có trang tính nào");
  return first.data;
}

/** Đọc file người dùng chọn → kết quả xem trước (xem rowsToWords). */
export async function parseWordFile(file) {
  const name = file.name.toLowerCase();
  if (file.size > 30 * 1024 * 1024) throw new Error("File quá lớn (tối đa 30 MB)");
  let table;
  if (name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt") || file.type === "text/csv") {
    table = await readCsv(file);
  } else if (name.endsWith(".xlsx")) {
    try {
      table = await readXlsx(file);
    } catch (err) {
      throw new Error(`Không đọc được file Excel (${err.message || "lỗi định dạng"})`, { cause: err });
    }
  } else if (name.endsWith(".xls")) {
    throw new Error("File .xls (Excel cũ) chưa được hỗ trợ — hãy lưu lại dưới dạng .xlsx hoặc .csv");
  } else {
    throw new Error("Chỉ hỗ trợ file .xlsx hoặc .csv");
  }
  const result = rowsToWords(table);
  if (!result.words.length) throw new Error("Không tìm thấy từ nào. File cần có cột Word (Từ) và Meaning (Nghĩa).");
  return result;
}

const PIN_ERRORS = {
  no_pin: "Chưa đặt mã nhập dữ liệu trên Supabase — chạy file supabase/003_import_words.sql rồi: select private.set_import_pin('mã của bạn');",
  locked: "Nhập sai mã quá nhiều lần. Thử lại sau 15 phút.",
};

/** Gửi lên Supabase. mode: "replace" | "append". */
export async function importVocabulary({ pin, words, mode, keepProgress }) {
  const res = await rpc("import_vocabulary", {
    p_pin: pin,
    p_rows: words,
    p_mode: mode,
    p_keep_progress: Boolean(keepProgress),
  });
  if (!res?.ok) {
    if (res?.error === "wrong_pin") {
      const err = new Error(res.remaining > 0 ? `Sai mã nhập dữ liệu (còn ${res.remaining} lần thử)` : "Sai mã nhập dữ liệu — đã bị khoá 15 phút");
      err.code = "wrong_pin";
      throw err;
    }
    throw new Error(PIN_ERRORS[res?.error] ?? "Nhập dữ liệu thất bại");
  }
  return res;
}

/** File CSV mẫu (có BOM để Excel mở đúng tiếng Việt). */
export function templateCsv() {
  const rows = [
    ["Word", "Meaning", "Status", "IPA", "Type", "Example", "Synonyms", "Antonyms", "Definitions"],
    ["attendee", "người tham dự", "0", "/əˌtɛnˈdiː/", "noun", "Each attendee will receive a badge.", "participant", "", "A person who is in attendance. | A visitor or participant of an event."],
    ["take place", "diễn ra", "0", "", "phrase", "The meeting will take place on Monday.", "happen, occur", "", "To happen, to occur."],
  ];
  const esc = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `\uFEFF${rows.map((r) => r.map(esc).join(",")).join("\r\n")}\r\n`;
}
