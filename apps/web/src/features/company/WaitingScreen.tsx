import { useI18n } from "../../i18n/index.js";

/** شاشة الانتظار (US-C1): الشركة قيد المراجعة اليدوية — لا إنشاء اختبارات ولا دعوات قبل التفعيل. */
export function WaitingScreen({ companyName }: { companyName: string }) {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-md space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
      <h2 className="text-lg font-bold text-amber-800">{t("waiting.title")}</h2>
      <p className="text-sm text-amber-700">{t("waiting.body", { company: companyName })}</p>
      <p className="text-xs text-amber-600">{t("waiting.note")}</p>
    </div>
  );
}
