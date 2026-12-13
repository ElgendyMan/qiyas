/**
 * تصدير جدول المقارنة CSV (US-C14 والبند 9): ترميز UTF-8 مع BOM فيفتح الملف سليمًا في Excel
 * بلا طابور نص مشوَّه، مع اقتباس الحقول التي تحمل فاصلة أو محرفًا جديدًا أو علامة اقتباس.
 */

/** بادئة BOM التي بها يتعرف Excel على الترميز UTF-8. */
export const CSV_BOM = "﻿";

/** يحوّل قيمة خلية إلى نص CSV: القيمة الفارغة سطر فارغ لا «null».
 * (المرحلة 3) حقن الصيغ (CSV injection): أي خلية نصية تبدأ بـ= أو + أو - أو @ أو Tab أو CR
 * تُسبَق بعلامة ' — فلا تفسّرها الجداول كصيغة تُنفَّذ (بيانات المتقدمين مجال هجوم مباشر). */
function cell(value: string | number | boolean | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  const needsQuote = /[",\r\n]/.test(text);
  const dangerous = /^[=+\-@\t\r]/.test(text);
  const guarded = dangerous ? `'${text}` : text;
  return needsQuote || dangerous ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

/** يبني ملف CSV كاملًا: BOM ثم صف العناوين ثم الصفوف، بفاصل الأسطر القياسي CRLF. */
export function toCsv(headers: readonly string[], rows: readonly (readonly (string | number | boolean | null | undefined)[])[]): string {
  const line = (cells: readonly (string | number | boolean | null | undefined)[]) => cells.map(cell).join(",");
  return `${CSV_BOM}${line(headers)}\r\n${rows.map((row) => line(row)).join("\r\n")}\r\n`;
}

/** النسبة كنص مضبوط: 82 لا 82.0000 — فالمقارنة تُقرأ بالمئات الصحيحة غالبًا. */
export function csvNumber(value: number | null | undefined): number | string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  return Math.round(value * 100) / 100;
}
