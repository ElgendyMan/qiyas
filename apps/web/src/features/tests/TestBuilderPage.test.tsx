// @vitest-environment jsdom
/** اختبارات باني الاختبار (US-C6 إلى US-C8): رفض القيمة عند الحقل، تحذير الوتيرة، الدرجات والمجموع الحي، الترتيب، الملتقط، النشر، القفل، الأرشفة. */

import type { QuestionShape, QuestionView, TestDetail } from "@qiyas/contracts";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { listPage, questionView, type Row, snapshotOfShape, testDetail } from "../../testing/fixtures.js";
import { type ApiCall, type ApiReply, alerts, buttonNamed, buttonsNamed, click, errorReply, fieldLabeled, labelled, leave, mockApi, render, setValue, tick } from "../../testing/render.js";
import { TestBuilderPage } from "./TestBuilderPage.js";

const ID = "77777777-7777-4777-8777-777777777777";
const PATH = `/tests/${ID}`;
const DURATION = "المدة بالدقائق (5–180)";
const PASS = "نسبة النجاح % (1–100)";
const ATTEMPTS = "عدد المحاولات المسموح (1–3)";
const OUT_OF_RANGE = ["المدة رقم صحيح من 5 إلى 180 دقيقة.", "نسبة النجاح رقم صحيح من 1 إلى 100.", "عدد المحاولات من 1 إلى 3."];

function row(source: "bank" | "company", index: number, points = 1, shape: Partial<QuestionShape> = {}): Row {
  return {
    source,
    id: `${index}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    points,
    snapshot: snapshotOfShape({ title_ar: `سؤال ${index}`, title_en: `Question ${index}`, ...shape }),
  };
}

/** خادم وهمي للاختبار: نجاح كل عملية عليه يعيد حالته، وextra يسبق لما يحدده الاختبار (أسئلة الملتقط، النشر، الأرشفة). */
function setup(options: Partial<TestDetail> = {}, rows: Row[] = [], extra?: (call: ApiCall) => ApiReply | undefined) {
  const test = testDetail({ id: ID, ...options }, rows);
  const calls: ApiCall[] = [];
  mockApi((call) => {
    calls.push(call);
    const custom = extra?.(call);
    if (custom) return custom;
    return call.path === PATH || call.path.startsWith(`${PATH}/`) ? { status: 201, body: test } : undefined;
  });
  const patches = () => calls.filter((call) => call.method === "PATCH");
  return { test, calls, patches };
}

const saveLabel = (host: HTMLElement) => host.querySelector('[role="status"]')?.textContent ?? "";
const texts = (host: HTMLElement) => [...host.querySelectorAll("ol > li p")].map((item) => item.textContent);
const points = (host: HTMLElement, index: number) => labelled<HTMLInputElement>(host, `الدرجة ${index + 1}`);

async function drag(host: HTMLElement, from: number, to: number) {
  const items = host.querySelectorAll("ol > li");
  await act(async () => {
    items[from].dispatchEvent(new Event("dragstart", { bubbles: true }));
  });
  await act(async () => {
    items[to].dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }));
  });
  await act(async () => {
    items[to].dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
  });
}

describe("باني الاختبار", () => {
  it("قيمة خارج المدى تُرفض عند الحقل ولا تُرسل، وتحذير الوتيرة عند أقل من 45 ثانية للسؤال غير مانع", async () => {
    const rows = Array.from({ length: 7 }, (_, index) => row("bank", index + 1, index + 1));
    const { patches } = setup({}, rows);
    const { host, errors } = await render(<TestBuilderPage id={ID} />);

    expect(host.querySelector("h2")?.textContent).toBe("اختبار التجربة");
    expect(host.textContent).toContain("مطوّر واجهات أمامية · 7 أسئلة · 30 دقيقة");
    expect(host.textContent).toContain("7 من 100 — مجموع النقاط: 28 نقطة");
    expect(host.textContent).toContain("المتوسط 257 ثانية لكل سؤال");
    expect(host.textContent).not.toContain("وتيرة سريعة");
    expect(host.textContent).toContain("مسودة");
    expect(host.querySelectorAll("ol > li")).toHaveLength(7);
    expect(saveLabel(host)).toContain("حُفظ تلقائيًا");

    // 5 دقائق لسبعة أسئلة = 43 ثانية للسؤال: تحذير ظاهر والحفظ يمضي
    const duration = fieldLabeled(host, DURATION);
    await setValue(duration, "5");
    expect(host.textContent).toContain("المتوسط 43 ثانية لكل سؤال");
    expect(host.textContent).toContain("وتيرة سريعة: أقل من 45 ثانية للسؤال في المتوسط — تحذير غير مانع.");
    await tick(700);
    expect(patches()).toHaveLength(1);
    expect(patches()[0].body).toMatchObject({ duration_min: 5, pass_threshold_pct: 60, attempts_allowed: 1, shuffle: false });

    await setValue(duration, "4");
    await leave(duration);
    expect(alerts(host)).toContain(OUT_OF_RANGE[0]);
    expect(saveLabel(host)).toContain("صحّح حقول القواعد المعلَّمة أولًا.");
    await tick(700);
    expect(patches()).toHaveLength(1);

    const pass = fieldLabeled(host, PASS);
    await setValue(pass, "101");
    await leave(pass);
    const attempts = fieldLabeled(host, ATTEMPTS);
    await setValue(attempts, "4");
    await leave(attempts);
    expect(alerts(host)).toEqual(expect.arrayContaining(OUT_OF_RANGE));
    await tick(700);
    expect(patches()).toHaveLength(1);

    await setValue(duration, "45");
    await setValue(pass, "70");
    await setValue(attempts, "2");
    expect(alerts(host)).toEqual([]);
    await tick(700);
    expect(patches()).toHaveLength(2);
    expect(patches()[1].body).toEqual({
      title_ar: "اختبار التجربة",
      title_en: "Trial test",
      job_role: "مطوّر واجهات أمامية",
      job_role_en: "Front-End Developer",
      duration_min: 45,
      pass_threshold_pct: 70,
      attempts_allowed: 2,
      shuffle: false,
    });
    expect(saveLabel(host)).toContain("حُفظ تلقائيًا");
    expect(errors).toEqual([]);
  });

  it("الدرجات تحدّث المجموع حيًا وتُحفظ تلقائيًا، وإعادة الترتيب بالأزرار وبالسحب والإفلات، والإزالة، ومعاينة السؤال", async () => {
    const rows = [row("bank", 1, 1), row("bank", 2, 2), row("company", 3, 3)];
    const { patches } = setup({}, rows);
    const { host, errors } = await render(<TestBuilderPage id={ID} />);
    expect(texts(host)).toEqual(["سؤال 1", "سؤال 2", "سؤال 3"]);

    await setValue(points(host, 0), "5");
    expect(host.textContent).toContain("مجموع النقاط: 10 نقاط");
    await tick(700);
    expect(patches().at(-1)?.body).toEqual({ questions: [{ bank_question_id: rows[0].id, points: 5 }, { bank_question_id: rows[1].id, points: 2 }, { company_question_id: rows[2].id, points: 3 }] });

    await setValue(points(host, 0), "0");
    await leave(points(host, 0));
    expect(alerts(host)).toContain("الدرجة عدد موجب بحد أقصى منزلتين عشريتين.");
    expect(saveLabel(host)).toContain("الحقل المعلَّم يحتاج تصحيحًا قبل الحفظ");
    await tick(700);
    expect(patches()).toHaveLength(1);
    await setValue(points(host, 0), "1.5");
    expect(alerts(host)).toEqual([]);

    await click(labelled(host, "أسفل"));
    expect(texts(host)).toEqual(["سؤال 2", "سؤال 1", "سؤال 3"]);
    await tick(700);
    expect(patches().at(-1)?.body).toEqual({ questions: [{ bank_question_id: rows[1].id, points: 2 }, { bank_question_id: rows[0].id, points: 1.5 }, { company_question_id: rows[2].id, points: 3 }] });

    await drag(host, 0, 2);
    expect(texts(host)).toEqual(["سؤال 1", "سؤال 3", "سؤال 2"]);
    await tick(700);
    expect(patches().at(-1)?.body).toEqual({ questions: [{ bank_question_id: rows[0].id, points: 1.5 }, { company_question_id: rows[2].id, points: 3 }, { bank_question_id: rows[1].id, points: 2 }] });

    await click(buttonsNamed(host, "معاينة")[0]);
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.textContent).toContain("سؤال 1");
    expect(dialog?.textContent).not.toContain("الإجابة الصحيحة");
    await click(dialog!.querySelector('button[aria-label="إغلاق"]'));

    await click(labelled(host, "إزالة"));
    expect(texts(host)).toEqual(["سؤال 3", "سؤال 2"]);
    await tick(700);
    expect(patches().at(-1)?.body).toEqual({ questions: [{ company_question_id: rows[2].id, points: 3 }, { bank_question_id: rows[1].id, points: 2 }] });
    expect(host.textContent).toContain("2 من 100");
    expect(errors).toEqual([]);
  });

  it("الملتقط: المضاف مسبقًا معطّل بوسم «مضاف»، والإضافة من البنك ومن أسئلة الشركة تحفظ البنية", async () => {
    const inTest = row("bank", 1, 2);
    const extraBank = [
      questionView({ source: "bank", shape: { title_ar: "سؤال بنكي إضافي", title_en: "Extra bank question" } }),
      questionView({ source: "bank", shape: { title_ar: "سؤال بنكي ثانٍ", title_en: "Second bank question" } }),
    ];
    const own = [questionView({ source: "company", shape: { title_ar: "سؤال خاص بالشركة", title_en: "Company question" } })];
    const already: QuestionView = { ...questionView({ source: "bank", shape: { title_ar: "سؤال مضاف مسبقًا" } }), id: inTest.id };
    const { patches, calls } = setup({ title_ar: "اختبار الملتقط" }, [inTest], (call) => {
      if (call.path === "/bank-questions") return { body: listPage([already, ...extraBank]) };
      if (call.path === "/company-questions") return { body: listPage(own) };
      return undefined;
    });
    const { host, errors } = await render(<TestBuilderPage id={ID} />);

    await click(buttonNamed(host, "إضافة أسئلة"));
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("اختيار أسئلة");
    const checkboxes = () => dialog!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes()).toHaveLength(3);
    expect(calls.at(-1)?.path).toBe("/bank-questions");
    expect(calls.at(-1)?.query.get("page_size")).toBe("20");
    expect(checkboxes()[0].disabled).toBe(true);
    expect(dialog!.textContent).toContain("مضاف");

    await click(checkboxes()[1]);
    expect(buttonNamed(dialog!, "إضافة المحدد (1)").disabled).toBe(false);
    await click([...dialog!.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((item) => item.textContent?.trim() === "أسئلة الشركة")!);
    expect(dialog!.textContent).toContain("سؤال خاص بالشركة");
    await click(checkboxes()[0]);
    await click(buttonNamed(dialog!, "إضافة المحدد (2)"));

    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(texts(host)).toEqual(["سؤال 1", "سؤال بنكي إضافي", "سؤال خاص بالشركة"]);
    expect(host.textContent).toContain("3 من 100");
    expect(host.textContent).toContain("مجموع النقاط: 4 نقاط");
    await tick(700);
    expect(patches().at(-1)?.body).toEqual({ questions: [{ bank_question_id: inTest.id, points: 2 }, { bank_question_id: extraBank[0].id, points: 1 }, { company_question_id: own[0].id, points: 1 }] });
    expect(errors).toEqual([]);
  });

  it("المراجعة تعرض ما سيُنشر، وبعد النشر تتجمد البنية وتبقى القواعد قابلة للتعديل حتى أول محاولة", async () => {
    const rows = [row("bank", 1, 1), row("company", 2, 2, { title_en: null })];
    const published = testDetail({ id: ID, status: "published" }, rows);
    const { patches, calls } = setup({}, rows, (call) => (call.path === `${PATH}/publish` ? { body: published } : undefined));
    const { host, errors } = await render(<TestBuilderPage id={ID} />);

    await click(buttonNamed(host, "مراجعة ونشر"));
    await tick();
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("مراجعة قبل النشر");
    const text = dialog?.textContent ?? "";
    for (const part of ["اختبار التجربة", "مطوّر واجهات أمامية", "30 دقيقة", "60%", "محاولة واحدة", "خلط ترتيب الأسئلة", "موقف", "التوزيع على الأقسام: تقني (2)", "سؤال واحد ينقصها نص بإحدى اللغتين؛ راجعها قبل النشر.", "سؤال 1", "سؤال 2"]) {
      expect(text).toContain(part);
    }

    await click(buttonNamed(dialog!, "نشر الاختبار"));
    expect(calls.find((call) => call.path === `${PATH}/publish`)?.method).toBe("POST");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("نُشر الاختبار؛ بنيته مجمّدة الآن وتُعدَّل قواعده حتى أول محاولة.");
    expect(host.textContent).toContain("البنية مجمّدة بعد النشر: لا إضافة ولا حذف ولا إعادة ترتيب للأسئلة.");
    expect(buttonsNamed(host, "إضافة أسئلة")).toHaveLength(0);
    expect(buttonsNamed(host, "إزالة")).toHaveLength(0);
    expect(buttonsNamed(host, "أعلى")).toHaveLength(0);
    expect(host.querySelector('[aria-label="الدرجة 1"]')).toBeNull();
    // القواعد تبقى قابلة للتعديل حتى أول محاولة
    const duration = fieldLabeled(host, DURATION) as HTMLInputElement;
    expect(duration.disabled).toBe(false);
    await setValue(duration, "45");
    await tick(700);
    expect(patches().at(-1)?.body).toMatchObject({ duration_min: 45 });
    expect(errors).toEqual([]);
  });

  it("المراجعة لا تفتح على قيمة غير محفوظة، وتفتح بعد تصحيحها وحفظها", async () => {
    const { patches } = setup({}, [row("bank", 1, 1)]);
    const { host, errors } = await render(<TestBuilderPage id={ID} />);
    await setValue(fieldLabeled(host, DURATION), "4");
    await click(buttonNamed(host, "مراجعة ونشر"));
    await tick();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("بعض التغييرات لم تُحفظ بعد؛ انتظر الحفظ التلقائي أو صحّح الحقل المعلَّم ثم أعد المحاولة.");

    await setValue(fieldLabeled(host, DURATION), "20");
    await tick(700);
    expect(patches()).toHaveLength(1);
    await click(buttonNamed(host, "مراجعة ونشر"));
    await tick();
    expect(host.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe("مراجعة قبل النشر");
    expect(host.textContent).not.toContain("بعض التغييرات لم تُحفظ بعد");
    expect(errors).toEqual([]);
  });

  it("بعد أول محاولة: القواعد معطّلة، والأرشفة تتطلب تأكيدًا، والنسخة الجديدة هي طريق التعديل", async () => {
    const rows = [row("bank", 1, 1)];
    const archived = testDetail({ id: ID, status: "archived", has_attempts: true }, rows);
    const copy = testDetail({ id: "88888888-8888-4888-8888-888888888888", title_ar: "نسخة جديدة" });
    const { calls, patches } = setup({ status: "published", has_attempts: true }, rows, (call) => {
      if (call.path === `${PATH}/archive`) return { body: archived };
      if (call.path === `${PATH}/copy`) return { body: copy };
      return undefined;
    });
    const { host, errors } = await render(<TestBuilderPage id={ID} />);

    const duration = fieldLabeled(host, DURATION) as HTMLInputElement;
    expect(duration.disabled).toBe(true);
    expect((fieldLabeled(host, "اسم الاختبار (بالعربية)") as HTMLInputElement).disabled).toBe(true);
    expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(true);
    expect(host.textContent).toContain("بدأت المحاولات؛ قواعد الاختبار كلها (العنوان والمدة ونسبة النجاح وعدد المحاولات والخلط) لا تُعدَّل إلا في نسخة جديدة.");

    // الأرشفة تتطلب تأكيدًا (US-UX): نافذة موحدة بدل window.confirm — بلا نداء حتى يُؤكَّد داخلها
    await click(buttonNamed(host, "أرشفة"));
    const confirmDialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(confirmDialog?.textContent).toContain("أرشفة «اختبار التجربة»؟ تتوقف كل روابطه ودعواته فورًا وتبقى نتائجه ظاهرة.");
    expect(calls.some((call) => call.path === `${PATH}/archive`)).toBe(false);

    await click(buttonNamed(confirmDialog!, "أرشفة"));
    expect(calls.some((call) => call.path === `${PATH}/archive`)).toBe(true);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("أُرشف الاختبار؛ توقفت روابطه ودعواته وبقيت نتائجه.");
    expect(host.textContent).toContain("الاختبار مؤرشف: روابطه ودعواته متوقفة ونتائجه محفوظة. أنشئ نسخة جديدة للتعديل.");
    expect(buttonsNamed(host, "أرشفة")).toHaveLength(0);

    await click(buttonNamed(host, "إنشاء نسخة جديدة"));
    expect(calls.find((call) => call.path === `${PATH}/copy`)?.method).toBe("POST");
    expect(window.location.hash).toBe("#/tests/88888888-8888-4888-8888-888888888888");
    expect(patches()).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("خطأ القفل من الخادم: رسالته ظاهرة مع زر إعادة المحاولة، وتُستعاد الأحوال فتُقفل الحقول", async () => {
    const message = "بدأت المحاولات على هذا الاختبار؛ تعديل المدة أو نسبة النجاح أو عدد المحاولات أو الخلط يتطلب نسخة جديدة منه.";
    let attemptsStarted = false;
    const { patches } = setup({}, [row("bank", 1, 1)], (call) => {
      if (call.method === "PATCH") {
        attemptsStarted = true;
        return errorReply(409, "TEST_LOCKED", message, "Attempts have started on this test; changing duration, pass threshold, attempts or shuffle requires a new copy.");
      }
      if (attemptsStarted && call.method === "GET") return { body: testDetail({ id: ID, status: "published", has_attempts: true }, [row("bank", 1, 1)]) };
      return undefined;
    });
    const { host, errors } = await render(<TestBuilderPage id={ID} />);
    await setValue(fieldLabeled(host, DURATION), "45");
    await tick(700);
    expect(patches()).toHaveLength(1);
    expect(alerts(host)).toContain(message);
    expect(saveLabel(host)).toContain("فشل الحفظ");
    expect(buttonNamed(host, "إعادة المحاولة")).toBeTruthy();
    await tick();
    expect((fieldLabeled(host, DURATION) as HTMLInputElement).disabled).toBe(true);
    expect(host.textContent).toContain("بدأت المحاولات؛");
    expect(errors).toEqual([]);
  });

  it("حد 100 سؤال: العداد يبلغ الحد وزر الإضافة معطّل", async () => {
    setup({}, Array.from({ length: 100 }, (_, index) => row(index % 2 ? "bank" : "company", index + 1)));
    const { host, errors } = await render(<TestBuilderPage id={ID} />);
    expect(host.textContent).toContain("100 من 100");
    expect(buttonNamed(host, "إضافة أسئلة").disabled).toBe(true);
    expect(host.querySelectorAll("ol > li")).toHaveLength(100);
    expect(errors).toEqual([]);
  });

  it("مغادرة الصفحة بتغيير غير محفوظ ترسله في سلسلة الطلبات نفسها", async () => {
    const { patches } = setup({}, [row("bank", 1, 1)]);
    const { host, errors, unmount } = await render(<TestBuilderPage id={ID} />);
    await setValue(fieldLabeled(host, DURATION), "45");
    await unmount();
    await tick();
    expect(patches().at(-1)?.body).toMatchObject({ duration_min: 45 });
    expect(errors).toEqual([]);
  });
});
