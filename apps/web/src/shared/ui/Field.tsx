import type { InputHTMLAttributes, ReactNode } from "react";
import { FieldError } from "./FieldError.js";

/** حقل نموذج بخصائص منطقية (ps/me) فيصح في الاتجاهين دون نسخ أنماط. */
export function Field({ label, hint, error, ...input }: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement> & { children?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input
        {...input}
        className={`w-full rounded-lg border bg-white px-3 py-2 text-start text-slate-900 outline-none focus:ring-2 ${error ? "border-red-400 focus:border-red-500 focus:ring-red-100" : "border-slate-300 focus:border-sky-600 focus:ring-sky-200"}`}
      />
      {error ? <FieldError message={error} /> : null}
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}
