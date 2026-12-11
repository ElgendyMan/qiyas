/** منطق صفحة الدعوات والروابط (US-C9 وUS-C10): ما لُصق أو رُفع إلى طلب إرسال، وتاريخ الانتهاء من حقل محلي. */
import type { SendInvitationsRequest } from "@qiyas/contracts";

/** سقفا مخطط الخادم التقنيان: مصفوفة البريدات وطول نص CSV. */
const MAX_EMAILS_ARRAY = 2000;
export const MAX_CSV_LENGTH = 200_000;

/** البريد كما لُصق: سطر أو فاصلة أو فاصلة منقوطة أو مسافة تفصل بين بريد وآخر؛ والفراغ الطرفي يُزال. */
export function splitPastedEmails(text: string): string[] {
  return text.split(/[\s,;]+/).map((item) => item.trim()).filter((item) => item.length > 0);
}

export interface InvitationDraft {
  mode: "paste" | "file";
  paste: string;
  fileText: string | null;
}

export type PreparedInvitations =
  | { field: "paste" | "file"; problem: "empty" | "tooBig"; request?: undefined }
  | { field: "paste" | "file"; problem?: undefined; request: SendInvitationsRequest };

/**
 * يحول المسودة إلى طلب الإرسال: اللصق مصفوفة بريدات (يُفحص كل منها في الخادم)، والملف نصه كاملًا كما هو.
 * الدفعة الأكبر من سقف المصفوفة تُرسل نصًا سطرًا لكل بريد، فيصلها رفض سقف الدفعة (200) مع إرشاد التقسيم
 * بدل خطأ مخطط عام — وما زاد على 200 يُرفض كله في الخادم قبل أي إرسال.
 */
export function prepareInvitations(draft: InvitationDraft, locale: "ar" | "en" | ""): PreparedInvitations {
  const language = locale === "ar" || locale === "en" ? { locale } : {};
  if (draft.mode === "file") {
    const text = draft.fileText ?? "";
    if (text.trim() === "") return { field: "file", problem: "empty" };
    if (text.length > MAX_CSV_LENGTH) return { field: "file", problem: "tooBig" };
    return { field: "file", request: { csv_text: text, ...language } };
  }
  const emails = splitPastedEmails(draft.paste);
  if (emails.length === 0) return { field: "paste", problem: "empty" };
  const list = emails.length <= MAX_EMAILS_ARRAY ? { emails } : { csv_text: emails.join("\n") };
  return { field: "paste", request: { ...list, ...language } };
}

/** قيمة حقل التاريخ المحلي (YYYY-MM-DDTHH:mm) إلى لحظة ISO بتوقيت المتصفح؛ والفارغ أو الفاسد null. */
export function localInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** لحظة إلى قيمة حقل التاريخ المحلي — لحدّ «أدنى تاريخ» في نموذج الرابط. */
export function localInputOf(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
