import { describe, expect, it } from "vitest";
import { BANK_ID_NAMESPACE, bankQuestionId, isUuid, stableUuid } from "./ids.js";

/** نطاق DNS المعياري من RFC 9542 — للقيم المرجعية. */
const DNS_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

describe("معرفات البنك الثابتة", () => {
  it("القيمة المرجعية: UUIDv5 لـ www.example.com في نطاق DNS كما يحسبها مقياس RFC 9542", () => {
    expect(stableUuid(DNS_NAMESPACE, "www.example.com")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("حتمية: الاسم والنطاق نفسهما يعطيان المعرف نفسه؛ واختلاف أي منهما يعطي معرفًا آخر", () => {
    const first = stableUuid(BANK_ID_NAMESPACE, "frontend/tech-01");
    expect(stableUuid(BANK_ID_NAMESPACE, "frontend/tech-01")).toBe(first);
    expect(stableUuid(BANK_ID_NAMESPACE, "frontend/tech-02")).not.toBe(first);
    expect(stableUuid(DNS_NAMESPACE, "frontend/tech-01")).not.toBe(first);
  });

  it("نطاق البنك نفسه UUIDv5 للاسم qiyas.bank.v1 في نطاق DNS", () => {
    expect(BANK_ID_NAMESPACE).toBe("84a018d4-0de5-561d-a851-0d8db7c21760");
  });

  it("معرف سؤال البنك يساوي UUIDv5 لنطاق البنك ومفتاحه (قيمة مرجعية محسوبة بمكتبة معيارية)", () => {
    expect(bankQuestionId("frontend:tech-01")).toBe("074d9071-b2a4-5e9e-a722-7487d73bfb9e");
    expect(bankQuestionId("support:tech-01")).not.toBe(bankQuestionId("sales:tech-01"));
    expect(bankQuestionId("frontend:a:b")).toBe(stableUuid(BANK_ID_NAMESPACE, "frontend/a:b"));
  });

  it("صيغة UUID صحيحة بنسخة 5 ومتغير RFC، ونطاق غير صحيح يُرفض", () => {
    for (const name of ["a", "frontend/log-12", "sales/beh-09"]) {
      expect(stableUuid(BANK_ID_NAMESPACE, name)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(() => stableUuid("qiyas.bank.v1", "frontend/tech-01")).toThrow();
  });

  it("isUuid يقبل الصيغة ويرفض ما ليس معرفًا", () => {
    expect(isUuid(bankQuestionId("frontend:tech-01"))).toBe(true);
    expect(isUuid("11111111-1111-4111-8111-111111111111")).toBe(true);
    for (const value of ["", "abc", "11111111-1111-4111-8111-11111111111g", 42, null, undefined]) {
      expect(isUuid(value)).toBe(false);
    }
  });
});
