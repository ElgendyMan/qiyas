import type { ReactNode } from "react";

const TONES = {
  slate: "bg-slate-100 text-slate-600",
  sky: "bg-sky-50 text-sky-700",
  amber: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700",
  green: "bg-green-50 text-green-700",
} as const;

/** وسم صغير: حالة الاختبار، «ينقص حقل»، «مستخدم»، مصدر السؤال… */
export function Badge({ tone = "slate", children, title }: { tone?: keyof typeof TONES; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}
