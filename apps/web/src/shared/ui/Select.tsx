import type { SelectHTMLAttributes } from "react";
import { useId } from "react";
import { FieldError } from "./FieldError.js";

const BASE = "w-full rounded-lg border bg-white px-3 py-2 text-start text-slate-900 outline-none focus:ring-2";
const PLAIN = "border-slate-300 focus:border-sky-600 focus:ring-sky-200";
const INVALID = "border-red-400 focus:border-red-500 focus:ring-red-100";

/** قائمة اختيار بخصائص منطقية؛ error يعرض الرسالة عندها ويُعلِّم القائمة aria-invalid
 * ويَربطها بها aria-describedby. القائمة عنصر مباشر داخل label: بوابة AT تقرأ التسمية
 * من إحاطتها بالمتحكم (وتريها أدوات الفحص الثابتة). */
export function Select({ label, hint, error, className, children, ...select }: { label?: string; hint?: string; error?: string; className?: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const errorId = useId();
  const classes = `${BASE} ${error ? INVALID : PLAIN}`;
  const invalidProps = {
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": error ? errorId : undefined,
  };
  // بلا تسمية تكون القائمة مجرد عنصر تحكم (أشرطة الفلاتر)
  if (!label) {
    return (
      <div className={className}>
        <select {...select} {...invalidProps} className={classes}>
          {children}
        </select>
        {error ? <FieldError message={error} id={errorId} /> : null}
      </div>
    );
  }
  return (
    <label className={`block ${className ?? ""}`}>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <select {...select} {...invalidProps} className={classes}>
        {children}
      </select>
      {error ? <FieldError message={error} id={errorId} /> : null}
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}
