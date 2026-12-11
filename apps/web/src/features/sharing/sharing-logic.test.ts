import { describe, expect, it } from "vitest";
import { localInputOf, localInputToIso, prepareInvitations, splitPastedEmails } from "./sharing-logic.js";

describe("تقسيم البريدات الملصوقة", () => {
  it("يفصل بسطر أو فاصلة أو فاصلة منقوطة أو مسافة، ويزول الفراغ الطرفي والسطور الفارغة", () => {
    expect(splitPastedEmails("a@x.com\nb@y.com, c@z.com;d@w.com\ne@v.com")).toEqual(["a@x.com", "b@y.com", "c@z.com", "d@w.com", "e@v.com"]);
    expect(splitPastedEmails("  a@x.com  ,  \n ")).toEqual(["a@x.com"]);
    expect(splitPastedEmails("")).toEqual([]);
  });

  it("يبقي صيغة كل بريد كما كُتبت: فحصها وتصغير حروفها في الخادم", () => {
    expect(splitPastedEmails("Sara@X.com, sam@y.com")).toEqual(["Sara@X.com", "sam@y.com"]);
  });
});

describe("تحويل مسودة الدعوات إلى طلب", () => {
  it("اللصق مصفوفة بريدات، واللغة معها إن اختيرت", () => {
    const paste = { mode: "paste" as const, paste: "a@x.com\nb@y.com", fileText: null };
    expect(prepareInvitations(paste, "en")).toEqual({ field: "paste", request: { emails: ["a@x.com", "b@y.com"], locale: "en" } });
    // لغة الرسالة لم تُعرف بعد: يسقطها الخادم إلى الافتراضية للشركة
    expect(prepareInvitations(paste, "")).toEqual({ field: "paste", request: { emails: ["a@x.com", "b@y.com"] } });
  });

  it("الملف نصه كاملًا كما هو: عمود البريد يُختار في الخادم", () => {
    const csv = "name,email\nSara,sara@x.com\nSam,sam@y.com\n";
    expect(prepareInvitations({ mode: "file", paste: "", fileText: csv }, "ar")).toEqual({ field: "file", request: { csv_text: csv, locale: "ar" } });
  });

  it("اللصق الفارغ والملف الفارغ مشكلة محلية لا طلب", () => {
    expect(prepareInvitations({ mode: "paste", paste: "  ,\n ", fileText: null }, "ar")).toEqual({ field: "paste", problem: "empty" });
    expect(prepareInvitations({ mode: "file", paste: "", fileText: null }, "ar")).toEqual({ field: "file", problem: "empty" });
    expect(prepareInvitations({ mode: "file", paste: "", fileText: " \n" }, "ar")).toEqual({ field: "file", problem: "empty" });
  });

  it("الملف الأكبر من سقف نص CSV يُوقف قبل الإرسال", () => {
    const big = "a@x.com\n".repeat(40_000);
    expect(prepareInvitations({ mode: "file", paste: "", fileText: big }, "ar")).toEqual({ field: "file", problem: "tooBig" });
  });

  it("ما زاد على سقف مصفوفة البريدات يُرسل نصًا سطرًا لكل بريد، فيصل رفض سقف الدفعة (200) بإرشاده", () => {
    const emails = Array.from({ length: 2001 }, (_, index) => `p${index}@x.com`).join("\n");
    const prepared = prepareInvitations({ mode: "paste", paste: emails, fileText: null }, "ar");
    expect(prepared.field).toBe("paste");
    expect(prepared.request?.csv_text?.split("\n")).toHaveLength(2001);
    expect(prepared.request?.emails).toBeUndefined();
    // 200 بريدًا داخل السقف: مصفوفة كما هي، والخادم يفحص الصياغة والتكرار
    const within = Array.from({ length: 200 }, (_, index) => `p${index}@x.com`).join(";");
    expect(prepareInvitations({ mode: "paste", paste: within, fileText: null }, "ar").request).toMatchObject({ emails: within.split(";") });
  });
});

describe("حقل تاريخ الانتهاء المحلي", () => {
  it("يحول القيمة إلى لحظة ISO: الساعة العاشرة بتوقيت المتصفح هي لحظة ISO واحدة", () => {
    const iso = localInputToIso("2026-12-20T10:00");
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/);
    expect(new Date(iso!).getTime()).toBe(new Date(2026, 11, 20, 10, 0, 0).getTime());
  });

  it("القيمة الناقصة أو الفاسدة null", () => {
    expect(localInputToIso("")).toBeNull();
    expect(localInputToIso("2026-12-20")).toBeNull();
    expect(localInputToIso("2026-13-45T99:00")).toBeNull();
  });

  it("التحويل ذهابًا وعودةً يعيد اللحظة نفسها أياً كان توقيت المتصفح", () => {
    // الحقل بدقة الدقيقة: فاللحظات بلا ثوانٍ
    for (const iso of ["2026-12-20T10:00:00.000Z", "2026-01-01T23:59:00.000Z", "2027-06-30T00:15:00.000Z"]) {
      expect(localInputToIso(localInputOf(new Date(iso)))).toBe(iso);
    }
  });
});
