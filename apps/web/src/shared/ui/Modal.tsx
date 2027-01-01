import { type ReactNode, useEffect, useRef } from "react";
import { useI18n } from "../../i18n/index.js";

/** نافذة فوق المحتوى: تغلق بزر الإغلاق أو Esc أو نقرة على الخلفية؛ تُمرَّر داخلها إن طالت.
 * إدارة تركيز كاملة (US-UX): التركيز يدخل النافذة عند فتحها ويعود إلى ما قبلها عند إغلاقها،
 * وTab محصور داخلها، وتمرير الخلفية مقفول — فلا يبقى مستخدم لوحة مفاتيح خلف الطبقة. */
export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);

  // تركيز أولي وإعادة تركيز عند الفك، وقفل تمرير الخلفية طوال عمر النافذة
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    dialogRef.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      // حصر Tab داخل النافذة: آخر عنصر يلف إلى الأول، والعكس بالعكس مع Shift
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = [
        ...dialog.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
        ),
      ];
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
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
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`max-h-[92dvh] w-full ${wide ? "max-w-5xl" : "max-w-3xl"} overflow-y-auto rounded-2xl bg-white p-4 shadow-xl outline-none sm:p-6`}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-lg font-bold">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="-m-1 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
