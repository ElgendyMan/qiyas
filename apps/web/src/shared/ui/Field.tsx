import type { InputHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { FieldError } from "./FieldError.js";

/** حقل نموذج بخصائص منطقية (ps/me) فيصح في الاتجاهين دون نسخ أنماط.
 * مع الخطأ يُعلَّم الحقل aria-invalid وتُربط رسالته aria-describedby فتعرف التقنيات المساعدة
 * الحقلَ المصاب لا الرسالةَ وحدها. */
export function Field({ label, hint, error, ...input }: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement> & { children?: ReactNode }) {
  const errorId = useId();
  const describedBy = error ? [input["aria-describedby"], errorId].filter(Boolean).join(" ") || undefined : input["aria-describedby"];
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input
        {...input}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`w-full rounded-lg border bg-white px-3 py-2 text-start text-slate-900 outline-none focus:ring-2 ${error ? "border-red-400 focus:border-red-500 focus:ring-red-100" : "border-slate-300 focus:border-sky-600 focus:ring-sky-200"}`}
      />
      {error ? <FieldError message={error} id={errorId} /> : null}
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}
