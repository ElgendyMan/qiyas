# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: smoke.spec.ts >> full live loop: company to candidate submission on real API
- Location: smoke.spec.ts:22:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText(/سؤال 1/).first()
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText(/سؤال 1/).first() with timeout 15000ms
  - waiting for getByText(/سؤال 1/).first()

```

```yaml
- banner:
  - heading "قياس" [level=1]
  - text: منصة اختبارات التوظيف
  - button "English"
- main:
  - heading "شركة جودة 1797350137558" [level=2]
  - paragraph: "الوظيفة: مطوّر واجهات أمامية"
  - term: الاختبار
  - definition: اختبار مطوّر واجهات أمامية
  - term: الأسئلة
  - definition: 20 سؤالًا
  - term: المدة
  - definition: 35 دقيقة
  - term: المحاولات المسموحة
  - definition: محاولة واحدة
  - heading "القواعد" [level=4]
  - list:
    - listitem: سؤال واحد في كل شاشة، وترتيب الأسئلة يختلف من متقدم إلى آخر.
    - listitem: تنقّل بين الأسئلة بأزرار «السابق» و«التالي»، وتُحفظ إجاباتك تلقائيًا أثناء التقدم.
    - listitem: الوقت يُحسب من ساعة الخادم لا من جهازك؛ وعند انتهاء المدة تُغلق المحاولة تلقائيًا بما أُجيب عنه.
  - heading "ما يُسجَّل خلال الجلسة" [level=4]
  - list:
    - listitem: "مغادرة صفحة الاختبار أو الانتقال إلى تبويب آخر: تُسجَّل وتُعدّ ويُظهرها التقرير لفريق الشركة."
    - listitem: لا يُحفظ من بياناتك شيء قبل أن توافق وتبدأ؛ فلا تسجيل ولا كلمة مرور.
  - paragraph: "وعد الرد: نرد على كل متقدم خلال 7 أيام."
  - paragraph: مرحبًا e2e-candidate-1797350137558
  - paragraph: استخدمت 0 من محاولة واحدة.
  - heading "الموافقة" [level=3]
  - paragraph: "أوافق على بدء الاختبار الآن، وأفهم الآتي: مغادرة صفحة الاختبار أو الانتقال إلى تبويب آخر تُسجَّل وتُعدّ ويُظهرها التقرير لفريق الشركة. ويُطلب مني ملء الشاشة عند البدء، وخروجي منها يُسجَّل ويُظهره التقرير. والنسخ واللصق معطلان في نصوص الأسئلة. والوقت يُحسب من ساعة الخادم لا من جهازي؛ وعند انتهاء المدة تُغلق المحاولة تلقائيًا بما أُجيب عليه. وتُحفظ إجاباتي تلقائيًا أثناء التقدم."
  - checkbox "قرأت ما يُسجَّل أثناء الجلسة وأوافق على بدء الاختبار الآن." [checked]
  - text: قرأت ما يُسجَّل أثناء الجلسة وأوافق على بدء الاختبار الآن.
  - alert: الطلب غير صالح.
  - button "ابدأ الاختبار"
  - button "ليست بياناتي — تعديلها"
```

# Test source

```ts
  18  |  * تسجيل شركة → شاشة الانتظار → تفعيل عبر CLI المشغل (كما يدويًا في MVP) → دخول
  19  |  * → إنشاء اختبار من قالب ونشره → رابط عام → محاولة متقدم كاملة (موافقة + تأكيد بريد
  20  |  * بالكود من email_log) → التسليم → لوحة النتائج تعرض المحاولة. أعمق تحقق تكاملي
  21  |  * بلا بريد حقيقي: كود التأكيد يُقرأ من قاعدة السجلات مباشرة عبر psql CLI. */
  22  | test("full live loop: company to candidate submission on real API", async ({ page }) => {
  23  |   test.setTimeout(240_000);
  24  |   const stamp = Date.now();
  25  |   const email = `e2e-owner-${stamp}@example.com`;
  26  |   const password = "e2e-Pass-123456";
  27  | 
  28  |   // 1) التسجيل → شاشة الانتظار (قيد التفعيل)
  29  |   await page.goto("/#/register");
  30  |   await page.getByLabel(/اسم الشركة|Company name/).first().fill(`شركة جودة ${stamp}`);
  31  |   await page.getByLabel(/البريد الإلكتروني|Email/i).first().fill(email);
  32  |   await page.getByLabel(/كلمة المرور|Password/i).first().fill(password);
  33  |   await page.getByLabel(/تأكيد كلمة المرور|Confirm/i).first().fill(password);
  34  |   await page.getByRole("button", { name: /إنشاء الحساب|Create/ }).click();
  35  |   await expect(page.getByText(/استلمنا طلبك|قيد المراجعة/).first()).toBeVisible({ timeout: 15_000 });
  36  | 
  37  |   // 2) التفعيل كما يفعله المشغل يدويًا (CLI من نفس مستودع التشغيل)
  38  |   const dbUrl = process.env.DATABASE_URL ?? "postgresql://postgres@/qiyas?host=/tmp/qiyas-pgdata";
  39  |   const slugRow = await run("/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql", [dbUrl, "-t", "-A", "-c", `SELECT slug FROM companies WHERE id = (SELECT company_id FROM staff_users WHERE email='${email}')`], { timeout: 30_000 });
  40  |   const slug = slugRow.stdout.trim();
  41  |   expect(slug, "slug الشركة المسجلة").toBeTruthy();
  42  |   const { stdout } = await run("bash", ["-c", `cd /home/z/my-project/qiyas && DATABASE_URL='${dbUrl}' pnpm --filter @qiyas/api cli:activate-company ${slug}`], { timeout: 60_000 });
  43  |   expect(stdout).toBeTruthy();
  44  | 
  45  |   // 3) الدخول بعد التفعيل
  46  |   await page.goto("/#/login");
  47  |   // انتظار جاهزية النموذج ثم تعبئة النوعين — والنقر بعد استقرار القيم (fill يكتب فعليًا)
  48  |   const emailField = page.locator('input[type="email"], input[name="email"]').first();
  49  |   await expect(emailField).toBeVisible({ timeout: 30_000 });
  50  |   // typing الحرفي (وليس fill) يطلق أحداث input التي يقرأها FormData عبر حالة React
  51  |   await emailField.click();
  52  |   await emailField.pressSequentially(email, { delay: 5 });
  53  |   await page.locator('input[type="password"]').first().pressSequentially(password, { delay: 5 });
  54  |   const submitBtn = page.getByRole("button", { name: /^دخول$/ });
  55  |   await expect(submitBtn).toBeVisible();
  56  |   await submitBtn.click();
  57  |   // الدخول ينجح فيظهر الترحيب الرئيسي (أو شاشة الانتظار إن أُعيد فحص التفعيل)
  58  |   await expect(page.getByText(/مرحبًا|استلمنا طلبك/).first()).toBeVisible({ timeout: 30_000 });
  59  |   await page.waitForLoadState("networkidle").catch(() => {});
  60  | 
  61  |   // 4) إنشاء اختبار من قالب (US-C5) ونشره (US-C8)
  62  |   await page.getByRole("button", { name: /الاختبارات|Tests/ }).first().click();
  63  |   await expect(page.getByRole("button", { name: /استخدام القالب|Use template/ }).first()).toBeVisible({ timeout: 15_000 });
  64  |   await page.getByRole("button", { name: /استخدام القالب|Use template/ }).first().click();
  65  |   await expect(page.getByText(/مسودة|Draft/i).first()).toBeVisible({ timeout: 15_000 });
  66  |   // نشر الاختبار: «مراجعة ونشر» يفتح مودال ملخص القواعد ثم «نشر الاختبار» (US-C8)
  67  |   await page.getByRole("button", { name: /مراجعة ونشر/ }).first().click();
  68  |   await expect(page.getByText(/مراجعة قبل النشر/).first()).toBeVisible({ timeout: 15_000 });
  69  |   await page.getByRole("button", { name: /نشر الاختبار/ }).first().click();
  70  |   await expect(page.getByText(/منشور/).first()).toBeVisible({ timeout: 15_000 });
  71  | 
  72  |   // 5) رابط عام جديد (US-C10): مودال إنشاء يطلب سقف الاستخدامات وتاريخ الانتهاء
  73  |   await page.getByRole("button", { name: /الدعوات والروابط|Invitations/ }).first().click();
  74  |   await page.getByRole("button", { name: /إنشاء رابط/ }).first().click();
  75  |   await expect(page.getByRole("dialog", { name: /إنشاء رابط/ })).toBeVisible({ timeout: 15_000 });
  76  |   // الحقل datetime-local: قيمة بصيغة «YYYY-MM-DDTHH:mm» بتوقيت محلي (بلا Z)
  77  |   const when = new Date(Date.now() + 7 * 86_400_000);
  78  |   const in7days = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}T12:00`;
  79  |   await page.getByRole("textbox", { name: /تاريخ الانتهاء/ }).fill(in7days);
  80  |   await page.getByRole("button", { name: /^إنشاء$/ }).click();
  81  |   // الرابط يظهر في قائمة الروابط كنص يحمل #/apply/ (الرمز لا يُسترجع من القاعدة لاحقًا)
  82  |   // الرابط الجديد يظهر في صندوق «الرابط الجاهز» (fresh) — نص ltr كامل داخل فقرة واحدة
  83  |   const freshBox = page.locator("p[dir=ltr]");
  84  |   await expect(freshBox.filter({ hasText: "#/apply/" }).first()).toBeVisible({ timeout: 15_000 });
  85  |   const linkText = (await freshBox.filter({ hasText: "#/apply/" }).first().textContent()) ?? "";
  86  |   const publicLink = linkText.trim();
  87  |   expect(publicLink, `الرابط الملتقط: «${publicLink}»`).toContain("#/apply/");
  88  |   expect(publicLink.startsWith("http"), "الرابط مطلق يبدأ بالبروتوكول").toBe(true);
  89  | 
  90  |   // 6) محاولة المتقدم (US-R1 إلى R8): صفحة التعريف → الاسم والبريد «متابعة» →
  91  |   // كود التأكيد (يُقرأ من سجل البريد في القاعدة) → الموافقة والبدء → الإجابة والتسليم
  92  |   await page.goto(publicLink);
  93  |   await expect(page.getByRole("heading", { name: /من أنت/ })).toBeVisible({ timeout: 15_000 });
  94  |   const candidateEmail = `e2e-candidate-${stamp}@example.com`;
  95  |   await page.getByRole("textbox", { name: /الاسم/ }).first().fill(`متقدم جودة ${stamp}`);
  96  |   await page.getByRole("textbox", { name: /البريد/ }).fill(candidateEmail);
  97  |   await page.getByRole("button", { name: /متابعة/ }).click();
  98  |   // كود التأكيد 6 أرقام وصل إلى سجل البريد (provider وحدة الاختبار تكتب email_log مباشرة)
  99  |   const code = await readConfirmCode(candidateEmail);
  100 |   expect(code, "كود التأكيد من سجل البريد").toMatch(/^\d{6}$/);
  101 |   await page.getByRole("textbox", { name: /الكود|الرمز/ }).first().fill(code);
  102 |   await page.getByRole("button", { name: /تأكيد|إدخال/ }).first().click();
  103 |   // الموافقة الصريحة (US-R2): علّم مربعها ثم «ابدأ الاختبار» — الزر معطل حتى التعليم
  104 |   // مربع الموافقة بتسميته الكاملة (فلكر .first() أحيانًا يفوّته) ثم زر البدء بعد تفعّله
  105 |   const consentBox = page.getByRole("checkbox", { name: /أوافق على بدء الاختبار/ });
  106 |   await consentBox.waitFor({ state: "visible", timeout: 20_000 });
  107 |   await consentBox.check();
  108 |   const startBtn = page.getByRole("button", { name: /ابدأ الاختبار/ });
  109 |   await expect(startBtn).toBeEnabled({ timeout: 10_000 });
  110 |   await startBtn.click();
  111 |   await page.waitForLoadState("networkidle").catch(() => {});
  112 |   // السؤال التجريبي أولًا (US-R3): بلا درجة، يجرب الأزرار ثم «التالي» يدخل الأسئلة الحقيقية
  113 |   // صفحة المحاولة تُحمّل كسولًا: أول دخول لها قد يستغرق جلب حزمتها (بمؤشر انتظار أطول)
  114 |   await expect(page.getByText(/سؤال تجريبي|سؤال 1/).first()).toBeVisible({ timeout: 60_000 });
  115 |   await page.getByRole("radio", { name: /الرياض/ }).check();
  116 |   await page.getByRole("button", { name: /التالي/ }).click();
  117 |   // الأسئلة الحقيقية (20 سؤالًا بالقالب): أجب الأولى وتنقل حتى زر «تسليم» ثم أكّد
> 118 |   await expect(page.getByText(/سؤال 1/).first()).toBeVisible({ timeout: 15_000 });
      |                                                  ^ Error: expect(locator).toBeVisible() failed
  119 |   await page.getByRole("radio").first().check();
  120 |   await page.getByRole("button", { name: /التالي/ }).first().click();
  121 |   await page.getByRole("radio").first().check();
  122 |   await page.getByRole("button", { name: /تسليم/ }).first().click();
  123 |   await expect(page.getByText(/تم التسليم|استلمنا إجاباتك/).first()).toBeVisible({ timeout: 15_000 });
  124 | 
  125 |   // 7) لوحة النتائج للموظف تعرض المحاولة (US-C11)
  126 |   await page.goto("/#/tests");
  127 |   await page.getByRole("button", { name: /متابعة|Results/ }).first().click();
  128 |   await expect(page.getByText(/متقدم جودة/).first()).toBeVisible({ timeout: 15_000 });
  129 | });
  130 | 
  131 | 
  132 | /** قراءة كود التأكيد المرسل للمتقدم من سجل البريد (email_log) عبر psql:
  133 |  * يستطلع حتى 30 ثانية — دورة العامل (5 ث) قد تتأخر عن لحظة الطلب. */
  134 | async function readConfirmCode(candidateEmail: string): Promise<string> {
  135 |   const psql = "/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql";
  136 |   const db = process.env.DATABASE_URL ?? "postgresql://postgres@/qiyas?host=/tmp/qiyas-pgdata";
  137 |   for (let i = 0; i < 15; i++) {
  138 |     const { stdout } = await run(psql, [db, "-t", "-A", "-c", `SELECT payload->>'code' FROM email_log WHERE to_email='${candidateEmail}' ORDER BY created_at DESC LIMIT 1`], { timeout: 30_000 });
  139 |     const code = stdout.trim();
  140 |     if (/^\d{6}$/.test(code)) return code;
  141 |     await new Promise((resolve) => setTimeout(resolve, 2_000));
  142 |   }
  143 |   return "";
  144 | }
  145 | 
```