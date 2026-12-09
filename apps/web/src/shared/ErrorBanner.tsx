/** رسالة خطأ الواجهة بلغة المستخدم الحالية من الصيغة الموحدة، أو نصًا جاهزًا (ملخص أخطاء الحقول). */
import { ApiClientError } from "./api.js";

export function ErrorBanner({ error, fallbackAr, text }: { error?: unknown; fallbackAr?: string; text?: string }) {
  if (text) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{text}</p>;
  if (!error) return null;
  if (error instanceof ApiClientError) {
    const message = document.documentElement.dir === "rtl" ? error.shape.message_ar : error.shape.message_en;
    return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>;
  }
  return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{fallbackAr ?? "حدث خطأ؛ حاول مرة أخرى."}</p>;
}
