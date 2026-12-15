import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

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

/** (المرحلة 8) الحلقة الحية الكاملة ضد الـAPI الحقيقية وقاعدة حقيقية:
 * تسجيل شركة → شاشة الانتظار → تفعيل عبر CLI المشغل (كما يدويًا في MVP) → دخول
 * → إنشاء اختبار من قالب ونشره → رابط عام → محاولة متقدم كاملة (موافقة + تأكيد بريد
 * بالكود من email_log) → التسليم → لوحة النتائج تعرض المحاولة. أعمق تحقق تكاملي
 * بلا بريد حقيقي: كود التأكيد يُقرأ من قاعدة السجلات مباشرة عبر psql CLI. */
test("full live loop: company to candidate submission on real API", async ({ page }) => {
  test.setTimeout(240_000);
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

  // 2) التفعيل كما يفعله المشغل يدويًا (CLI من نفس مستودع التشغيل)
  const dbUrl = process.env.DATABASE_URL ?? "postgresql://postgres@/qiyas?host=/tmp/qiyas-pgdata";
  const slugRow = await run("/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql", [dbUrl, "-t", "-A", "-c", `SELECT slug FROM companies WHERE id = (SELECT company_id FROM staff_users WHERE email='${email}')`], { timeout: 30_000 });
  const slug = slugRow.stdout.trim();
  expect(slug, "slug الشركة المسجلة").toBeTruthy();
  const { stdout } = await run("bash", ["-c", `cd /home/z/my-project/qiyas && DATABASE_URL='${dbUrl}' pnpm --filter @qiyas/api cli:activate-company ${slug}`], { timeout: 60_000 });
  expect(stdout).toBeTruthy();

  // 3) الدخول بعد التفعيل
  await page.goto("/#/login");
  // انتظار جاهزية النموذج ثم تعبئة النوعين — والنقر بعد استقرار القيم (fill يكتب فعليًا)
  const emailField = page.locator('input[type="email"], input[name="email"]').first();
  await expect(emailField).toBeVisible({ timeout: 30_000 });
  // typing الحرفي (وليس fill) يطلق أحداث input التي يقرأها FormData عبر حالة React
  await emailField.click();
  await emailField.pressSequentially(email, { delay: 5 });
  await page.locator('input[type="password"]').first().pressSequentially(password, { delay: 5 });
  const submitBtn = page.getByRole("button", { name: /^دخول$/ });
  await expect(submitBtn).toBeVisible();
  await submitBtn.click();
  // الدخول ينجح فيظهر الترحيب الرئيسي (أو شاشة الانتظار إن أُعيد فحص التفعيل)
  await expect(page.getByText(/مرحبًا|استلمنا طلبك/).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => {});

  // 4) إنشاء اختبار من قالب (US-C5) ونشره (US-C8)
  await page.getByRole("button", { name: /الاختبارات|Tests/ }).first().click();
  await expect(page.getByRole("button", { name: /استخدام القالب|Use template/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /استخدام القالب|Use template/ }).first().click();
  await expect(page.getByText(/مسودة|Draft/i).first()).toBeVisible({ timeout: 15_000 });
  // نشر الاختبار: «مراجعة ونشر» يفتح مودال ملخص القواعد ثم «نشر الاختبار» (US-C8)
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
  // الرابط يظهر في قائمة الروابط كنص يحمل #/apply/ (الرمز لا يُسترجع من القاعدة لاحقًا)
  // الرابط الجديد يظهر في صندوق «الرابط الجاهز» (fresh) — نص ltr كامل داخل فقرة واحدة
  const freshBox = page.locator("p[dir=ltr]");
  await expect(freshBox.filter({ hasText: "#/apply/" }).first()).toBeVisible({ timeout: 15_000 });
  const linkText = (await freshBox.filter({ hasText: "#/apply/" }).first().textContent()) ?? "";
  const publicLink = linkText.trim();
  expect(publicLink, `الرابط الملتقط: «${publicLink}»`).toContain("#/apply/");
  expect(publicLink.startsWith("http"), "الرابط مطلق يبدأ بالبروتوكول").toBe(true);

  // 6) محاولة المتقدم (US-R1 إلى R8): صفحة التعريف → الاسم والبريد «متابعة» →
  // كود التأكيد (يُقرأ من سجل البريد في القاعدة) → الموافقة والبدء → الإجابة والتسليم
  await page.goto(publicLink);
  await expect(page.getByRole("heading", { name: /من أنت/ })).toBeVisible({ timeout: 15_000 });
  const candidateEmail = `e2e-candidate-${stamp}@example.com`;
  await page.getByRole("textbox", { name: /الاسم/ }).first().fill(`متقدم جودة ${stamp}`);
  await page.getByRole("textbox", { name: /البريد/ }).fill(candidateEmail);
  await page.getByRole("button", { name: /متابعة/ }).click();
  // كود التأكيد 6 أرقام وصل إلى سجل البريد (provider وحدة الاختبار تكتب email_log مباشرة)
  const code = await readConfirmCode(candidateEmail);
  expect(code, "كود التأكيد من سجل البريد").toMatch(/^\d{6}$/);
  await page.getByRole("textbox", { name: /الكود|الرمز/ }).first().fill(code);
  await page.getByRole("button", { name: /تأكيد|إدخال/ }).first().click();
  // الموافقة الصريحة (US-R2): علّم مربعها ثم «ابدأ الاختبار» — الزر معطل حتى التعليم
  // مربع الموافقة بتسميته الكاملة (فلكر .first() أحيانًا يفوّته) ثم زر البدء بعد تفعّله
  const consentBox = page.getByRole("checkbox", { name: /أوافق على بدء الاختبار/ });
  await consentBox.waitFor({ state: "visible", timeout: 20_000 });
  await consentBox.check();
  const startBtn = page.getByRole("button", { name: /ابدأ الاختبار/ });
  await expect(startBtn).toBeEnabled({ timeout: 10_000 });
  await startBtn.click();
  await page.waitForLoadState("networkidle").catch(() => {});
  // السؤال التجريبي أولًا (US-R3): بلا درجة، يجرب الأزرار ثم «التالي» يدخل الأسئلة الحقيقية
  // صفحة المحاولة تُحمّل كسولًا: أول دخول لها قد يستغرق جلب حزمتها (بمؤشر انتظار أطول)
  await expect(page.getByText(/سؤال تجريبي|سؤال 1/).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("radio", { name: /الرياض/ }).check();
  await page.getByRole("button", { name: /التالي/ }).click();
  // الأسئلة الحقيقية (20 سؤالًا بالقالب): أجب الأولى وتنقل حتى زر «تسليم» ثم أكّد
  await expect(page.getByText(/سؤال 1/).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: /التالي/ }).first().click();
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: /تسليم/ }).first().click();
  await expect(page.getByText(/تم التسليم|استلمنا إجاباتك/).first()).toBeVisible({ timeout: 15_000 });

  // 7) لوحة النتائج للموظف تعرض المحاولة (US-C11)
  await page.goto("/#/tests");
  await page.getByRole("button", { name: /متابعة|Results/ }).first().click();
  await expect(page.getByText(/متقدم جودة/).first()).toBeVisible({ timeout: 15_000 });
});


/** قراءة كود التأكيد المرسل للمتقدم من سجل البريد (email_log) عبر psql:
 * يستطلع حتى 30 ثانية — دورة العامل (5 ث) قد تتأخر عن لحظة الطلب. */
async function readConfirmCode(candidateEmail: string): Promise<string> {
  const psql = "/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql";
  const db = process.env.DATABASE_URL ?? "postgresql://postgres@/qiyas?host=/tmp/qiyas-pgdata";
  for (let i = 0; i < 15; i++) {
    const { stdout } = await run(psql, [db, "-t", "-A", "-c", `SELECT payload->>'code' FROM email_log WHERE to_email='${candidateEmail}' ORDER BY created_at DESC LIMIT 1`], { timeout: 30_000 });
    const code = stdout.trim();
    if (/^\d{6}$/.test(code)) return code;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return "";
}
