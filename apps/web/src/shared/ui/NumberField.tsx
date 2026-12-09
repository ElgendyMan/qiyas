import type { InputHTMLAttributes } from "react";
import { Field } from "./Field.js";

/** حقل رقمي: قيمته نص في النموذج ويحوله المنطق المشترك عند الحفظ (بلا تحويل صامت للأنواع). */
export function NumberField({ className, ...props }: { label: string; hint?: string; error?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <div className={className}>
      <Field {...props} type="number" inputMode="numeric" dir="ltr" />
    </div>
  );
}
