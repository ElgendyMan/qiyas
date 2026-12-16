import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { DB_URL, OUTBOX_DIR as OUTBOX, ROOT } from "./env.js";

const run = promisify(execFile);

/** دخان المعلم صفر: الصفحة تفتح بالعربية من اليمين لليسار، وتحويل اللغة يقلب الاتجاه. */
test("opens Arabic RTL and language switch flips direction", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/قياس/);
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
  await page.getByRole("button", { name: "English" }).click();
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("ltr");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(/Sign in/);
});

/** (المرحلة 8) الحلقة الحية الكاملة ضد الـAPI والعامل وقاعدة حقيقية:
 * تسجيل شركة → شاشة الانتظار → تفعيل عبر CLI المشغل (كما يدويًا في MVP) → دخول
 * → إنشاء اختبار من قالب ونشره → رابط عام → دخول متقدم (تعرف، كود تأكيد البريد الذي
 * أرسله العامل إلى صندوق مزود file، موافقة، سؤال تجريبي) → الإجابة عن كل الأسئلة مع
 * حفظ كل إجابة → المراجعة والتسليم المؤكد → شاشة التأكيد → لوحة النتائج وتقرير المتقدم
 * وطابور مراجعة المقالية. بلا بريد حقيقي وبلا سباق مع مسح الحمولة في سجل البريد:
 * الكود يُقرأ من الملف الذي كتبه مزود file لحظة الإرسال.
 * بيئة التشغيل يُشغّلها playwright.config: الـAPI وعامل بمزود file وواجهة vite على منافذ مستقلة،
 * والصندوق من env.ts. */
test("full live loop: company to candidate submission on real API", async ({ page }) => {
  test.setTimeout(300_000);
  const stamp = Date.now();
  const email = `e2e-owner-${stamp}@example.com`;
  const password = "e2e-Pass-123456";

  // 1) التسجيل → شاشة الانتظار (قيد التفعيل)
  await page.goto("/#/register");
  await page.getByLabel(/اسم الشركة|Company name/).first().fill(`شركة جودة ${stamp}`);
  await page.getByLabel(/البريد الإلكتروني|Email/i).first().fill(email);
  await page.getByLabel(/كلمة المرور|Password/i).first().fill(password);
  await page.getByLabel(/تأكيد كلمة المرور|Confirm/i).first().fill(password);
  await page.getByRole("button", { name: /إنشاء الحساب|Create/ }).click();
  await expect(page.getByText(/استلمنا طلبك|قيد المراجعة/).first()).toBeVisible({ timeout: 15_000 });

  // 2) التفعيل كما يفعله المشغل يدويًا: رمز الشركة من القاعدة ثم CLI من مستودع التشغيل نفسه
  const slug = await companySlug(email);
  expect(slug, "رمز الشركة المسجلة").toBeTruthy();
  const { stdout } = await run("pnpm", ["--filter", "@qiyas/api", "cli:activate-company", slug], { cwd: ROOT, timeout: 60_000, env: { ...process.env, DATABASE_URL: DB_URL } });
  expect(stdout).toBeTruthy();

  // 3) الدخول بعد التفعيل
  await page.goto("/#/login");
  const emailField = page.locator('input[type="email"], input[name="email"]').first();
  await expect(emailField).toBeVisible({ timeout: 30_000 });
  // الكتابة حرفًا حرفًا (لا fill) تطلق أحداث input التي يقرأها React على مدخل محكوم
  await emailField.click();
  await emailField.pressSequentially(email, { delay: 5 });
  await page.locator('input[type="password"]').first().pressSequentially(password, { delay: 5 });
  await page.getByRole("button", { name: /^دخول$/ }).click();
  // الدخول ينجح فيظهر الترحيب الرئيسي (أو شاشة الانتظار إن أُعيد فحص التفعيل)
  await expect(page.getByText(/مرحبًا|استلمنا طلبك/).first()).toBeVisible({ timeout: 30_000 });

  // 4) إنشاء اختبار من قالب (US-C5) ونشره (US-C8)
  await page.getByRole("button", { name: /الاختبارات|Tests/ }).first().click();
  await page.getByRole("button", { name: /استخدام القالب|Use template/ }).first().click();
  await expect(page.getByText(/مسودة|Draft/i).first()).toBeVisible({ timeout: 15_000 });
  // «مراجعة ونشر» يفتح مودال ملخص القواعد ثم «نشر الاختبار» (US-C8)
  await page.getByRole("button", { name: /مراجعة ونشر/ }).first().click();
  await expect(page.getByText(/مراجعة قبل النشر/).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /نشر الاختبار/ }).first().click();
  await expect(page.getByText(/منشور/).first()).toBeVisible({ timeout: 15_000 });

  // 5) رابط عام جديد (US-C10): مودال إنشاء يطلب سقف الاستخدامات وتاريخ الانتهاء
  await page.getByRole("button", { name: /الدعوات والروابط|Invitations/ }).first().click();
  await page.getByRole("button", { name: /إنشاء رابط/ }).first().click();
  await expect(page.getByRole("dialog", { name: /إنشاء رابط/ })).toBeVisible({ timeout: 15_000 });
  // الحقل datetime-local: قيمة بصيغة «YYYY-MM-DDTHH:mm» بتوقيت محلي (بلا Z)
  const when = new Date(Date.now() + 7 * 86_400_000);
  const in7days = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}T12:00`;
  await page.getByRole("textbox", { name: /تاريخ الانتهاء/ }).fill(in7days);
  await page.getByRole("button", { name: /^إنشاء$/ }).click();
  // الرابط الجديد يظهر في صندوق «الرابط الجاهز» — نص ltr كامل داخل فقرة واحدة (الرمز لا يُسترجع من القاعدة لاحقًا)
  const freshBox = page.locator("p[dir=ltr]").filter({ hasText: "#/apply/" }).first();
  await expect(freshBox).toBeVisible({ timeout: 15_000 });
  const publicLink = ((await freshBox.textContent()) ?? "").trim();
  expect(publicLink, `الرابط الملتقط: «${publicLink}»`).toContain("#/apply/");
  expect(publicLink.startsWith("http"), "الرابط مطلق يبدأ بالبروتوكول").toBe(true);

  // 6) دخول المتقدم (US-R1): تعريف ثم تعرف — الاسم والبريد و«متابعة»
  await page.goto(publicLink);
  await expect(page.getByRole("heading", { name: /من أنت/ })).toBeVisible({ timeout: 15_000 });
  const candidateEmail = `e2e-candidate-${stamp}@example.com`;
  const candidateName = `متقدم جودة ${stamp}`;
  await page.getByRole("textbox", { name: /الاسم/ }).first().fill(candidateName);
  await page.getByRole("textbox", { name: /البريد/ }).fill(candidateEmail);
  await page.getByRole("button", { name: /متابعة/ }).click();
  // (المرحلة 2) شاشة كود التأكيد تحل محل نموذج التعرف: حقل الكود هو مدخل الشاشة الوحيد،
  // ولا موافقة ولا عدادات قبله (كشف صفري قبل إثبات ملكية البريد)
  await expect(page.getByRole("heading", { name: "تأكيد بريدك" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("textbox", { name: "الكود" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(1);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  // الكود من صندوق بريد مزود file: أرسله العامل فعلًا من طابور email_log
  const code = await readConfirmCode(candidateEmail);
  expect(code, `كود التأكيد المرسل إلى ${candidateEmail} في ${OUTBOX} — العامل يعمل بمزود file؟`).toMatch(/^\d{6}$/);
  await page.getByRole("textbox", { name: "الكود" }).fill(code);
  await page.getByRole("button", { name: "تأكيد", exact: true }).click();
  // الموافقة الصريحة (US-R2): مربعها بتسميته الكاملة، وزر البدء معطل حتى تعليمه
  const consentBox = page.getByRole("checkbox", { name: /أوافق على بدء الاختبار/ });
  await consentBox.waitFor({ state: "visible", timeout: 20_000 });
  const startBtn = page.getByRole("button", { name: "ابدأ الاختبار", exact: true });
  await expect(startBtn).toBeDisabled();
  await consentBox.check();
  await expect(startBtn).toBeEnabled();
  await startBtn.click();

  // السؤال التجريبي (US-R3) على صفحة التعريف نفسها: بلا درجة ولا إشارات — «التالي» يبدأ الأسئلة الحقيقية.
  // شاشة «يُجهَّز الاختبار» عابرة (عمره مدة طلب البدء) فلا يُنتظر ظهورها؛ يُنتظر صفحة المحاولة نفسها.
  await expect(page.getByText("سؤال تجريبي — بلا درجة")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("radio", { name: /الرياض/ }).check();
  await page.getByRole("button", { name: "التالي", exact: true }).click();
  // صفحة المحاولة تُحمّل كسولًا: أول دخول قد ينتظر جلب حزمتها
  const position = page.getByText(/^سؤال \d+ من \d+$/);
  await expect(position).toBeVisible({ timeout: 60_000 });
  const total = Number(((await position.textContent()) ?? "").match(/من\s*(\d+)/)?.[1]);
  expect(total, "عدد أسئلة الاختبار من مؤشر الموضع").toBeGreaterThanOrEqual(10);

  // كل الأسئلة (US-R4 وUS-R6): الاختيار يُختار والمقال يُكتب، وكل إجابة تُحفظ قبل التنقل
  const essayTexts: string[] = [];
  const saved = page.locator('[data-save-state="saved"]');
  for (let at = 1; at <= total; at += 1) {
    await expect(position).toHaveText(`سؤال ${at} من ${total}`);
    const essay = page.getByPlaceholder("اكتب إجابتك هنا…");
    if (await essay.count()) {
      const text = `إجابة السؤال ${at}: حلّلت المطلوب، نفّذته خطوة خطوة، ثم اختبرت النتيجة.`;
      essayTexts.push(text);
      // المقال يُكتب حرفًا حرفًا: حدث input لكل حرف يقرأه React، ثم حفظ بعد وقفة الكتابة
      await essay.pressSequentially(text, { delay: 2 });
    } else {
      await page.getByRole("radio").first().check();
    }
    await expect(saved).toBeVisible({ timeout: 20_000 });
    if (at < total) await page.getByRole("button", { name: "التالي", exact: true }).click();
  }
  expect(essayTexts.length, "قالب الواجهات الأمامية فيه أسئلة مقالية").toBeGreaterThanOrEqual(1);

  // المراجعة النهائية والتسليم المؤكد (US-R8): ملخص «أجبت الكل»، فتأكيد، فشاشة تأكيد بلا رجوع
  await page.getByRole("button", { name: "المراجعة والتسليم", exact: true }).click();
  await expect(page.getByRole("heading", { name: "المراجعة النهائية" })).toBeVisible();
  await expect(page.getByText(`أجبت ${total} من ${total}`)).toBeVisible();
  await page.getByRole("button", { name: "سلّم الاختبار", exact: true }).click();
  await expect(page.getByRole("heading", { name: "تسليم الاختبار نهائيًا؟" })).toBeVisible();
  await page.getByRole("button", { name: "نعم، سلّم الاختبار", exact: true }).click();
  await expect(page.getByRole("heading", { name: "تم إرسال اختبارك" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("لا يمكن تعديل إجاباتك بعد الآن.")).toBeVisible();

  // 7) لوحة النتائج للموظف (US-C11): المتقدم في الجدول، وعداد «أنهى» 1، وحالته مبدئية (المقال ينتظر المراجعة)
  await page.goto("/#/tests");
  await page.getByRole("button", { name: "النتائج", exact: true }).first().click();
  await expect(page.getByText(candidateName, { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(candidateEmail, { exact: true })).toBeVisible();
  await expect(page.getByTestId("counter-finished")).toHaveText("1");
  await expect(page.getByText("مبدئية", { exact: true })).toBeVisible();
  // تقرير المتقدم: الحالة «مُسلَّمة بانتظار المراجعة» — لا درجة نهائية قبل تصحيح المقال
  await page.getByRole("button", { name: "التقرير", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "تقرير المتقدم" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("مُسلَّمة بانتظار المراجعة").first()).toBeVisible();
  // طابور مراجعة المقالية (US-C12): مقالات المتقدم الثلاثة تنتظر التصحيح بنصها كما كُتبت
  await page.goto("/#/reviews");
  await expect(page.getByRole("heading", { name: "طابور مراجعة المقالية" })).toBeVisible({ timeout: 30_000 });
  for (const text of essayTexts) await expect(page.getByText(text, { exact: true })).toHaveCount(1);
});

/** رمز الشركة المسجلة لبريد مالكها — من القاعدة بمشغّل pg من مساحة الـAPI نفسها: يعمل محليًا وفي CI
 *  بلا عميل psql على المسار. بريد المالك معامل استعلام معطى من البيئة، لا يُدمج في نص الاستعلام. */
async function companySlug(ownerEmail: string): Promise<string> {
  const { stdout } = await run("pnpm", ["--filter", "@qiyas/api", "exec", "node", "--input-type=module", "-e", SLUG_QUERY], {
    cwd: ROOT,
    timeout: 60_000,
    env: { ...process.env, SLUG_QUERY_DB: DB_URL, SLUG_QUERY_EMAIL: ownerEmail },
  });
  return stdout.trim();
}

const SLUG_QUERY = `
  import pg from "pg";
  const pool = new pg.Pool({ connectionString: process.env.SLUG_QUERY_DB });
  const { rows } = await pool.query("SELECT slug FROM companies WHERE id = (SELECT company_id FROM staff_users WHERE email = $1)", [process.env.SLUG_QUERY_EMAIL]);
  await pool.end();
  if (rows[0]) process.stdout.write(rows[0].slug);
`;

/** كود التأكيد المرسل لمتقدم من صندوق مزود file — يستطلع حتى 40 ثانية (دورة العامل ثانيتان).
 * ملف الرسالة يُكتب باسم مؤقت ثم يُعاد تسميته، فلا يُقرأ ملف نصف مكتوب. */
async function readConfirmCode(candidateEmail: string): Promise<string> {
  for (let i = 0; i < 20; i += 1) {
    const code = await outboxCode(candidateEmail);
    if (code) return code;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return "";
}

async function outboxCode(candidateEmail: string): Promise<string | null> {
  let names: string[];
  try {
    names = await fs.readdir(OUTBOX);
  } catch {
    return null;
  }
  for (const name of names) {
    if (!name.endsWith("-confirm-code.json")) continue;
    try {
      const mail = JSON.parse(await fs.readFile(join(OUTBOX, name), "utf8")) as { to?: string; payload?: { code?: unknown } };
      if (mail.to !== candidateEmail) continue;
      const code = String(mail.payload?.code ?? "");
      return /^\d{6}$/.test(code) ? code : null;
    } catch {
      // ليس ملف رسالة صالحًا (حذف أو إعادة تسمية أثناء القراءة): يُتجاوز
    }
  }
  return null;
}
