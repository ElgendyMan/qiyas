import { describe, expect, it } from "vitest";
import type { I18nValue } from "../i18n/index.js";
import { formatDate } from "./format.js";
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
