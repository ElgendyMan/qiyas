import { type ReactNode, useEffect } from "react";
import { useI18n } from "../../i18n/index.js";

/** نافذة فوق المحتوى: تغلق بزر الإغلاق أو Esc أو نقرة على الخلفية؛ تُمرَّر داخلها إن طالت. */
export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // نقرة الخلفية تُغلق عند الضغط عليها هي نفسها لا على ابن فيها (target === currentTarget): فلا تُغلق
  // النافذة بسحب تحديد نص من داخلها ينتهي خارجها — كان click يقع على الأبوّة المشتركة فتُغلق بالنص المحدد
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-3 sm:items-center sm:p-6"
      role="presentation"
      onPointerDown={(event) => {
        if (event.button === 0 && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[92dvh] w-full ${wide ? "max-w-5xl" : "max-w-3xl"} overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:p-6`}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-lg font-bold">{title}</h3>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="rounded-lg border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
