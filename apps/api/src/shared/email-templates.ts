/**
 * نصوص البريد الصادرة عن المنصة (عربي/إنجليزي): دالة واحدة تُنتج النص المعروض في المعاينة
 * قبل الإرسال والنص المُرسل فعلًا، فلا يختلف ما يراه المرسل عما يصل المتقدم (US-C9).
 * بريد الدعوة يذكر: اسم الشركة، والوظيفة، والمدة، وعدد الأسئلة، ورابط الدخول.
 */

export interface RenderedEmail {
  subject: string;
  body: string;
}

type Payload = Record<string, unknown>;
type Locale = "ar" | "en";

const text = (value: unknown): string => String(value ?? "");

/** تاريخ الصلاحية بلغة الرسالة وأرقام لاتينية وتقويم ميلادي. */
function formatDate(value: unknown, locale: Locale): string {
  const time = Date.parse(text(value));
  if (!Number.isFinite(time)) return text(value);
  return new Date(time).toLocaleDateString(locale === "ar" ? "ar-SA-u-nu-latn-cal-gregory" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function invitation(payload: Payload): RenderedEmail {
  const locale: Locale = payload.locale === "en" ? "en" : "ar";
  const company = text(payload.company_name);
  const job = text(payload.job_title);
  const test = text(payload.test_title) || job;
  // وعد الرد من إعدادات الشركة (US-C18): مدة موجزة بلغة الرسالة
  const replyDays = Number(payload.reply_promise_days);
  const reply =
    Number.isFinite(replyDays) && replyDays > 0
      ? locale === "ar"
        ? `الرد بالنتيجة: خلال ${replyDays} ${replyDays === 1 ? "يوم" : replyDays === 2 ? "يومين" : replyDays <= 10 ? "أيام" : "يومًا"}`
        : `You will hear back: within ${replyDays} ${replyDays === 1 ? "day" : "days"}`
      : "";
  const facts = [
    locale === "ar" ? `الاختبار: ${test}` : `Test: ${test}`,
    locale === "ar" ? `عدد الأسئلة: ${text(payload.question_count)}` : `Questions: ${text(payload.question_count)}`,
    locale === "ar" ? `المدة: ${text(payload.duration_min)} دقيقة` : `Duration: ${text(payload.duration_min)} minutes`,
    locale === "ar" ? `المحاولات المسموحة: ${text(payload.attempts_allowed)}` : `Attempts allowed: ${text(payload.attempts_allowed)}`,
    ...(reply ? [reply] : []),
  ].join("\n");
  if (locale === "en") {
    return {
      subject: `Invitation to take the ${job} assessment — ${company}`,
      body: `Hello ${text(payload.candidate_name)},

The ${company} team invites you to take the hiring assessment for this role: ${job}.

${facts}

Open this link to start — it is valid until ${formatDate(payload.expires_at, "en")}:
${text(payload.link)}

If you are not the intended recipient, please ignore this message.

${company} team`,
    };
  }
  return {
    subject: `دعوة لإجراء اختبار ${job} — ${company}`,
    body: `السلام عليك ${text(payload.candidate_name)}،

يدعوك فريق «${company}» لإجراء اختبار التوظيف الخاص بالوظيفة التالية: ${job}.

${facts}

افتح الرابط التالي لبدء الاختبار — وهو صالح حتى ${formatDate(payload.expires_at, "ar")}:
${text(payload.link)}

إن لم تكن أنت صاحب هذا البريد فتجاهل الرسالة.

فريق ${company}`,
  };
}

function staffMail(payload: Payload, kind: "verify-email" | "password-reset" | "staff-invite"): RenderedEmail {
  const locale: Locale = payload.locale === "en" ? "en" : "ar";
  const company = text(payload.company_name);
  const link = text(payload.link);
  if (kind === "verify-email") {
    return locale === "en"
      ? { subject: `Your company account on Qiyas${company ? ` — ${company}` : ""}`, body: `Welcome to Qiyas.\n\nThe company account «${company || "your company"}» was created and becomes usable after the Qiyas team activates it.\nSign in from: ${link}\n\nQiyas team` }
      : { subject: `حساب شركتك على قياس${company ? ` — ${company}` : ""}`, body: `أهلًا بك في قياس.\n\nأُنشئ حساب الشركة «${company || "شركتك"}» ويصبح جاهزًا بعد تفعيله من فريق قياس.\nادخل من: ${link}\n\nفريق قياس` };
  }
  if (kind === "password-reset") {
    return locale === "en"
      ? { subject: "Reset your Qiyas password", body: `Hello,\n\nA link was created to set a new password for your account. The link works once and is valid for 60 minutes:\n${link}\n\nIf you did not request this, ignore this message.\n\nQiyas team` }
      : { subject: "استعادة كلمة المرور على قياس", body: `السلام عليك،\n\nأُنشئ رابط لتعيين كلمة مرور جديدة لحسابك. الرابط يعمل لمرة واحدة وصالح 60 دقيقة:\n${link}\n\nإن لم تطلب ذلك فتجاهل الرسالة.\n\nفريق قياس` };
  }
  return locale === "en"
    ? { subject: `Invitation to join the ${company || "company"} team on Qiyas`, body: `Hello,\n\nYou were added as a team member of «${company || "your company"}» on Qiyas. Create your password from this link — it works once and is valid for 7 days:\n${link}\n\nIf you were not expecting this, ignore this message.\n\nQiyas team` }
    : { subject: `دعوة للانضمام إلى فريق «${company || "شركتك"}» على قياس`, body: `السلام عليك،\n\nأُضفت عضوًا في فريق «${company || "شركتك"}» على قياس. أنشئ كلمة مرورك من الرابط التالي — يعمل لمرة واحدة وصالح 7 أيام:\n${link}\n\nإن لم تكن تتوقع هذه الرسالة فتجاهلها.\n\nفريق قياس` };
}

/** إشعار التسليم (US-C11): يصل كل عضو غير مكتوم خلال دقيقة من إغلاق محاولة بتسليم متقدمها أو انتهاء وقتها. */
function attemptSubmitted(payload: Payload): RenderedEmail {
  const locale: Locale = payload.locale === "en" ? "en" : "ar";
  const company = text(payload.company_name);
  const test = text(payload.test_title);
  const candidate = text(payload.candidate_name);
  const attemptNo = text(payload.attempt_no);
  const link = text(payload.link);
  const timedOut = payload.closed_via === "system";
  const final = payload.final === true;
  const score = Number(payload.score_pct);
  const scoreLine = final
    ? Number.isFinite(score)
      ? locale === "ar" ? `الدرجة النهائية: ${score}%` : `Final score: ${score}%`
      : ""
    : locale === "ar"
      ? "الدرجة مبدئية حتى تكتمل مراجعة الإجابات المقالية."
      : "The score is provisional until the essay answers are reviewed.";
  const howLine = timedOut
    ? locale === "ar" ? "انتهت مهلة المحاولة وسُلِّمت بما أُجيب عنه." : "The attempt's time ended and it was submitted with what was answered."
    : locale === "ar" ? "سلّم المتقدم اختباره بنفسه." : "The candidate submitted the test themselves.";
  const lines = [locale === "ar" ? `الاختبار: ${test}` : `Test: ${test}`, locale === "ar" ? `المتقدم: ${candidate}` : `Candidate: ${candidate}`, locale === "ar" ? `المحاولة رقم: ${attemptNo}` : `Attempt no.: ${attemptNo}`, howLine, ...(scoreLine ? [scoreLine] : [])];
  if (locale === "en") {
    return {
      subject: `New submission in ${test} — ${company}`,
      body: `Hello,

A new submission arrived on Qiyas.

${lines.join("\n")}
${link ? `\nOpen the results page:\n${link}\n` : ""}
${company} team`,
    };
  }
  return {
    subject: `تسليم جديد في «${test}» — ${company}`,
    body: `السلام عليك،

وصل تسليم جديد على قياس.

${lines.join("\n")}
${link ? `\nافتح صفحة النتائج:\n${link}\n` : ""}
فريق ${company}`,
  };
}

/** قوالب البريد المعروفة: اسم القالب → دالة تنتج الموضوع والنص من الحمولة (data) المخزنة في الطابور. */
const TEMPLATES: Record<string, (payload: Payload) => RenderedEmail> = {
  "verify-email": (payload) => staffMail(payload, "verify-email"),
  "password-reset": (payload) => staffMail(payload, "password-reset"),
  "staff-invite": (payload) => staffMail(payload, "staff-invite"),
  invitation,
  "attempt-submitted": attemptSubmitted,
  "confirm-code": confirmCodeMail,
};

/** (المرحلة 2) بريد كود تأكيد الرابط العام: الرمز في الحمولة حتى يجده فحص التسليم؛ يُمسح بعد الإرسال (sweepers). */
export function confirmCodeMail(payload: Payload): RenderedEmail {
  const data = payload as { code?: string; company_name?: string };
  const code = String(data.code ?? "……");
  const company = String(data.company_name ?? "قياس");
  return {
    subject: `كود تأكيد بريدك في قياس: ${code}`,
    body: `السلام عليك،

كود تأكيد بريدك لدخول الاختبار على قياس (صالح 10 دقائق):

    ${code}

إن لم تطلب الكود فتجاهل هذه الرسالة.
فريق ${company}`,
  };
}

/** بيانات بريد الدعوة كما تُخزَّن في حمولة الطابور وتُمرَّر للمعاينة. */
export interface InvitationEmailPayload {
  company_name: string;
  job_title: string;
  test_title: string;
  duration_min: number | string;
  question_count: number | string;
  attempts_allowed: number | string;
  link: string;
  expires_at: string;
  locale: Locale;
  candidate_name: string;
  reply_promise_days: number | string;
}

/** بيانات إشعار التسليم كما تُخزَّن في حمولة الطابور (US-C11). */
export interface AttemptSubmittedEmailPayload {
  locale: Locale;
  company_name: string;
  candidate_name: string;
  test_title: string;
  attempt_no: number | string;
  final: boolean;
  score_pct: number | null;
  closed_via: "candidate" | "system";
  link: string;
}

/** ينتج نص الرسالة؛ القالب المجهول يُرسل بياناته كما هي بدل تعليق الطابور على خطأ. */
export function renderEmail(template: string, payload: unknown): RenderedEmail {
  const data = (typeof payload === "object" && payload !== null ? payload : {}) as Payload;
  const render = TEMPLATES[template];
  if (render) return render(data);
  return { subject: template, body: JSON.stringify(data, null, 2) };
}
