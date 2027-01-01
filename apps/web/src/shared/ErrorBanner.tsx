/** رسالة خطأ الواجهة بلغة المستخدم الحالية من الصيغة الموحدة، أو نصًا جاهزًا (ملخص أخطاء الحقول). */
import { useI18n } from "../i18n/index.js";
import { ApiClientError } from "./api.js";

export function ErrorBanner({ error, fallback, text }: { error?: unknown; fallback?: string; text?: string }) {
  const { t, lang } = useI18n();
  if (text) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{text}</p>;
  if (!error) return null;
  if (error instanceof ApiClientError) {
    const message = lang === "ar" ? error.shape.message_ar : error.shape.message_en;
    return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>;
  }
  return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{fallback ?? t("common.error")}</p>;
}
