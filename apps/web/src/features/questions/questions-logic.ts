/** منطق تصفح قائمة الأسئلة: الفلاتر والبحث وترقيم الصفحات (US-C3) — مشترك بين التصفح وملتقط الباني. */
import { QUESTION_SECTIONS, QUESTION_TYPES, type QuestionListQuery, type QuestionSectionName, type QuestionType, SPECIALITIES, type SpecialityName } from "@qiyas/contracts";

export const PAGE_SIZE = 20;
const LANGS = ["ar", "en", "both"] as const;
const DIFFICULTIES = ["1", "2", "3"];

export const EMPTY_FILTERS = { speciality: "", section: "", type: "", difficulty: "", lang: "", q: "" } as const;
export type Filters = { [K in keyof typeof EMPTY_FILTERS]: string };
export type FilterKey = keyof Filters;

const clean = (value: unknown, allowed: readonly string[]): string => (typeof value === "string" && (allowed as readonly string[]).includes(value) ? value : "");

/** قيمة فلتر صالحة (من نموذج أو رابط) أو فارغة — فلا يصل للخادم طلب بقيمة خارج التعدادات. */
export function filterValue(key: FilterKey, value: unknown): string {
  switch (key) {
    case "speciality":
      return clean(value, SPECIALITIES);
    case "section":
      return clean(value, QUESTION_SECTIONS);
    case "type":
      return clean(value, QUESTION_TYPES);
    case "difficulty":
      return clean(value, DIFFICULTIES);
    case "lang":
      return clean(value, LANGS);
    default:
      return typeof value === "string" ? value.slice(0, 200) : "";
  }
}

/** استعلام القائمة من الفلاتر ورقم الصفحة: القيم الفارغة تُسقط، والبحث يُقص من طرفيه. */
export function listQuery(filters: Filters, page: number): QuestionListQuery {
  const query: QuestionListQuery = { page, page_size: PAGE_SIZE };
  if (filters.speciality) query.speciality = filters.speciality as SpecialityName;
  if (filters.section) query.section = filters.section as QuestionSectionName;
  if (filters.type) query.type = filters.type as QuestionType;
  if (filters.difficulty) query.difficulty = Number(filters.difficulty);
  if (filters.lang) query.lang = filters.lang as (typeof LANGS)[number];
  if (filters.q.trim()) query.q = filters.q.trim();
  return query;
}

/** فلتر أو رقم صفحة من رابط الصفحة؛ كل ما ليس صالحًا يعود للقيمة الافتراضية. */
export function filtersFromUrl(search: URLSearchParams): Filters {
  return Object.fromEntries((Object.keys(EMPTY_FILTERS) as FilterKey[]).map((key) => [key, filterValue(key, search.get(key))])) as Filters;
}

export function pageFromUrl(search: URLSearchParams): number {
  const raw = Number(search.get("page"));
  return Number.isInteger(raw) && raw >= 1 && raw <= 100_000 ? raw : 1;
}

/** رابط الصفحة بما يحفظ الفلاتر ورقم الصفحة: العودة من التعديل تجدها كما تركت. */
export function listUrl(source: "bank" | "company", query: QuestionListQuery): string {
  const params = new URLSearchParams({ source });
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || key === "page_size") continue;
    params.set(key, String(value));
  }
  return `/questions?${params.toString()}`;
}
