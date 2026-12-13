import { describe, expect, it } from "vitest";
import { CSV_BOM, csvNumber, toCsv } from "./csv.js";

describe("toCsv", () => {
  it("يبدأ بـBOM فيتعرف Excel على UTF-8 ويقرأ العربية سليمة", () => {
    const csv = toCsv(["الاسم", "الدرجة"], [["سارة م.", 82]]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toContain("الاسم,الدرجة");
    expect(csv).toContain("سارة م.,82");
  });

  it("يقتبس الحقول التي تحمل فاصلة أو محرفًا جديدًا أو علامة اقتباس، ويضاعف علامة الاقتباس", () => {
    const csv = toCsv(["a", "b"], [["نص, فيه فاصلة", "سطر\nجديد", 'قال "نعم"']]);
    expect(csv).toContain('"نص, فيه فاصلة"');
    expect(csv).toContain('"سطر\nجديد"');
    expect(csv).toContain('"قال ""نعم"""');
    // الفاصلة العربية ليست فاصل الخلايا فلا تحتاج اقتباسًا
    expect(toCsv(["a"], [["نص، فيه فاصلة عربية"]])).toContain("نص، فيه فاصلة عربية");
  });

  it("القيم الفارغة خلايا فارغة لا «null»، والفاصل القياسي CRLF بين الصفوف", () => {
    const csv = toCsv(["x", "y"], [[null, undefined], [true, false]]);
    expect(csv).toContain(",\r\n");
    expect(csv).toContain("true,false");
  });
});

describe("csvNumber", () => {
  it("(المرحلة 3) خلايا الصيغ مُحيَّدة: بادئة = + - @ أو Tab لا تُنفَّذ عند الفتح", () => {
    // بيانات المتقدمين حقل هجوم مباشر: =CMD() أو +2+2 أو @x تُسبق بـ' فلا تُفسَّر صيغة
    const out = toCsv(["name"], [["=2+2"], ["+SUM(A1)"], ["-1+1"], ["@HYPERLINK(\"x\")"], ["\t=9"], ["\r=9"], ["سارة"], [42], ["=name@x"]]);
    expect(out).toContain("\"'=2+2\"");
    expect(out).toContain("\"'+SUM(A1)\"");
    expect(out).toContain("\"'-1+1\"");
    expect(out).toContain("\"'@HYPERLINK");
    expect(out).toContain("\"'\t=9\"");
    expect(out).toContain("\"'\r=9\"");
    // النص العادي والأرقام لم يمسّها التحييد
    expect(out).toContain("42");
    // خلية تعبيرٍ عادي فيه @ بمنتصف النص لا تُمس (البادئة فقط تُحيَّد)
    expect(out).toContain("\"'=name@x\"");
  });

  it("تقريب إلى منزلتين وإلا خلية فارغة", () => {
    expect(csvNumber(82.005)).toBe(82.01);
    expect(csvNumber(16.666666)).toBe(16.67);
    expect(csvNumber(null)).toBe("");
    expect(csvNumber(Number.NaN)).toBe("");
  });
});
