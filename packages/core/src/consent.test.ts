import { describe, expect, it } from "vitest";
import { CONSENT_TEXT } from "./consent.js";

describe("نص الموافقة قبل بدء الاختبار (US-R2 وUS-R7)", () => {
  it("يعدد باللغتين ما يُسجَّل أو يُقيَّد: مغادرة الصفحة وعدّها، وملء الشاشة وخروجه، والنسخ واللصق، والوقت من الخادم، والحفظ التلقائي", () => {
    expect(CONSENT_TEXT.ar).toMatch(/مغادرة/);
    expect(CONSENT_TEXT.ar).toMatch(/تُعدّ/);
    expect(CONSENT_TEXT.ar).toMatch(/ملء الشاشة/);
    expect(CONSENT_TEXT.ar).toMatch(/خروجي منها يُسجَّل/);
    expect(CONSENT_TEXT.ar).toMatch(/النسخ واللصق معطلان/);
    expect(CONSENT_TEXT.ar).toMatch(/الخادم/);
    expect(CONSENT_TEXT.ar).toMatch(/تلقائي/);
    expect(CONSENT_TEXT.en).toMatch(/leaving/i);
    expect(CONSENT_TEXT.en).toMatch(/counted/i);
    expect(CONSENT_TEXT.en).toMatch(/full screen/i);
    expect(CONSENT_TEXT.en).toMatch(/leaving full screen is recorded/i);
    expect(CONSENT_TEXT.en).toMatch(/Copy and paste are disabled/i);
    expect(CONSENT_TEXT.en).toMatch(/server clock/i);
    expect(CONSENT_TEXT.en).toMatch(/saved automatically/i);
  });

  it("النصان نصان مكتملان بلغتين مختلفتين", () => {
    expect(CONSENT_TEXT.ar.trim().length).toBeGreaterThan(100);
    expect(CONSENT_TEXT.en.trim().length).toBeGreaterThan(100);
    expect(CONSENT_TEXT.ar).not.toBe(CONSENT_TEXT.en);
  });
});
