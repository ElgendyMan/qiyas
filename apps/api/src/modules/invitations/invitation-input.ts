/** إدخال الدعوات (US-C9): قائمة بريد لصقًا أو نص ملف CSV — فحص الصياغة وتكرار الدفعة وحد الدفعة قبل أي إرسال. */
import { ERROR_CODES, MAX_INVITATION_BATCH, type FieldIssue } from "@qiyas/contracts";
import { DomainError } from "../../shared/domain-error.js";

/** صيغة البريد نفسها المفروضة في قاعدة البيانات على المرشحين وأعضاء الفريق (Constraints). */
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const MAX_EMAIL_LENGTH = 254;

export function isEmail(value: string): boolean {
  return value.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(value);
}

/** يزيل الفراغ الطرفي ويصغّر الحروف: المتقدم نفسه بالبريد نفسه أياً كانت حالة أحرفه. */
export const normalizeEmail = (raw: string): string => raw.trim().toLowerCase();

/** اسم العرض الافتراضي لمتقدم وصل بريده فقط: الجزء قبل @ — كما في دعوة عضو الفريق (المعلم الأول). */
export const nameFromEmail = (email: string): string => email.split("@")[0].slice(0, 80) || "متقدم";

const HEADER_NAMES = new Set([
  "email",
  "e-mail",
  "email address",
  "mail",
  "candidate_email",
  "البريد",
  "بريد",
  "البريد الإلكتروني",
  "البريد الالكتروني",
  "البريد الإلكترونى",
  "الايميل",
  "الإيميل",
]);

export interface ParsedEmailList {
  /** قيم العمود كما كُتبت (بفراغه الطرفي فقط) — الفحص والتهذيب في مرحلة لاحقة. */
  values: string[];
  /** عمود البريد: بالاسم إن وُجد في صف العناوين، وإلا العمود الأكثر احتواءً على @ (الأول عند التعادل). */
  column: number;
  skippedHeader: boolean;
}

function splitCells(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        // علامتان متتاليتان داخل حقل مقتبس = علامة اقتباس واحدة
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim().length > 0) ?? "";
  // إكسل في البيئات العربية يفصل بـ«;» والملفات المصدَّرة قد تكون بجدول — يُختار الفاصل الأكثر تكرارًا في أول سطر
  return ([",", ";", "\t"] as const).map((delimiter) => ({ delimiter, count: firstLine.split(delimiter).length - 1 })).sort((a, b) => b.count - a.count)[0].delimiter;
}

/** يقرأ قائمة بريد من نص CSV: عمود email (أو ما يماثله بالعربية) وإلا العمود الأكثر احتواءً على بريد. */
export function parseEmailList(text: string): ParsedEmailList {
  const rows = splitCells(text.replace(/^\uFEFF/, ""), detectDelimiter(text));
  const width = Math.max(1, ...rows.map((cells) => cells.length));
  const hits = new Array<number>(width).fill(0);
  for (const cells of rows) {
    for (const [index, cell] of cells.entries()) {
      if (cell.includes("@")) hits[index] += 1;
    }
  }
  const byName = (rows[0] ?? []).findIndex((cell) => HEADER_NAMES.has(cell.trim().toLowerCase()));
  const column = byName !== -1 ? byName : hits.indexOf(Math.max(...hits));
  // الصف الأول عنوان إن لم يكن بريدًا وكانت الصفوف التالية ببريد
  const skippedHeader = byName !== -1 || (!(rows[0]?.[column] ?? "").includes("@") && hits[column] > 0);
  const values: string[] = [];
  for (const cells of rows.slice(skippedHeader ? 1 : 0)) {
    const value = (cells[column] ?? "").trim();
    if (value) values.push(value);
  }
  return { values, column, skippedHeader };
}

export interface CollectedEmails {
  /** بريد مُهذَّب (فراغ أطراف وحروف صغيرة) بلا تكرار داخل الدفعة. */
  emails: string[];
  /** حقل الطلب الذي جاءت منه — لرسالة الخطأ عند الحقل نفسه. */
  field: "emails" | "csv_text";
}

function emptyError(field: "emails" | "csv_text"): DomainError {
  const issue: FieldIssue = { field, message_ar: "أضف بريدًا واحدًا على الأقل.", message_en: "Add at least one email address." };
  return new DomainError(ERROR_CODES.VALIDATION, { fields: [field], field_errors: [issue] });
}

function invalidError(field: "emails" | "csv_text", invalid: string[]): DomainError {
  const unique = [...new Set(invalid)];
  const shown = unique.slice(0, 3).join("، ");
  const shownEn = unique.slice(0, 3).join(", ");
  const rest = unique.length > 3 ? ` و${unique.length - 3} آخر` : "";
  const restEn = unique.length > 3 ? ` and ${unique.length - 3} more` : "";
  const issue: FieldIssue = {
    field,
    message_ar: `بريد غير صالح: ${shown}${rest}. الصيغة: name@example.com`,
    message_en: `Invalid email: ${shownEn}${restEn}. Use the form name@example.com`,
  };
  return new DomainError(ERROR_CODES.VALIDATION, { fields: [field], field_errors: [issue], invalid });
}

/** يحول الطلب إلى قائمة بريد صالحة، أو يرفض الدفعة كلها قبل أي إرسال (سقف الدفعة، ثم الصياغة). */
export function collectInvitationEmails(body: { emails?: string[]; csv_text?: string }): CollectedEmails {
  const field: "emails" | "csv_text" = body.emails !== undefined ? "emails" : "csv_text";
  const raw = body.emails !== undefined ? body.emails : parseEmailList(body.csv_text ?? "").values;
  // ما زاد عن 200 يُرفض كله مع إرشاد التقسيم — لا يُرسل جزء ويُترك آخر
  if (raw.length > MAX_INVITATION_BATCH) {
    throw new DomainError(ERROR_CODES.BATCH_TOO_LARGE, { max: MAX_INVITATION_BATCH, received: raw.length });
  }
  if (raw.length === 0) throw emptyError(field);
  const normalized = raw.map(normalizeEmail);
  const invalid = normalized.filter((email) => !isEmail(email));
  if (invalid.length > 0) throw invalidError(field, invalid);
  return { emails: [...new Set(normalized)], field };
}
