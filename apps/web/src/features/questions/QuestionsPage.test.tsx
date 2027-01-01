// @vitest-environment jsdom
/** اختبارات صفحة تصفح الأسئلة (US-C3): الصفحات والبحث الحي وثبات الفلاتر، الوسوم، المعاينة، ورفض حذف المستخدم. */
import { describe, expect, it } from "vitest";
import { listPage, questionView } from "../../testing/fixtures.js";
import { type ApiCall, alerts, buttonNamed, buttonsNamed, click, errorReply, mockApi, render, setValue, tick } from "../../testing/render.js";
import { QuestionsPage } from "./QuestionsPage.js";

function tab(host: HTMLElement, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((item) => item.textContent?.trim() === name);
  if (!found) throw new Error(`تبويب غير موجود: ${name}`);
  return found;
}

describe("صفحة تصفح الأسئلة", () => {
  it("صفحات من 20، والبحث بعد توقف الكتابة يبدأ من الصفحة الأولى، والفلاتر تثبت عند التنقل بين الصفحات", async () => {
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      const page = Number(call.query.get("page"));
      return { body: listPage([questionView({ source: "bank", shape: { title_ar: call.query.get("q") ? "نتيجة بحث" : `سؤال الصفحة ${page}` } })], page, 21) };
    });
    const { host, errors } = await render(<QuestionsPage />);

    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(host.textContent).toContain("21 نتيجة");
    expect(host.textContent).toContain("الصفحة 1 من 2");
    expect(calls.at(-1)?.path).toBe("/bank-questions");
    expect(calls.at(-1)?.query.get("page_size")).toBe("20");
    // البنك للقراءة فقط: لا تعديل ولا حذف ولا إنشاء
    expect(buttonsNamed(host, "حذف")).toHaveLength(0);
    expect(buttonsNamed(host, "تعديل")).toHaveLength(0);
    expect(buttonsNamed(host, "سؤال جديد")).toHaveLength(0);

    await click(buttonNamed(host, "التالي"));
    expect(host.textContent).toContain("سؤال الصفحة 2");
    expect(calls.at(-1)?.query.get("page")).toBe("2");

    // البحث الحي: يصبح فلترًا بعد توقف الكتابة ويبدأ من الصفحة الأولى
    const search = host.querySelector<HTMLInputElement>('input[type="search"]');
    await setValue(search, "عميل غاضب");
    await tick(400);
    expect(calls.at(-1)?.query.get("q")).toBe("عميل غاضب");
    expect(calls.at(-1)?.query.get("page")).toBe("1");
    expect(host.textContent).toContain("نتيجة بحث");

    // الفلتر يُرسل مع البحث، ويثبت معه عند التنقل، ويُحفظ في الرابط
    await setValue(host.querySelector<HTMLSelectElement>('select[aria-label="التخصص"]'), "sales");
    expect(calls.at(-1)?.query.get("speciality")).toBe("sales");
    expect(calls.at(-1)?.query.get("q")).toBe("عميل غاضب");
    await click(buttonNamed(host, "التالي"));
    expect(calls.at(-1)?.query.get("page")).toBe("2");
    expect(calls.at(-1)?.query.get("speciality")).toBe("sales");
    const url = decodeURIComponent(window.location.hash);
    expect(url).toContain("page=2");
    expect(url).toContain("speciality=sales");
    expect(url).toContain("q=عميل+غاضب");

    await click(buttonNamed(host, "مسح الفلاتر"));
    expect(calls.at(-1)?.query.has("speciality")).toBe(false);
    expect(calls.at(-1)?.query.has("q")).toBe(false);
    expect(calls.at(-1)?.query.get("page")).toBe("1");
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("");
    expect(errors).toEqual([]);
  });

  it("أسئلة الشركة: وسم «ينقص حقل» و«مستخدم»، والمعاينة بالصياغتين مع الإجابة الصحيحة", async () => {
    const missing = questionView({ shape: { title_ar: "سؤال بنص عربي فقط", title_en: null }, missing_field: "title_en" });
    const used = questionView({ shape: { title_ar: "سؤال مستخدم", title_en: "Used question" }, is_used_in_published: true });
    mockApi((call) => ({ body: call.path === "/company-questions" ? listPage([missing, used]) : listPage([]) }));
    const { host, errors } = await render(<QuestionsPage />);

    await click(tab(host, "أسئلة الشركة"));
    const rows = host.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("ينقص حقل");
    expect(rows[0].textContent).toContain("صياغة عربية");
    expect(rows[1].textContent).toContain("مستخدم");
    expect(rows[1].textContent).toContain("الصياغتان معًا");
    expect(buttonsNamed(host, "حذف")).toHaveLength(2);
    expect(buttonsNamed(host, "سؤال جديد")).toHaveLength(1);

    await click(buttonsNamed(host, "معاينة")[1]);
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("معاينة السؤال");
    expect(dialog?.textContent).toContain("بالصياغة العربية");
    expect(dialog?.textContent).toContain("سؤال مستخدم");
    expect(dialog?.textContent).toContain("بالصياغة الإنجليزية");
    expect(dialog?.textContent).toContain("Used question");
    expect(dialog?.textContent).toContain("الإجابة الصحيحة");
    await click(dialog?.querySelector('button[aria-label="إغلاق"]'));
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    await click(buttonsNamed(host, "معاينة")[0]);
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain("ينقصه النص الإنجليزي");
    expect(errors).toEqual([]);
  });

  it("حذف سؤال مستخدم في منشور: بلا تأكيد، والخادم يرفض برسالة واضحة ورابط للاختبار", async () => {
    const testId = "11111111-1111-4111-8111-111111111111";
    const used = questionView({ is_used_in_published: true, shape: { title_ar: "سؤال مستخدم" } });
    const message = "هذا السؤال مستخدم في اختبار منشور ولا يمكن حذفه.";
    mockApi((call) =>
      call.method === "DELETE"
        ? errorReply(409, "QUESTION_IN_USE", message, "This question is used in a published test and cannot be deleted.", { question_id: used.id, test_id: testId })
        : { body: listPage([used]) },
    );
    window.location.hash = "/questions?source=company";
    const { host, errors } = await render(<QuestionsPage />);

    await click(buttonNamed(host, "حذف"));
    // «مستخدم» (القاعدة 4): الحذف يرفضه الخادم برسالته، فلا نافذة تأكيد له
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(alerts(host)).toContain(message);
    expect(host.querySelector("tbody tr")).toBeTruthy();
    await click(buttonNamed(host, "فتح الاختبار الذي يستخدمه"));
    expect(window.location.hash).toBe(`#/tests/${testId}`);
    expect(errors).toEqual([]);
  });

  it("حذف سؤال غير مستخدم يتطلب تأكيدًا ثم ينعكس على القائمة", async () => {
    let deleted = false;
    mockApi((call) => {
      if (call.method === "DELETE") {
        deleted = true;
        return { status: 204, body: null };
      }
      return { body: listPage(deleted ? [] : [questionView({ shape: { title_ar: "سؤال سيُحذف" } })]) };
    });
    window.location.hash = "/questions?source=company";
    const { host, errors } = await render(<QuestionsPage />);

    await click(buttonNamed(host, "حذف"));
    // نافذة التأكيد الموحدة (US-UX): بلا حذف حتى يُؤكَّد داخلها
    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog?.textContent).toContain("حذف هذا السؤال نهائيًا؟ سيُزال من الاختبارات المسوّدة التي تستخدمه.");
    expect(deleted).toBe(false);
    expect(host.textContent).toContain("سؤال سيُحذف");

    await click(buttonNamed(dialog!, "حذف"));
    expect(deleted).toBe(true);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("حُذف السؤال.");
    expect(host.textContent).toContain("لا توجد نتائج.");
    expect(errors).toEqual([]);
  });
});
