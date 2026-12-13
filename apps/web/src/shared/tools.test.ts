import { describe, expect, it } from "vitest";
import ar from "../i18n/ar.json";
import en from "../i18n/en.json";
import type { I18nValue } from "../i18n/index.js";
import { formatDate, formatDateTime } from "./format.js";
import { countLabel } from "./plural.js";
import { toQuery } from "./query.js";
import { matchPath } from "./useHashRoute.js";

const t: I18nValue["t"] = (path, params) => (params ? `${path}(${params.count})` : path);

describe("نص الاستعلام", () => {
  it("يسقط الفراغات ويكتب الأرقام والقيم المنطقية كما هي", () => {
    expect(toQuery({ page: 2, q: "بحث", shuffle: true, status: undefined, speciality: "", lang: null })).toBe("page=2&q=%D8%A8%D8%AD%D8%AB&shuffle=true");
    expect(toQuery({})).toBe("");
  });
});

describe("مطابقة المسار", () => {
  it("يستخرج المعاملات ويفك ترميزها", () => {
    expect(matchPath("/tests/:id", "/tests/abc-123")).toEqual({ id: "abc-123" });
    expect(matchPath("/questions/:id/edit", "/questions/a%20b/edit")).toEqual({ id: "a b" });
    expect(matchPath("/tests", "/tests")).toEqual({});
  });

  it("يعيد null لطول مختلف أو ثابت مختلف أو معامل فارغ", () => {
    expect(matchPath("/tests/:id", "/tests/1/extra")).toBeNull();
    expect(matchPath("/tests/:id", "/questions/1")).toBeNull();
    expect(matchPath("/tests/:id", "/tests/")).toBeNull();
  });
});

describe("لفظ العدد مع معدوده", () => {
  it("العربية: واحد ومثنى ثم جمع حتى عشرة ثم تمييز", () => {
    expect(countLabel(t, "ar", "question", 1)).toBe("count.question.one(1)");
    expect(countLabel(t, "ar", "question", 2)).toBe("count.question.two(2)");
    expect(countLabel(t, "ar", "question", 5)).toBe("count.question.few(5)");
    expect(countLabel(t, "ar", "question", 10)).toBe("count.question.few(10)");
    expect(countLabel(t, "ar", "question", 11)).toBe("count.question.many(11)");
    expect(countLabel(t, "ar", "point", 0)).toBe("count.point.few(0)");
    expect(countLabel(t, "ar", "minute", 30)).toBe("count.minute.many(30)");
  });

  it("الإنجليزية: مفرد للواحد فقط", () => {
    expect(countLabel(t, "en", "question", 1)).toBe("count.question.one(1)");
    expect(countLabel(t, "en", "question", 2)).toBe("count.question.many(2)");
  });

  it("المعدودان الجديدان — الاستخدام واليوم — بالقاعدة نفسها", () => {
    expect(countLabel(t, "ar", "use", 1)).toBe("count.use.one(1)");
    expect(countLabel(t, "ar", "use", 2)).toBe("count.use.two(2)");
    expect(countLabel(t, "ar", "use", 0)).toBe("count.use.few(0)");
    expect(countLabel(t, "ar", "day", 14)).toBe("count.day.many(14)");
    expect(countLabel(t, "en", "day", 1)).toBe("count.day.one(1)");
    expect(countLabel(t, "en", "use", 500)).toBe("count.use.many(500)");
  });

  it("للفظ المعدودين الجديدين نص حقيقي في القاموسين", () => {
    expect(countLabel(real(ar), "ar", "use", 1)).toBe("استخدام واحد");
    expect(countLabel(real(ar), "ar", "use", 2)).toBe("استخدامان");
    expect(countLabel(real(ar), "ar", "use", 7)).toBe("7 استخدامات");
    expect(countLabel(real(ar), "ar", "use", 0)).toBe("0 استخدامات");
    expect(countLabel(real(ar), "ar", "day", 14)).toBe("14 يومًا");
    expect(countLabel(real(en), "en", "day", 1)).toBe("1 day");
    expect(countLabel(real(en), "en", "day", 14)).toBe("14 days");
    expect(countLabel(real(en), "en", "use", 1)).toBe("1 use");
  });
});

/** مترجم القاموس الحقيقي كما في المزوّد (بلا واجهة): يكشف المفتاح الناقص أو النص الفاسد. */
function real(dict: Record<string, unknown>): I18nValue["t"] {
  return (path, params) => {
    let node: unknown = dict;
    for (const part of path.split(".")) node = (node as Record<string, unknown>)[part];
    const raw = typeof node === "string" ? node : path;
    return params ? Object.entries(params).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), raw) : raw;
  };
}

describe("تنسيق التاريخ والساعة", () => {
  it("السنة والساعة بأرقام لاتينية، والساعة بتوقيت المتصفح", () => {
    const iso = "2026-12-09T10:05:00.000Z";
    const arabic = formatDateTime(iso, "ar");
    const english = formatDateTime(iso, "en");
    expect(arabic).toContain("2026");
    expect(english).toContain("2026");
    expect(arabic).not.toMatch(/[٠-٩]/);
    const local = new Date(iso);
    expect(arabic).toContain(`${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}`);
    expect(english).toContain(`${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}`);
  });

  it("قيمة غير صالحة تُعاد كما هي", () => {
    expect(formatDateTime("قريبًا", "ar")).toBe("قريبًا");
  });
});

describe("تنسيق التاريخ", () => {
  it("بأرقام لاتينية في اللغتين وبالسنة", () => {
    const arabic = formatDate("2026-12-09T10:00:00.000Z", "ar");
    const english = formatDate("2026-12-09T10:00:00.000Z", "en");
    expect(arabic).toMatch(/2026/);
    expect(english).toMatch(/2026/);
    expect(arabic).not.toMatch(/[٠-٩]/);
  });

  it("قيمة غير صالحة تُعاد كما هي", () => {
    expect(formatDate("قريبًا", "ar")).toBe("قريبًا");
  });
});
