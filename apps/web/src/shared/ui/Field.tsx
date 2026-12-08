import type { InputHTMLAttributes, ReactNode } from "react";

/** حقل نموذج بخصائص منطقية (ps/me) فيصح في الاتجاهين دون نسخ أنماط. */
export function Field({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement> & { children?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input
        {...input}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200"
      />
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}
