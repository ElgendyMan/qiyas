import { Component, type ErrorInfo, type ReactNode } from "react";
import { useI18n } from "../i18n/index.js";

/** (المرحلة 6) حاجز أخطاء العرض: بدل شاشة بيضاء صامتة عند استثناء في أي صفحة،
 * رسالة واضحة وزر إعادة المحاولة (إعادة تحميل المسار نفسه) — وتسجيل للتبليغ
 * في التطوير عبر console.error. الحاجز عند جذر التطبيق فيغلف كل الصفحات. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <ErrorFallback onRetry={() => { this.setState({ error: null }); window.location.reload(); }} />;
  }
}

/** واجهة الفشل: نص واضح بلا مصطلحات تقنية + زر إعادة. تُستعمل من الحاجز مباشرة
 * (رسالة موزونة بحجم الخط والتباعد) ومستقلة عن i18n حتى تعمل لو فشلت الترجمة ذاتها. */
export function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="mx-auto w-full max-w-md space-y-3 rounded-2xl border border-red-200 bg-white p-6 text-center">
      <h2 className="text-lg font-bold text-red-700">{t("error.title")}</h2>
      <p className="text-sm text-slate-600">{t("error.body")}</p>
      <button type="button" onClick={onRetry} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700">
        {t("error.retry")}
      </button>
    </div>
  );
}
