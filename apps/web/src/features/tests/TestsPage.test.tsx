// @vitest-environment jsdom
/** اختبارات صفحة القوالب وقائمة الاختبارات (US-C5 وUS-C8): بطاقة القالب واستخدامه، اختبار جديد، فلتر الحالة، الأرشفة والنسخ. */
import { describe, expect, it } from "vitest";
import { templateSummary, testDetail, testList, testSummary } from "../../testing/fixtures.js";
import { type ApiCall, alerts, buttonNamed, buttonsNamed, click, fieldLabeled, mockApi, render, setValue, submit } from "../../testing/render.js";
import { TestsPage } from "./TestsPage.js";

const EMPTY_LIST = { items: [], page: 1, page_size: 20, total: 0, total_pages: 0 };

function rowOf(host: HTMLElement, title: string): HTMLTableRowElement | undefined {
  return [...host.querySelectorAll<HTMLTableRowElement>("tbody tr")].find((row) => row.textContent?.includes(title));
}

describe("صفحة القوالب وقائمة الاختبارات", () => {
  it("بطاقة القالب تعرض الوصف والمدة وعدد الأسئلة والنقاط والتوزيع، و«استخدام القالب» ينشئ مسودة وينتقل إليها", async () => {
    const created = testDetail({ id: "33333333-3333-4333-8333-333333333333" });
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      if (call.path === "/job-templates") return { body: [templateSummary("frontend"), templateSummary("support"), templateSummary("sales")] };
      if (call.method === "POST") return { status: 201, body: created };
      return { body: EMPTY_LIST };
    });
    const { host, errors } = await render(<TestsPage />);

    expect(host.querySelectorAll("article")).toHaveLength(3);
    const text = host.querySelector("article")?.textContent ?? "";
    for (const part of ["اختبار frontend", "وصف القالب", "20 سؤالًا", "35 دقيقة", "30 نقطة", "نسبة النجاح: 60%", "محاولة واحدة", "خلط الأسئلة: مفعّل", "التوزيع على الأقسام: منطقي (4)، تقني (8)"]) {
      expect(text).toContain(part);
    }
    await click(buttonsNamed(host, "استخدام القالب")[0]);
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ template_id: "frontend" });
    expect(window.location.hash).toBe("#/tests/33333333-3333-4333-8333-333333333333");
    expect(errors).toEqual([]);
  });

  it("اختبار جديد: العنوان بلغة على الأقل شرط عند الحقلين، والإنشاء ينتقل إلى الباني", async () => {
    const created = testDetail({ id: "44444444-4444-4444-8444-444444444444" });
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      if (call.method === "POST") return { status: 201, body: created };
      return { body: call.path === "/job-templates" ? [] : EMPTY_LIST };
    });
    const { host, errors } = await render(<TestsPage />);

    await click(buttonNamed(host, "اختبار جديد"));
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("اختبار جديد");
    await submit(dialog!.querySelector("form"));
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);
    expect(alerts(dialog!)).toEqual(["اكتب عنوانًا بالعربية أو بالإنجليزية (أو باللغتين).", "اكتب عنوانًا بالعربية أو بالإنجليزية (أو باللغتين)."]);

    await setValue(fieldLabeled(dialog!, "اسم الاختبار (بالعربية)"), "اختبار المطوّرين");
    await submit(dialog!.querySelector("form"));
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ title_ar: "اختبار المطوّرين", title_en: null });
    expect(window.location.hash).toBe("#/tests/44444444-4444-4444-8444-444444444444");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(errors).toEqual([]);
  });

  it("القائمة بوسوم الحالة وأزرارها، وفلتر الحالة في الاستعلام، والأرشفة بعد تأكيد، والنسخ", async () => {
    const draft = testSummary({ id: "55555555-5555-4555-8555-555555555555", title_ar: "اختبار مسودة", status: "draft", question_count: 4, total_points: 10, duration_min: 30 });
    const published = testSummary({ id: "66666666-6666-4666-8666-666666666666", title_ar: "اختبار منشور", status: "published", question_count: 20, total_points: 30, duration_min: 35 });
    let archived = false;
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      if (call.path === "/job-templates") return { body: [] };
      if (call.path.endsWith("/archive")) {
        archived = true;
        return { body: testDetail({ ...published, status: "archived" }) };
      }
      if (call.method === "POST") return { status: 201, body: testDetail({ ...draft, title_ar: "نسخة" }) };
      const shown = { ...published, status: archived ? ("archived" as const) : ("published" as const) };
      return { body: testList(call.query.get("status") === "published" ? [shown].filter((item) => item.status === "published") : [draft, shown]) };
    });
    const { host, errors } = await render(<TestsPage />);

    expect(rowOf(host, "اختبار مسودة")?.textContent).toContain("مسودة");
    expect(rowOf(host, "اختبار مسودة")?.textContent).toContain("4 أسئلة");
    expect(rowOf(host, "اختبار منشور")?.textContent).toContain("منشور");
    expect(rowOf(host, "اختبار منشور")?.textContent).toContain("20 سؤالًا");
    expect(buttonsNamed(rowOf(host, "اختبار مسودة")!, "نسخ")).toHaveLength(0);
    expect(buttonsNamed(rowOf(host, "اختبار منشور")!, "أرشفة")).toHaveLength(1);
    expect(buttonsNamed(rowOf(host, "اختبار منشور")!, "نسخ")).toHaveLength(1);

    await setValue(fieldLabeled(host, "الحالة"), "published");
    expect(calls.at(-1)?.path).toBe("/tests");
    expect(calls.at(-1)?.query.get("status")).toBe("published");
    expect(calls.at(-1)?.query.get("page")).toBe("1");
    expect(calls.at(-1)?.query.get("page_size")).toBe("20");
    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);

    await click(buttonNamed(host, "أرشفة"));
    // نافذة التأكيد الموحدة (US-UX): بلا أرشفة حتى يُؤكَّد داخلها
    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog?.textContent).toContain("أرشفة «اختبار منشور»؟ تتوقف كل روابطه ودعواته فورًا وتبقى نتائجه ظاهرة.");
    expect(calls.some((call) => call.path.endsWith("/archive"))).toBe(false);

    await click(buttonNamed(dialog!, "أرشفة"));
    expect(calls.find((call) => call.path.endsWith("/archive"))?.path).toBe("/tests/66666666-6666-4666-8666-666666666666/archive");
    expect(host.textContent).toContain("أُرشف الاختبار؛ توقفت روابطه ودعواته وبقيت نتائجه.");
    expect(rowOf(host, "اختبار منشور")).toBeUndefined();

    await setValue(fieldLabeled(host, "الحالة"), "");
    expect(calls.at(-1)?.query.has("status")).toBe(false);
    expect(rowOf(host, "اختبار منشور")?.textContent).toContain("مؤرشف");
    expect(buttonsNamed(rowOf(host, "اختبار منشور")!, "أرشفة")).toHaveLength(0);

    await click(buttonNamed(host, "نسخ"));
    expect(calls.find((call) => call.path.endsWith("/copy"))?.path).toBe("/tests/66666666-6666-4666-8666-666666666666/copy");
    expect(host.textContent).toContain("أُنشئت نسخة جديدة كمسودة.");
    expect(errors).toEqual([]);
  });
});
