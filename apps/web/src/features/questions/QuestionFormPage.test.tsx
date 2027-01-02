// @vitest-environment jsdom
/** اختبارات نموذج السؤال الخاص (US-C4): التحقق قبل الحفظ عند الحقل، الأنواع الأربعة، المعاينة كالمتقدم، ورفض حذف المستخدم. */
import { describe, expect, it } from "vitest";
import { questionView } from "../../testing/fixtures.js";
import { type ApiCall, alerts, buttonNamed, click, errorReply, fieldLabeled, mockApi, render, setValue, submit } from "../../testing/render.js";
import { QuestionFormPage } from "./QuestionFormPage.js";

const CORRECT_REQUIRED = "حدّد إجابة صحيحة واحدة من الاختيارات.";
const CODE_LANGUAGE_REQUIRED = "اختر لغة سؤال الكود.";
const MODEL_REQUIRED = "اكتب إجابة نموذجية للمراجع.";
const TITLE_AR = "نص السؤال بالعربية";
const optionInputs = (host: HTMLElement) => host.querySelectorAll<HTMLInputElement>('input[aria-label="الاختيار بالعربية"]');
const removeButtons = (host: HTMLElement) => host.querySelectorAll<HTMLButtonElement>('button[aria-label="حذف الاختيار"]');

describe("نموذج السؤال الخاص", () => {
  it("اختيار من متعدد: الإجابة الصحيحة شرط قبل الحفظ، ثم يُرسل الشكل بأنواعه الحقيقية وينتقل إلى التعديل", async () => {
    const created = questionView({ shape: { title_ar: "ما عاصمة السعودية؟", options: [{ id: "a", text_ar: "الرياض", text_en: null }, { id: "b", text_ar: "جدة", text_en: null }], correct_answer: "a" } });
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      return { status: 201, body: created };
    });
    const { host, errors } = await render(<QuestionFormPage id={null} />);

    await setValue(fieldLabeled(host, TITLE_AR), "ما عاصمة السعودية؟");
    const options = optionInputs(host);
    await setValue(options[0], "الرياض");
    await setValue(options[1], "جدة");
    await submit(host.querySelector("form"));
    expect(calls).toHaveLength(0);
    expect(alerts(host)).toContain(CORRECT_REQUIRED);

    await click(host.querySelector('input[type="radio"][name="correct"][value="a"]'));
    expect(alerts(host)).toEqual([]);
    await submit(host.querySelector("form"));
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].path).toBe("/company-questions");
    expect(calls[0].body).toEqual({
      speciality: "frontend",
      section: "technical",
      type: "multiple_choice",
      difficulty: 2,
      title_ar: "ما عاصمة السعودية؟",
      title_en: null,
      options: [
        { id: "a", text_ar: "الرياض", text_en: null },
        { id: "b", text_ar: "جدة", text_en: null },
      ],
      correct_answer: "a",
    });
    expect(window.location.hash).toBe(`#/questions/${created.id}/edit?saved=1&from=%2Fquestions%3Fsource%3Dcompany`);
    expect(errors).toEqual([]);
  });

  it.each([
    { type: "true_false" as const, note: "اختر صوابًا أو خطأً.", pick: 0, answer: true },
    { type: "short_essay" as const, note: null, pick: null, answer: null },
  ])("نوع $type: بلا اختيارات والإجابة كما يقتضي النوع", async ({ type, note, pick, answer }) => {
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      return { status: 201, body: questionView({ shape: { type } }) };
    });
    const { host, errors } = await render(<QuestionFormPage id={null} />);
    await setValue(fieldLabeled(host, TITLE_AR), "نص السؤال");
    await setValue(fieldLabeled(host, "النوع"), type);
    expect(optionInputs(host)).toHaveLength(0);
    await submit(host.querySelector("form"));
    if (note) expect(alerts(host)).toContain(note);
    if (pick !== null) await click(host.querySelectorAll<HTMLInputElement>('input[name="correct"]')[pick]);
    await submit(host.querySelector("form"));
    expect(calls.at(-1)?.body).toMatchObject({ type, options: null, correct_answer: answer });
    expect(errors).toEqual([]);
  });

  it("سؤال كود: رسالة اللغة والإجابة النموذجية تظهر عند حقليها وتمنع الإرسال", async () => {
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      return { status: 201, body: questionView({ shape: { type: "code" } }) };
    });
    const { host, errors } = await render(<QuestionFormPage id={null} />);
    await setValue(fieldLabeled(host, TITLE_AR), "اكتب دالة تعيد أكبر رقم في مصفوفة");
    await setValue(fieldLabeled(host, "النوع"), "code");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toContain(CODE_LANGUAGE_REQUIRED);
    expect(alerts(host)).toContain(MODEL_REQUIRED);
    expect(calls).toHaveLength(0);

    await setValue(fieldLabeled(host, "لغة الكود"), "javascript");
    await setValue(fieldLabeled(host, "الإجابة النموذجية (للمراجع)"), "return Math.max(...arr);");
    expect(alerts(host)).toEqual([]);
    await submit(host.querySelector("form"));
    expect(calls.at(-1)?.body).toMatchObject({ type: "code", language: "javascript", model_answer: "return Math.max(...arr);" });
    expect(errors).toEqual([]);
  });

  it("سيناريو عمل: تسمية الموقف واختيارات كاختيار من متعدد", async () => {
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      return { status: 201, body: questionView({ shape: { type: "work_scenario" } }) };
    });
    const { host, errors } = await render(<QuestionFormPage id={null} />);
    expect(fieldLabeled(host, TITLE_AR)).toBeTruthy();
    await setValue(fieldLabeled(host, "النوع"), "work_scenario");
    expect(fieldLabeled(host, "الموقف بالعربية")).toBeTruthy();
    expect(optionInputs(host)).toHaveLength(2);
    await setValue(fieldLabeled(host, "الموقف بالعربية"), "عميل غاضب يتصل بك");
    await setValue(optionInputs(host)[0], "تستمع إليه");
    await setValue(optionInputs(host)[1], "تحيله لزميله");
    await click(host.querySelector('input[type="radio"][name="correct"][value="a"]'));
    await submit(host.querySelector("form"));
    expect(calls.at(-1)?.body).toMatchObject({ type: "work_scenario", title_ar: "عميل غاضب يتصل بك", correct_answer: "a" });
    expect(errors).toEqual([]);
  });

  it("الاختيارات من 2 إلى 5؛ وحذف الاختيار الصحيح يسقط الإجابة فيُطلب تحديدها من جديد", async () => {
    mockApi(() => undefined);
    const { host, errors } = await render(<QuestionFormPage id={null} />);
    expect(removeButtons(host)).toHaveLength(2);
    expect(removeButtons(host)[0].disabled).toBe(true);
    const add = () => buttonNamed(host, "إضافة اختيار");
    await click(add());
    await click(add());
    await click(add());
    expect(optionInputs(host)).toHaveLength(5);
    expect(add().disabled).toBe(true);

    await setValue(fieldLabeled(host, TITLE_AR), "خمسة اختيارات");
    await click(host.querySelector('input[type="radio"][name="correct"][value="c"]'));
    await click(removeButtons(host)[2]);
    expect(optionInputs(host)).toHaveLength(4);
    expect(host.querySelector('input[name="correct"]:checked')).toBeNull();
    await submit(host.querySelector("form"));
    expect(alerts(host)).toContain(CORRECT_REQUIRED);
    expect(errors).toEqual([]);
  });

  it("معاينة كما يراها المتقدم: بلغة واحدة وبلا إجابة صحيحة، مع تبديل اللغة", async () => {
    mockApi(() => undefined);
    const { host, errors } = await render(<QuestionFormPage id={null} />);
    await setValue(fieldLabeled(host, TITLE_AR), "سؤال المعاينة");
    await setValue(fieldLabeled(host, "نص السؤال بالإنجليزية"), "Preview question");
    await setValue(optionInputs(host)[0], "الخيار الأول");
    await click(host.querySelector('input[type="radio"][name="correct"][value="a"]'));
    await click(buttonNamed(host, "معاينة كما يراها المتقدم"));
    const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog()?.getAttribute("aria-label")).toBe("معاينة كما يراها المتقدم");
    expect(dialog()?.textContent).toContain("سؤال المعاينة");
    expect(dialog()?.textContent).not.toContain("الإجابة الصحيحة");
    await click(buttonNamed(dialog()!, "English"));
    expect(dialog()?.textContent).toContain("Preview question");
    expect(errors).toEqual([]);
  });

  it("وسم «ينقص حقل» عند كتابة لغة واحدة: تلميح لفريق الشركة وليس خطأً يمنع الحفظ", async () => {
    mockApi(() => undefined);
    const { host, errors } = await render(<QuestionFormPage id={null} />);
    await setValue(fieldLabeled(host, TITLE_AR), "سؤال بلغة عربية فقط");
    expect(host.textContent).toContain("ينقص حقل");
    expect(host.textContent).toContain("ينقصه النص الإنجليزي");
    expect(host.querySelector("[title]")?.getAttribute("title")).toBe("هذا الوسم يظهر لفريق الشركة ولا يظهر للمتقدم.");
    expect(alerts(host)).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("تعديل سؤال محفوظ: PATCH بالشكل الكامل، إشعار الحفظ، والعودة إلى القائمة كما تركها المستخدم", async () => {
    const stored = questionView({ shape: { title_ar: "سؤال محفوظ", title_en: "Saved question" } });
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      return { body: call.method === "PATCH" ? { ...stored, title_ar: (call.body as { title_ar: string }).title_ar } : stored };
    });
    window.location.hash = `/questions/${stored.id}/edit?from=${encodeURIComponent("/questions?source=company&page=2")}`;
    const { host, errors } = await render(<QuestionFormPage id={stored.id} />);
    expect(fieldLabeled(host, TITLE_AR).value).toBe("سؤال محفوظ");
    await setValue(fieldLabeled(host, TITLE_AR), "نص معدل");
    await submit(host.querySelector("form"));
    expect(calls.at(-1)?.method).toBe("PATCH");
    expect(calls.at(-1)?.path).toBe(`/company-questions/${stored.id}`);
    expect(calls.at(-1)?.body).toMatchObject({ title_ar: "نص معدل", title_en: "Saved question", correct_answer: "a" });
    expect(host.textContent).toContain("حُفظ السؤال.");
    await click(buttonNamed(host, "العودة إلى الأسئلة"));
    expect(window.location.hash).toBe("#/questions?source=company&page=2");
    expect(errors).toEqual([]);
  });

  it("سؤال مستخدم في منشور: وسم «مستخدم» وتلميحه، والحذف بلا تأكيد يرفضه الخادم برسالته مع رابط الاختبار", async () => {
    const testId = "22222222-2222-4222-8222-222222222222";
    const used = questionView({ is_used_in_published: true, shape: { title_ar: "سؤال مستخدم", title_en: "Used question" } });
    const message = "هذا السؤال مستخدم في اختبار منشور ولا يمكن حذفه.";
    mockApi((call) =>
      call.method === "DELETE"
        ? errorReply(409, "QUESTION_IN_USE", message, "This question is used in a published test and cannot be deleted.", { question_id: used.id, test_id: testId })
        : { body: used },
    );
    window.location.hash = `/questions/${used.id}/edit`;
    const { host, errors } = await render(<QuestionFormPage id={used.id} />);
    expect(host.textContent).toContain("مستخدم");
    expect(host.textContent).toContain("دخل اختبارًا منشورًا: لا يُحذف، وتعديله لا يمس ما سيراه المتقدم.");
    await click(buttonNamed(host, "حذف"));
    // «مستخدم» (القاعدة 4): الحذف يرفضه الخادم برسالته، فلا نافذة تأكيد له
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(alerts(host)).toEqual([message]);
    await click(buttonNamed(host, "فتح الاختبار الذي يستخدمه"));
    expect(window.location.hash).toBe(`#/tests/${testId}`);
    expect(errors).toEqual([]);
  });

  it("رسالة الخادم لحقل تُعرض عند الحقل نفسه مع تلميح التصحيح في الشريط", async () => {
    const stored = questionView({});
    mockApi((call) =>
      call.method === "PATCH"
        ? errorReply(400, "VALIDATION", "الحقول المعلَّمة غير مقبولة.", "Some fields are not acceptable.", {
            field_errors: [{ field: "title_ar", message_ar: "هذا النص مرفوض.", message_en: "This text is rejected." }],
          })
        : { body: stored },
    );
    window.location.hash = `/questions/${stored.id}/edit`;
    const { host, errors } = await render(<QuestionFormPage id={stored.id} />);
    await setValue(fieldLabeled(host, TITLE_AR), "نص يرفضه الخادم");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toHaveLength(2);
    expect(alerts(host)).toEqual(expect.arrayContaining(["هذا النص مرفوض.", "صحّح الحقول المعلَّمة ثم أعد المحاولة."]));
    expect(errors).toEqual([]);
  });
});
