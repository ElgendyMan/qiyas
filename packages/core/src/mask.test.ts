import { describe, expect, it } from "vitest";
import { maskEmail, maskName, maskText } from "./mask.js";

describe("تقنيع السجلات", () => {
  it("البريد يفقد الوسط ويبقى طرفاه", () => {
    const masked = maskEmail("a.smith@company.com");
    expect(masked).not.toContain("smith");
    expect(masked.startsWith("a")).toBe(true);
    expect(masked.endsWith("m")).toBe(true);
    expect(masked).toContain("@");
    expect(masked).not.toMatch(/a\.smith@company\.com/);
  });

  it("نص يحوي بريدًا يُقنَّع كله", () => {
    const masked = maskText("duplicate key value violates unique constraint for a.smith@company.com and ziad.kamal@acme.io");
    expect(masked).not.toContain("a.smith@company.com");
    expect(masked).not.toContain("ziad.kamal@acme.io");
    expect(masked.match(/@/g)?.length).toBe(2);
  });

  it("الاسم يُختصر إلى حرف ونقط ونجوم", () => {
    const masked = maskName("محمد عبد الرحمن");
    expect(masked.startsWith("م")).toBe(true);
    expect(masked).not.toContain("عبد");
  });
});

describe("(المرحلة 3) تقنيع رموز الدخول في السجلات", () => {
  it("رمز دخول طويل (base64url) يُقنَّع في أي نص، والقصير يبقى", () => {
    const token = "A".repeat(43);
    const masked = maskText(`/api/apply/${token}`);
    expect(masked).toContain("AA******AA");
    expect(masked).not.toContain(token);
    // القصير (معرفات uuid قصيرة الأجزاء أو كلمات) لا يمسّه القناع
    expect(maskText("كلمة عادية")).toBe("كلمة عادية");
  });
});
