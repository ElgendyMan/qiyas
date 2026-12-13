// @vitest-environment jsdom
/** اختبارات صفحة الدعوات والروابط (US-C9 وUS-C10): إنشاء رابط بنسخه، الإيقاف والاستئناف، دفعة بلصق أو ملف، المعاينة واللغة، الحالات والبحث وإعادة الإرسال. */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createdLink, invitationList, invitationSummary, linkSummary, testDetail } from "../../testing/fixtures.js";
import { type ApiCall, alerts, buttonNamed, buttonsNamed, click, errorReply, fieldLabeled, mockApi, render, setValue, submit, tick } from "../../testing/render.js";
import { SharingPage } from "./SharingPage.js";
import { localInputOf } from "./sharing-logic.js";

const TEST_ID = "t-1111-4111-8111-111111111111";
const SENT = { created: 2, resent: 0, skipped: 0, sent: 2, expires_at: "2026-12-25T10:00:00.000Z" };
const PREVIEW = { locale: "en" as const, subject: "موضوع", body: "نص الرسالة" };
const LINKS_HEADER = "الاستخدامات المتبقية";
const INVITATIONS_HEADER = "أُرسلت";
const TOMORROW = () => localInputOf(new Date(Date.now() + 86_400_000));

/** صفوف الجدول الذي يحمل نص عنوان عموده (جدول الروابط أو جدول الدعوات). */
function rowsOf(host: HTMLElement, header: string): HTMLTableRowElement[] {
  const table = [...host.querySelectorAll("table")].find((item) => item.textContent?.includes(header));
  return [...(table?.querySelectorAll("tbody tr") ?? [])] as HTMLTableRowElement[];
}

/** بطاقة الرابط الجديد: يُوصل إليها من صندوق الرابط نفسه. */
function freshCard(host: HTMLElement): HTMLElement {
  return host.querySelector(".break-all")!.closest<HTMLElement>("div.space-y-3")!;
}

/** ملف كما يختاره المستخدم؛ jsdom لا يطبق Blob.text() فتُثبت هنا بنص الملف. */
function csvFile(name: string, text: string): File {
  const file = new File([text], name, { type: "text/csv" });
  Object.defineProperty(file, "text", { value: async () => text });
  return file;
}

/** معالج المسارات المشتركة بين الاختبارات، مع ما يغيّره كل اختبار. */
function api(options: { test?: ReturnType<typeof testDetail>; links?: ReturnType<typeof linkSummary>[]; send?: (call: ApiCall) => { status?: number; body: unknown } } = {}) {
  const calls: ApiCall[] = [];
  const test = options.test ?? testDetail({ id: TEST_ID, status: "published" });
  const links = [...(options.links ?? [])];
  const invitations = [invitationSummary({ id: "inv-1" }), invitationSummary({ id: "inv-2", candidate_email: "b@example.com", status: "started" })];
  mockApi((call) => {
    calls.push(call);
    if (call.path === `/tests/${TEST_ID}`) return { body: test };
    if (call.path === `/tests/${TEST_ID}/links`) {
      if (call.method === "POST") {
        const created = createdLink(call.body as { max_uses: number; expires_at: string });
        links.push(created);
        return { status: 201, body: created };
      }
      return { body: links };
    }
    if (call.path.startsWith("/links/") && call.method === "PATCH") {
      const link = links.find((item) => item.id === call.path.slice("/links/".length))!;
      // كما يعيده الخادم: الحالة تُحسم من الإيقاف من جديد
      const { state: _state, ...current } = link;
      const updated = linkSummary({ ...current, is_paused: (call.body as { is_paused: boolean }).is_paused });
      links.splice(links.indexOf(link), 1, updated);
      return { body: updated };
    }
    if (call.path === `/tests/${TEST_ID}/invitations`) {
      if (call.method === "POST") return options.send ? options.send(call) : { status: 201, body: SENT };
      return { body: invitationList(invitations) };
    }
    if (call.path === `/tests/${TEST_ID}/invitations/preview`) {
      return { body: { ...PREVIEW, locale: call.query.get("locale") === "ar" ? ("ar" as const) : ("en" as const) } };
    }
    if (call.path === "/invitations/inv-1/resend") {
      return { body: { id: "inv-1", status: "sent", locale: "ar", sent_at: "2026-12-10T10:00:00.000Z", expires_at: "2026-12-24T10:00:00.000Z" } };
    }
    return undefined;
  });
  return calls;
}

afterEach(() => {
  delete (navigator as { clipboard?: unknown }).clipboard;
});

describe("الرابط العام", () => {
  it("الإنشاء يرسل السقف وتاريخ الانتهاء بصيغة ISO، ثم يظهر الرابط مرة واحدة مع النسخ وعداد المتبقي", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const calls = api();
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    expect(host.textContent).toContain("لا روابط بعد.");

    await click(buttonNamed(host, "إنشاء رابط"));
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-label")).toBe("إنشاء رابط");
    // التاريخ إلزامي: بلا قيمة يبقى الطلب محليًا
    await submit(dialog.querySelector("form"));
    expect(alerts(dialog)).toEqual(["اختر تاريخًا في المستقبل."]);
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);

    await setValue(fieldLabeled(dialog, "تاريخ الانتهاء (إلزامي)"), TOMORROW());
    await submit(dialog.querySelector("form"));
    const sent = calls.find((call) => call.path === `/tests/${TEST_ID}/links` && call.method === "POST")!;
    const body = sent.body as { max_uses: number; expires_at: string };
    expect(body).toEqual({ max_uses: 50, expires_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/) });
    // اللحظة المرسلة هي لحظة الحقل بتوقيت المتصفح
    expect(Date.parse(body.expires_at)).toBe(new Date(TOMORROW()).getTime());
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    const card = freshCard(host);
    expect(card.textContent).toContain("الرابط جاهز — انسخه الآن");
    expect(card.textContent).toContain("المتبقي الآن: 50 استخدامًا");
    const url = card.querySelector(".break-all")!.textContent!;
    expect(url).toMatch(/^http:\/\/qiyas\.test\/#\/apply\/plk_/);

    await click(buttonNamed(card, "نسخ الرابط"));
    expect(writeText).toHaveBeenCalledWith(url);
    expect(card.textContent).toContain("نُسخ الرابط.");
    // بعد الإغلاق بقي الرابط في قائمة الروابط (لا في جدول الدعوات)
    expect(rowsOf(host, LINKS_HEADER)).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("السقف خارج المدى يُرفض محليًا قبل أي طلب؛ وبلا حافظة يبقى الرابط ظاهرًا مع إرشاد النسخ اليدوي", async () => {
    const calls = api();
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    await click(buttonNamed(host, "إنشاء رابط"));
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    await setValue(fieldLabeled(dialog, "سقف الاستخدامات (1–500)"), "600");
    await setValue(fieldLabeled(dialog, "تاريخ الانتهاء (إلزامي)"), TOMORROW());
    await submit(dialog.querySelector("form"));
    expect(alerts(dialog)).toEqual(["اكتب عددًا صحيحًا من 1 إلى 500."]);
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);

    await setValue(fieldLabeled(dialog, "سقف الاستخدامات (1–500)"), "1");
    await submit(dialog.querySelector("form"));
    expect(calls.find((call) => call.method === "POST")?.body).toMatchObject({ max_uses: 1 });
    const card = freshCard(host);
    expect(card.textContent).toContain("المتبقي الآن: استخدام واحد");
    await click(buttonNamed(card, "نسخ الرابط"));
    expect(card.textContent).toContain("تعذّر النسخ التلقائي؛ حدّد الرابط وانسخه يدويًا.");
    expect(card.querySelector(".break-all")?.textContent).toMatch(/^http/);
    expect(errors).toEqual([]);
  });

  it("خطأ الخادم عند الحقل يظهر عنده ولا يمنع إعادة الإرسال بعد التصحيح", async () => {
    let tries = 0;
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      if (call.path === `/tests/${TEST_ID}/links`) {
        if (call.method === "POST") {
          tries += 1;
          return tries === 1
            ? errorReply(400, "VALIDATION", "قيمة غير مقبولة.", "Invalid value.", {
                field_errors: [{ field: "expires_at", message_ar: "تاريخ الانتهاء يجب أن يكون في المستقبل.", message_en: "Expiry must be in the future." }],
              })
            : { status: 201, body: createdLink() };
        }
        return { body: [] };
      }
      if (call.path === `/tests/${TEST_ID}`) return { body: testDetail({ id: TEST_ID, status: "published" }) };
      if (call.path.endsWith("/preview")) return { body: { ...PREVIEW, locale: "ar" } };
      return { body: invitationList([]) };
    });
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    await click(buttonNamed(host, "إنشاء رابط"));
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    await setValue(fieldLabeled(dialog, "تاريخ الانتهاء (إلزامي)"), TOMORROW());
    await submit(dialog.querySelector("form"));
    expect(alerts(dialog)).toEqual(["تاريخ الانتهاء يجب أن يكون في المستقبل.", "صحّح الحقول المعلَّمة ثم أعد المحاولة."]);

    // القيمة نفسها تُقبل هذه المرة (الخادم يحكم من جديد): ملاحظة الجولة السابقة لا تحبس النموذج
    await submit(dialog.querySelector("form"));
    expect(tries).toBe(2);
    expect(alerts(host)).toEqual([]);
    expect(freshCard(host).textContent).toContain("الرابط جاهز — انسخه الآن");
    expect(errors).toEqual([]);
  });

  it("الإيقاف فوري بطلب واحد، والاستئناف يعيد فتح الباب؛ والمستنفد والمنتهي بلا زر", async () => {
    const calls = api({ links: [linkSummary({ id: "l1" }), linkSummary({ id: "l2", max_uses: 3, uses_count: 3 }), linkSummary({ id: "l3", state: "expired" })] });
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    const rows = rowsOf(host, LINKS_HEADER);

    expect(rows[0].textContent).toContain("50 استخدامًا");
    expect(rows[0].textContent).toContain("0 / 50");
    expect(rows[0].textContent).toContain("مفتوح");
    expect(rows[1].textContent).toContain("0 استخدامات");
    expect(rows[1].textContent).toContain("3 / 3");
    expect(rows[1].textContent).toContain("مستنفد");
    expect(buttonsNamed(rows[1], "إيقاف")).toHaveLength(0);
    expect(rows[2].textContent).toContain("منتهٍ");
    expect(buttonsNamed(rows[2], "إيقاف")).toHaveLength(0);
    expect(host.textContent).toContain("الإيقاف فوري: يمنع بدء محاولات جديدة من الرابط");

    await click(buttonNamed(rows[0], "إيقاف"));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ is_paused: true });
    expect(host.textContent).toContain("أُوقف الرابط فورًا.");
    const pausedRow = rowsOf(host, LINKS_HEADER)[0];
    expect(pausedRow.textContent).toContain("موقوف");
    expect(buttonsNamed(pausedRow, "إيقاف")).toHaveLength(0);

    await click(buttonNamed(pausedRow, "استئناف"));
    expect(calls.filter((call) => call.method === "PATCH").at(-1)?.body).toEqual({ is_paused: false });
    expect(host.textContent).toContain("استُؤنف الرابط.");
    expect(host.textContent).not.toContain("أُوقف الرابط فورًا.");
    expect(errors).toEqual([]);
  });
});

describe("الدعوات البريدية", () => {
  it("اللصق يُرسل مصفوفة بريدات بلغة المعاينة، ونتيجة الإرسال تُعرض ثم تُحدَّث القائمة", async () => {
    const calls = api();
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    // بلا لغة مختارة تعيدها الخادم بالافتراضية للشركة فتُثبت القائمة عليها
    expect(fieldLabeled(host, "لغة بريد الدعوة")).toHaveProperty("value", "en");
    expect(calls.at(-1)?.path).toBe(`/tests/${TEST_ID}/invitations/preview`);
    expect(calls.at(-1)?.query.get("locale")).toBe("en");
    expect(host.textContent).toContain("نص الرسالة");

    await setValue(fieldLabeled(host, "البريدات — سطر أو فاصلة بين كل بريد وآخر"), "a@example.com, b@example.com\n");
    await submit(host.querySelector("form"));
    const sentCall = calls.find((call) => call.path === `/tests/${TEST_ID}/invitations` && call.method === "POST")!;
    expect(sentCall.body).toEqual({ emails: ["a@example.com", "b@example.com"], locale: "en" });
    expect(host.textContent).toContain("الدعوات المُرسلة: 2 — منها 2 جديدة و0 أُعيد إرسالها؛ و0 لمن بدأ الاختبار أو أنهاه فلم تُعاد. صالحة حتى");
    // المدخلات تُفرَّغ بعد الإرسال، والقائمة تُقرأ من جديد
    expect(fieldLabeled(host, "البريدات — سطر أو فاصلة بين كل بريد وآخر")).toHaveProperty("value", "");
    expect(calls.filter((call) => call.path === `/tests/${TEST_ID}/invitations` && call.method === "GET")).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it("لغة الرسالة اختيار المرسل: المعاينة تُعاد بلغتها وتُرسل مع الطلب", async () => {
    const calls = api();
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    await setValue(fieldLabeled(host, "لغة بريد الدعوة"), "ar");
    expect(calls.at(-1)?.query.get("locale")).toBe("ar");
    await setValue(fieldLabeled(host, "البريدات — سطر أو فاصلة بين كل بريد وآخر"), "a@example.com");
    await submit(host.querySelector("form"));
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ emails: ["a@example.com"], locale: "ar" });
    expect(errors).toEqual([]);
  });

  it("ملف CSV يُقرأ نصه فيُرسل csv_text كاملًا؛ والملف الفارغ محليًا لا يُرسل", async () => {
    const calls = api();
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    await click(buttonNamed(host, "ملف CSV"));
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.getAttribute("accept")).toContain(".csv");

    Object.defineProperty(input, "files", { value: [csvFile("list.csv", "email\nx@example.com\ny@example.com")], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await tick(20);
    await submit(host.querySelector("form"));
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ csv_text: "email\nx@example.com\ny@example.com", locale: "en" });

    // ملف فارغ: مشكلة محلية عند الحقل وبلا طلب ثانٍ
    Object.defineProperty(input, "files", { value: [csvFile("empty.csv", "")], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await tick(20);
    await submit(host.querySelector("form"));
    expect(alerts(host)).toContain("الملف فارغ.");
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("اللصق الفارغ: رسالة عند الحقل وبلا طلب", async () => {
    const calls = api();
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    await submit(host.querySelector("form"));
    expect(alerts(host)).toEqual(["أضف بريدًا واحدًا على الأقل."]);
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("سقف الدفعة من الخادم: الرسالة والإرشاد في الشريط بلا إرسال ثانٍ", async () => {
    const calls = api({
      send: () => errorReply(400, "BATCH_TOO_LARGE", "حد الدفعة 200 بريد؛ قسّم قائمتك إلى دفعات أصغر ثم أرسلها واحدة تلو الأخرى.", "Batch limit is 200 emails.", { max: 200, received: 250 }),
    });
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    await setValue(fieldLabeled(host, "البريدات — سطر أو فاصلة بين كل بريد وآخر"), "a@example.com");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toEqual(["حد الدفعة 200 بريد؛ قسّم قائمتك إلى دفعات أصغر ثم أرسلها واحدة تلو الأخرى."]);
    expect(host.textContent).not.toContain("الدعوات المُرسلة:");
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("خطأ صيغة البريد من الخادم عند حقل اللصق", async () => {
    const calls = api({
      send: () =>
        errorReply(400, "VALIDATION", "قيمة غير مقبولة.", "Invalid value.", {
          field_errors: [{ field: "emails", message_ar: "بريد غير صحيح: not-an-email", message_en: "Invalid email: not-an-email" }],
        }),
    });
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    await setValue(fieldLabeled(host, "البريدات — سطر أو فاصلة بين كل بريد وآخر"), "not-an-email");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toEqual(["بريد غير صحيح: not-an-email", "صحّح الحقول المعلَّمة ثم أعد المحاولة."]);
    expect(errors).toEqual([]);
  });

  it("حالات الدعوات الخمس بعداداتها، والفلتر والبحث في الاستعلام، وإعادة الإرسال الفردي بلغة الدعوة", async () => {
    const calls = api();
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    for (const chip of ["الكل (2)", "مرسلة (1)", "فُتحت (0)", "بدأ (1)", "أنهى (0)", "انتهت صلاحيتها (0)"]) {
      expect(host.textContent).toContain(chip);
    }
    const first = rowsOf(host, INVITATIONS_HEADER)[0];
    expect(first.textContent).toContain("sara@example.com");
    expect(first.textContent).toContain("سارة العلي");
    expect(first.textContent).toContain("مرسلة");
    expect(buttonsNamed(first, "إعادة الإرسال")).toHaveLength(1);
    // من بدأ الاختبار لا تُعاد دعوته
    expect(buttonsNamed(rowsOf(host, INVITATIONS_HEADER)[1], "إعادة الإرسال")).toHaveLength(0);

    await click(buttonNamed(host, "بدأ (1)"));
    expect(calls.at(-1)?.query.get("status")).toBe("started");
    await setValue(fieldLabeled(host, "بحث"), "b@exa");
    await tick(450);
    expect(calls.at(-1)?.query.get("q")).toBe("b@exa");
    expect(calls.at(-1)?.query.get("status")).toBe("started");
    expect(calls.at(-1)?.query.get("page")).toBe("1");

    await click(buttonNamed(first, "إعادة الإرسال"));
    const resend = calls.find((call) => call.path === "/invitations/inv-1/resend")!;
    expect(resend.body).toEqual({});
    expect(host.textContent).toContain("أُعيد إرسال الدعوة إلى sara@example.com؛ صالحة حتى");
    expect(errors).toEqual([]);
  });
});

describe("حالة الاختبار", () => {
  it("المسودة: إرشاد النشر أولًا، وبلا إنشاء رابط ولا نموذج إرسال", async () => {
    api({ test: testDetail({ id: TEST_ID, status: "draft" }) });
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    expect(host.textContent).toContain("انشر الاختبار أولًا؛ لا تُرسل الدعوات ولا تُنشأ الروابط لمسودة.");
    expect(buttonsNamed(host, "إنشاء رابط")).toHaveLength(0);
    expect(buttonsNamed(host, "لصق بريدات")).toHaveLength(0);
    expect(buttonsNamed(host, "إرسال الدعوات")).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("خطأ تحميل الاختبار: شريط وزر العودة", async () => {
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      return call.path === `/tests/${TEST_ID}` ? errorReply(404, "NOT_FOUND", "المسار غير موجود.", "Not found.") : undefined;
    });
    const { host, errors } = await render(<SharingPage id={TEST_ID} />);
    expect(alerts(host)).toEqual(["المسار غير موجود."]);
    expect(buttonsNamed(host, "العودة إلى الاختبارات")).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(errors).toEqual([]);
  });
});
