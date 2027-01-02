/**
 * دخول المتقدم (US-R1 إلى US-R3 والقواعد 1 و7 و9):
 * - صفحة التعريف بلا تسجيل: الدعوة تُعرّف متقدمها، والرابط العام لا يعرف أحدًا قبل خطوة التعرف (الاسم والبريد).
 * - الباب المغلق أمامه برسالة مهذبة (انتهاء/استنفاد/إيقاف) تحمل اسم الشركة ووظيفتها — بلا أكواد تقنية.
 * - البدء معاملة واحدة: الموافقة الإلزامية، وسقف المحاولات، وزيادة عداد الرابط، والترتيب العشوائي المحفوظ،
 *   والوقت من ساعة الخادم (started_at وexpires_at تُحسبان في القاعدة).
 * - المحاولة الجارة تُستكمل (رمز جديد، لا محاولة جديدة ولا استهلاك للرابط) بلغتها التي بدأت بها؛
 *   ومن بدأ من رابط مغلق (إيقاف أو انتهاء أو استنفاد) يستكمل محاولته الجارية ببريده ولا يبدأ أخرى.
 */

import {
  type ApplyIdentity,
  type ApplyIdentityRequest,
  type ApplyIntro,
  type AttemptEventResponse,
  type AttemptEventTypeName,
  type AttemptQuestion,
  type AttemptState,
  type AttemptStatusName,
  type AttemptTestInfo,
  type EntryClosedDetails,
  type EntryClosedReason,
  ERROR_CODES,
  type SaveAnswerRequest,
  type SaveAnswerResponse,
  type StartAttemptRequest,
  type StartAttemptResponse,
  type SubmitAttemptResponse,
  TRIAL_QUESTION,
} from "@qiyas/contracts";
import { CONSENT_TEXT, ESSAY_MAX_ANSWER_CHARS, generateToken, gradeAttempt, hashToken, shuffled } from "@qiyas/core";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { DomainError } from "../../shared/domain-error.js";
import { fieldError } from "../../shared/field-error.js";
import { enqueueSubmissionEmails } from "../../shared/submission-mail.js";
import { inTransaction } from "../../shared/transaction.js";
import { isEmail, nameFromEmail, normalizeEmail } from "../invitations/invitation-input.js";
import { jobTitleOf } from "../sharing/access.js";
import { consumeTicket } from "./confirm-code.js";

type Db = Pool | PoolClient;
type Locale = "ar" | "en";

/** رمز الدخول كما يُصدر (32 بايت base64url)؛ ما خلافه ليس رمزًا فلا يُبحث عنه. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;

const COMPANY_SELECT = "c.name AS company_name, c.slug, c.default_locale, c.reply_promise_days, c.status AS company_status, (f.id IS NOT NULL) AS has_logo";

interface CompanyContext {
  name: string;
  slug: string;
  defaultLocale: Locale;
  replyPromiseDays: number;
  logoUrl: string | null;
}

interface Entry {
  via: "invitation" | "public_link";
  companyId: string;
  company: CompanyContext;
  test: QueryResultRow;
  invitation: QueryResultRow | null;
  link: QueryResultRow | null;
  /** سبب إغلاق الباب، إن كان مغلقًا ودخل منه صاحب محاولة جارية؛ وإلا null. */
  closed: EntryClosedReason | null;
}

/** نصوص الباب المغلق حين يختلف معنى الكود باختلاف الباب: رابط منتهٍ أو اختبار مُوقف أمام المتقدم. */
const CLOSED_MESSAGES: Partial<Record<EntryClosedReason, { ar: string; en: string }>> = {
  expired: { ar: "انتهت صلاحية هذا الرابط؛ تواصل مع الشركة المرسلة لطلب رابط جديد.", en: "This link has expired; contact the company that sent it to request a new one." },
  test_unavailable: { ar: "هذا الاختبار لم يعد متاحًا؛ تواصل مع الشركة المرسلة.", en: "This assessment is no longer available; contact the company that sent it." },
};

/** الرسالة المهذبة: السبب وما يوجه المتقدم إلى التواصل مع الشركة (اسمها ووظيفتها وشعارها) — بلا أكواد تقنية في النص. */
function closed(reason: EntryClosedReason, company: CompanyContext, test: QueryResultRow, via: Entry["via"]): DomainError {
  const code = reason === "paused" ? ERROR_CODES.LINK_PAUSED : reason === "exhausted" ? ERROR_CODES.LINK_EXHAUSTED : ERROR_CODES.LINK_EXPIRED;
  const details: EntryClosedDetails = { reason, via, company_name: company.name, job_title: jobTitleOf(test).ar, logo_url: company.logoUrl };
  return new DomainError(code, details, CLOSED_MESSAGES[reason]);
}

function companyContext(row: QueryResultRow): CompanyContext {
  return {
    name: row.company_name,
    slug: row.slug,
    defaultLocale: row.default_locale as Locale,
    replyPromiseDays: Number(row.reply_promise_days),
    logoUrl: row.has_logo ? `/api/companies/${row.slug}/logo` : null,
  };
}

async function testOf(db: Db, companyId: string, testId: string): Promise<QueryResultRow> {
  const test = (await db.query("SELECT id, title_ar, title_en, job_role, job_role_en, duration_min, attempts_allowed, shuffle, status FROM tests WHERE company_id = $1 AND id = $2", [
    companyId,
    testId,
  ])).rows[0];
  if (!test) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return test;
}

/** محاولة جارة لم يحن انتهاؤها — ما يمكن استكماله بدل بدء محاولة جديدة. */
async function runningAttempt(db: Db, companyId: string, candidateId: string, testId: string): Promise<QueryResultRow | undefined> {
  return (await db.query(
    `SELECT id, attempt_no, locale, started_at, expires_at
       FROM attempts
      WHERE company_id = $1 AND candidate_id = $2 AND test_id = $3 AND status = 'in_progress' AND expires_at > now()
      ORDER BY attempt_no DESC LIMIT 1`,
    [companyId, candidateId, testId],
  )).rows[0];
}

/**
 * يقرأ سياق الدخول من الرمز (دعوة أو رابط عام) ويطبق قواعد الباب المفتوح؛ الرمز المجهول = 404.
 * مع القفل يبقى صف الدعوة/الرابط مقفولًا حتى نهاية المعاملة فيتسلسل الدخول من الباب نفسه.
 * `resumer`: بريد من يدخل من رابط مغلق — فالإغلاق يمنع المحاولات الجديدة لا استكمال جارية بدأها من الرابط نفسه.
 */
async function loadEntry(db: Db, token: string, lock: boolean, resumer: string | null = null): Promise<Entry> {
  if (!TOKEN_PATTERN.test(token)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const hash = hashToken(token);
  const invitation = (
    await db.query(
      `SELECT i.id, i.company_id, i.test_id, i.candidate_id, i.candidate_email, i.locale, i.status, (i.expires_at <= now()) AS time_over, c.public_links_disabled, ${COMPANY_SELECT}
         FROM invitations i JOIN companies c ON c.id = i.company_id
         LEFT JOIN files f ON f.id = c.logo_file_id AND f.deleted_at IS NULL
        WHERE i.token_hash = $1${lock ? " FOR UPDATE OF i" : ""}`,
      [hash],
    )
  ).rows[0];
  if (invitation) {
    const test = await testOf(db, invitation.company_id, invitation.test_id);
    const company = companyContext(invitation);
    // الأرشفة توقف الدعوات (البند 14)
    if (test.status !== "published") throw closed("test_unavailable", company, test, "invitation");
    // (المرحلة 4-ب) شركة موقوفة: دعواتها وأبوابها تُغلق (الموظفون مرفوضون أصلًا بالمصادقة)
    if (invitation.company_status === "suspended") throw closed("test_unavailable", company, test, "invitation");
    // الدعوة المنتهية مغلقة؛ ومحاولة جارية لم يحن انتهاؤها تبقى قابلة للاستكمال من الرابط نفسه
    // سواء مرّ العامل الخلفي فأغلقها أم لم يمرّ (فلا يتغير الباب بتوقيت مهمة خلفية)
    const expired = invitation.status === "expired" || Boolean(invitation.time_over);
    if (expired && !(await runningAttempt(db, invitation.company_id, invitation.candidate_id, invitation.test_id))) {
      throw closed("expired", company, test, "invitation");
    }
    return { via: "invitation", companyId: invitation.company_id, company, test, invitation, link: null, closed: expired ? "expired" : null };
  }
  const link = (
    await db.query(
      `SELECT l.id, l.company_id, l.test_id, l.max_uses, l.uses_count, l.is_paused, l.expires_at, (l.expires_at <= now()) AS time_over, c.public_links_disabled, ${COMPANY_SELECT}
         FROM test_links l JOIN companies c ON c.id = l.company_id
         LEFT JOIN files f ON f.id = c.logo_file_id AND f.deleted_at IS NULL
        WHERE l.token_hash = $1${lock ? " FOR UPDATE OF l" : ""}`,
      [hash],
    )
  ).rows[0];
  if (!link) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const test = await testOf(db, link.company_id, link.test_id);
  const company = companyContext(link);
  // (المرحلة 2e) الشركة عطّلت الروابط العامة: الباب كله مغلق (الدعوات الشخصية تعمل)؛
  // ومن له محاولة جارية يستكملها كالمعتاد.
  if (link.public_links_disabled && !(await resumableFromLink(db, link, resumer))) throw closed("paused", company, test, "public_link");
  if (test.status !== "published") throw closed("test_unavailable", company, test, "public_link");
  // (المرحلة 4-ب) شركة موقوفة: الدخول الجديد يُغلق، ومن له محاولة جارية يستكملها (بياناته لا تضيع)
  if (link.company_status === "suspended" && !(await resumableFromLink(db, link, resumer))) throw closed("test_unavailable", company, test, "public_link");
  // القاعدة 8: إيقاف، أو انتهاء تاريخ، أو استنفاد سقف — يمنع الدخول الجديد، ويبقى استكمال محاولة جارية بدأت من هذا الرابط
  const reason: EntryClosedReason | null = link.is_paused ? "paused" : link.time_over ? "expired" : Number(link.uses_count) >= Number(link.max_uses) ? "exhausted" : null;
  if (reason && !(await resumableFromLink(db, link, resumer))) throw closed(reason, company, test, "public_link");
  return { via: "public_link", companyId: link.company_id, company, test, invitation: null, link, closed: reason };
}

/** (المرحلة 2) مدخل عام لمسارات كود التأكيد: يقرأ سياق الرابط (شركة واسمها) بلا قفل ولا كشف متقدم —
 * الرمز غير الصحيح أو الموقوف يرمي رد الباب المغلق نفسه لذاك المسار. */
export async function loadEntryPublic(pool: Pool, tokenValue: string, email?: string): Promise<{ companyId: string; company: { name: string } }> {
  // (المرحلة 2) باب مغلق (إيقاف/انتهاء/استنفاد) وبريد له محاولة جارية من الرابط نفسه:
  // يسمح طلبُ الكود — الاستئناف يمر من التأكيد كالبداية الجديدة تمامًا.
  if (email) {
    const hash = hashToken(tokenValue);
    const link = (await pool.query(
      "SELECT tl.company_id, tl.test_id, tl.id, tl.is_paused, (tl.expires_at <= now()) AS time_over, c.public_links_disabled FROM test_links tl JOIN companies c ON c.id = tl.company_id WHERE tl.token_hash = $1",
      [hash],
    )).rows[0];
    if (link) {
      const resumable = await resumableFromLink(pool, link, email);
      if (resumable) {
        return { companyId: link.company_id, company: { name: (await pool.query("SELECT name FROM companies WHERE id = $1", [link.company_id])).rows[0].name } };
      }
    }
  }
  const entry = await loadEntry(pool, tokenValue, false);
  return { companyId: entry.companyId, company: { name: entry.company.name } };
}

/** هل لبريدٍ محاولة جارية لم يحن انتهاؤها بدأها من هذا الرابط نفسه؟ (جائز استكمالها والرابط مغلق). */
async function resumableFromLink(db: Db, link: QueryResultRow, email: string | null): Promise<boolean> {
  if (!email || !isEmail(email)) return false;
  const found = (
    await db.query(
      `SELECT 1 FROM attempts a JOIN candidates c ON c.company_id = a.company_id AND c.id = a.candidate_id
        WHERE a.company_id = $1 AND a.test_id = $2 AND a.test_link_id = $3 AND lower(c.email) = $4
          AND a.status = 'in_progress' AND a.expires_at > now()`,
      [link.company_id, link.test_id, link.id, email],
    )
  ).rowCount;
  return Number(found) > 0;
}

const trialQuestion = (): ApplyIntro["trial_question"] => ({ ...TRIAL_QUESTION, options: TRIAL_QUESTION.options.map((option) => ({ ...option })) });

const allowedOf = (test: QueryResultRow): number => Number(test.attempts_allowed);

function introOf(entry: Entry, questionCount: number): ApplyIntro {
  const { test } = entry;
  const allowed = allowedOf(test);
  return {
    via: entry.via,
    company: { name: entry.company.name, logo_url: entry.company.logoUrl },
    job_title: jobTitleOf(test).ar,
    job_title_en: jobTitleOf(test).en,
    test: {
      title_ar: test.title_ar ?? null,
      title_en: test.title_en ?? null,
      duration_min: Number(test.duration_min),
      questions_count: questionCount,
      attempts_allowed: allowed,
      shuffle: Boolean(test.shuffle),
    },
    // لغة الدعوة، أو الافتراضية للشركة مع الرابط العام
    locale: entry.via === "invitation" ? (entry.invitation!.locale as Locale) : entry.company.defaultLocale,
    // مع الرابط العام لا تُعرف هوية أحد قبل خطوة التعرف: عداداته تأتي منها
    candidate: null,
    attempts: { used: 0, allowed, remaining: allowed },
    in_progress: false,
    trial_needed: true,
    reply_promise_days: entry.company.replyPromiseDays,
    consent: CONSENT_TEXT,
    trial_question: trialQuestion(),
  };
}

interface Counters {
  attempts: ApplyIdentity["attempts"];
  running: boolean;
  everTried: boolean;
}

/** عدادات محاولات المتقدم على الاختبار، وهل له أي محاولة في الشركة (السؤال التجريبي لأول مرة). */
async function countersFor(db: Db, companyId: string, candidateId: string | null, test: QueryResultRow): Promise<Counters> {
  const allowed = allowedOf(test);
  if (!candidateId) return { attempts: { used: 0, allowed, remaining: allowed }, running: false, everTried: false };
  const row = (
    await db.query(
      `SELECT count(*)::int AS used, bool_or(status = 'in_progress' AND expires_at > now()) AS running
         FROM attempts WHERE company_id = $1 AND candidate_id = $2 AND test_id = $3`,
      [companyId, candidateId, test.id],
    )
  ).rows[0];
  const ever = (await db.query("SELECT EXISTS(SELECT 1 FROM attempts WHERE company_id = $1 AND candidate_id = $2) AS tried", [companyId, candidateId])).rows[0];
  const used = Number(row.used);
  return { attempts: { used, allowed, remaining: Math.max(allowed - used, 0) }, running: Boolean(row.running), everTried: Boolean(ever.tried) };
}

/** صفحة التعريف (US-R1): بلا تسجيل ولا كلمة مرور؛ فتح رابط الدعوة يحول حالته إلى «فُتحت». */
export async function applyIntro(pool: Pool, token: string): Promise<ApplyIntro> {
  const entry = await loadEntry(pool, token, false);
  const questionCount = Number((await pool.query("SELECT count(*)::int AS n FROM test_questions WHERE test_id = $1", [entry.test.id])).rows[0].n);
  const intro = introOf(entry, questionCount);
  if (entry.via === "public_link") return intro;
  const invitation = entry.invitation!;
  // «فُتحت» من «مرسلة» فقط: ما بعدها (بدأ/أنهى/انتهت) لا يُدخل إليه مسار الفتح
  await pool.query("UPDATE invitations SET status = 'opened' WHERE id = $1 AND status = 'sent'", [invitation.id]);
  const candidate = (await pool.query("SELECT name FROM candidates WHERE company_id = $1 AND id = $2", [entry.companyId, invitation.candidate_id])).rows[0];
  const counters = await countersFor(pool, entry.companyId, invitation.candidate_id, entry.test);
  return {
    ...intro,
    candidate: { name: candidate.name, email: invitation.candidate_email },
    attempts: counters?.attempts ?? { used: 0, allowed: 0, remaining: 0 },
    in_progress: Boolean(counters?.running),
    trial_needed: !counters?.everTried,
  };
}

/** خطوة التعرف (US-R1: لا تسجيل): الاسم والبريد؛ ولا يُحفظ شيء قبل الموافقة والبدء. */
export async function applyIdentity(pool: Pool, token: string, body: ApplyIdentityRequest): Promise<ApplyIdentity> {
  // بريد الداخل يُمرَّر مسبقًا: صاحب محاولة جارة من رابط مغلق يستكملها من خطوة التعرف نفسها
  const entry = await loadEntry(pool, token, false, normalizeEmail(body.candidate_email ?? ""));
  const email = normalizeEmail(body.candidate_email ?? "");
  const typedName = (body.candidate_name ?? "").trim();
  if (typedName.length > 120) {
    throw fieldError([{ field: "candidate_name", message_ar: "الاسم حتى 120 حرفًا.", message_en: "The name is limited to 120 characters." }]);
  }
  if (entry.via === "invitation") {
    const invitation = entry.invitation!;
    if (email !== normalizeEmail(invitation.candidate_email)) {
      throw fieldError([{ field: "candidate_email", message_ar: "هذا ليس بريد المتقدم في هذه الدعوة.", message_en: "This is not the invited candidate's email." }]);
    }
    const candidate = (await pool.query("SELECT name FROM candidates WHERE company_id = $1 AND id = $2", [entry.companyId, invitation.candidate_id])).rows[0];
    const counters = await countersFor(pool, entry.companyId, invitation.candidate_id, entry.test);
    // (المرحلة 2) المدعو يكتب اسمه الصحيح قبل أول محاولة: كان اسمه من البريد ولا يقبل تعديلًا — قبل أول محاولة يقبل التعديل وبعدها يُقفل.
    if (typedName && typedName.length <= 120 && !counters.everTried && typedName !== candidate.name) {
      await pool.query("UPDATE candidates SET name = $3, updated_at = now() WHERE company_id = $1 AND id = $2", [entry.companyId, invitation.candidate_id, typedName]);
      candidate.name = typedName;
    }
    return { candidate: { name: candidate.name, email: invitation.candidate_email }, attempts: counters.attempts, in_progress: counters.running, trial_needed: !counters.everTried };
  }
  if (!isEmail(email)) {
    throw fieldError([{ field: "candidate_email", message_ar: "أدخل بريدًا صالحًا بالصيغة name@example.com.", message_en: "Enter a valid email in the form name@example.com." }]);
  }
  // (المرحلة 2) قبل تأكيد بريد الرابط العام: لا كشف — لا اسم ولا عدادات ولا وجود محاولة.
  // بعد تأكيد سليم (تذكرة قائمة لم تنته) تُعاد العدادات كالمعتاد.
  const known = (
    await pool.query(
      `SELECT id, name, confirm_ticket, confirm_ticket_expires_at FROM candidates
        WHERE company_id = $1 AND lower(email) = $2`,
      [entry.companyId, email],
    )
  ).rows[0];
  if (known) {
    // تذكرة قائمة، أو محاولة (جارية أو سابقة) لهذا البريد على هذا الاختبار — بدأها مثبت البريد:
    // كلها دلائل هوية كافٍ للعدادات؛ وبدونها الكشف صفري (قبل التأكيد).
    const ticketAlive = Boolean(known.confirm_ticket) && new Date(known.confirm_ticket_expires_at).getTime() > Date.now();
    const running = await runningAttempt(pool, entry.companyId, known.id, entry.test.id);
    const everTried = await pool.query("SELECT 1 FROM attempts WHERE company_id = $1 AND candidate_id = $2 AND test_id = $3 LIMIT 1", [entry.companyId, known.id, entry.test.id]);
    if (ticketAlive || running || everTried.rowCount) {
      const counters = await countersFor(pool, entry.companyId, known.id, entry.test);
      return {
        candidate: { name: known.name, email },
        attempts: counters?.attempts ?? { used: 0, allowed: 0, remaining: 0 },
        in_progress: Boolean(counters?.running),
        trial_needed: !counters?.everTried,
      };
    }
    return { confirmation_required: true };
  }
  // بريد جديد كليًا: يُنشأ صف متقدم (الاسم من البريد) ليسلم الكود أولًا — لا كشف قبل التأكيد.
  // (P1-06) الصف مؤقت بطبيعته: البريد وحده لتسليم الكود ومنع الإساءة، ويُمحى بعد ٢٤ ساعة
  // إن لم تكتمل محاولة (مهمة العامل الخلفي) — لا بيانات دائمة قبل الموافقة والبدء.
  await pool.query(
    `INSERT INTO candidates (company_id, email, name) VALUES ($1, $2, $3)
     ON CONFLICT (company_id, lower(email)) DO NOTHING`,
    [entry.companyId, email, nameFromEmail(email)],
  );
  return { confirmation_required: true };
}

const pickToken = (value: string | null | undefined): string | null => (typeof value === "string" && value.length > 0 ? value : null);

/** يبدأ المحاولة (US-R1 إلى US-R3 والقواعد 1 و9): 201 لمحاولة جديدة، و200 لاستكمال جارية بنفس وقتها وترتيبها. */
export async function startAttempt(pool: Pool, body: StartAttemptRequest): Promise<{ statusCode: 201 | 200; body: StartAttemptResponse }> {
  // «بدون موافقة لا تبدأ المحاولة» (US-R2)
  if (body.consent !== true) throw new DomainError(ERROR_CODES.CONSENT_REQUIRED);
  const invitationToken = pickToken(body.invitation_token);
  const linkToken = pickToken(body.public_link_token);
  if (Number(invitationToken !== null) + Number(linkToken !== null) !== 1) {
    throw fieldError([
      { field: "invitation_token", message_ar: "أدخل رمز الدعوة أو رمز الرابط العام — أحدهما فقط.", message_en: "Give the invitation token or the public link token — exactly one." },
      { field: "public_link_token", message_ar: "أدخل رمز الدعوة أو رمز الرابط العام — أحدهما فقط.", message_en: "Give the invitation token or the public link token — exactly one." },
    ]);
  }
  const viaInvitation = invitationToken !== null;
  return inTransaction(pool, async (client) => {
    // قفل صف الدعوة/الرابط يسلسل الدخول من الباب نفسه حتى نهاية المعاملة
    const entry = await loadEntry(client, (viaInvitation ? invitationToken : linkToken)!, true, viaInvitation ? null : normalizeEmail(String(body.candidate_email ?? "")));
    const { test } = entry;
    const locale = body.locale;
    const questionCount = Number((await client.query("SELECT count(*)::int AS n FROM test_questions WHERE test_id = $1", [test.id])).rows[0].n);
    const testInfo: AttemptTestInfo = {
      title_ar: test.title_ar ?? null,
      title_en: test.title_en ?? null,
      duration_sec: Number(test.duration_min) * 60,
      questions_count: questionCount,
    };

    let candidateId: string;
    if (entry.via === "invitation") {
      const invitation = entry.invitation!;
      const invitedEmail = normalizeEmail(invitation.candidate_email);
      const candidate = (await client.query("SELECT id, name FROM candidates WHERE company_id = $1 AND id = $2", [entry.companyId, invitation.candidate_id])).rows[0];
      // هوية المتقدم تُقرأ من الدعوة نفسها: ما أُرسل من بيانات يجب أن يطابقها (حماية من إسناد محاولة لشخص آخر)
      if (pickToken(body.candidate_email) !== null && normalizeEmail(String(body.candidate_email)) !== invitedEmail) {
        throw fieldError([{ field: "candidate_email", message_ar: "هذا ليس بريد المتقدم في هذه الدعوة.", message_en: "This is not the invited candidate's email." }]);
      }
      const sentName = (body.candidate_name ?? "").trim();
      if (sentName && sentName !== candidate.name) {
        throw fieldError([{ field: "candidate_name", message_ar: "هذا ليس اسم المتقدم في هذه الدعوة.", message_en: "This is not the invited candidate's name." }]);
      }
      candidateId = candidate.id;
      // القفل الحبيب نفسه الذي يأخذه باب الرابط العام (شركة، بريد):
      // بدآن متزامنان لمتقدم واحد من بابين مختلفين لا ينشئان محاولتين برقم واحد
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2))", [entry.companyId, invitedEmail]);
    } else {
      const email = normalizeEmail(String(body.candidate_email ?? ""));
      const typedName = (body.candidate_name ?? "").trim();
      if (!isEmail(email)) {
        throw fieldError([{ field: "candidate_email", message_ar: "أدخل بريدًا صالحًا بالصيغة name@example.com.", message_en: "Enter a valid email in the form name@example.com." }]);
      }
      if (typedName.length > 120) {
        throw fieldError([{ field: "candidate_name", message_ar: "الاسم حتى 120 حرفًا.", message_en: "The name is limited to 120 characters." }]);
      }
      // قفل حبيب على (شركة، بريد) قبل حفظ المتقدم: يُحفظ مرة واحدة مهما تعددت الأبواب أو تزامنت الطلبات
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2))", [entry.companyId, email]);
      const upsert = (
        await client.query(
          `INSERT INTO candidates (company_id, email, name)
           SELECT $1, $2, COALESCE(NULLIF($3, ''), split_part($2, '@', 1))
           ON CONFLICT (company_id, lower(email)) DO UPDATE SET name = CASE WHEN $3 = '' THEN candidates.name ELSE EXCLUDED.name END, updated_at = now()
           RETURNING id, name`,
          [entry.companyId, email, typedName],
        )
      ).rows[0];
      candidateId = upsert.id;
    }
    const resumable = await runningAttempt(client, entry.companyId, candidateId, test.id);
    // من دخل من رابط مغلق فلا طريق له إلا استكمال جاريه؛ وما عداه يعود إلى الرسالة المهذبة
    if (!resumable && entry.closed) throw closed(entry.closed, entry.company, test, entry.via);
    if (resumable) {
      // استكمال بمتقدّم جارٍ: لا محاولة جديدة ولا استهلاك للاستخدام؛ الرمز القديم يبطل
      const attemptToken = generateToken();
      const resumed = (
        await client.query("UPDATE attempts SET token_hash = $2, updated_at = now() WHERE id = $1 RETURNING expires_at, now() AS server_time", [resumable.id, hashToken(attemptToken)])
      ).rows[0];
      // لغة المحاولة كما بدأت لا تتغير بالاستكمال (القاعدة 9)
      return {
        statusCode: 200,
        body: {
          attempt_token: attemptToken,
          test: testInfo,
          server_time: new Date(resumed.server_time).toISOString(),
          expires_at: new Date(resumed.expires_at).toISOString(),
          attempt_no: Number(resumable.attempt_no),
          locale: resumable.locale as Locale,
          resumed: true,
        },
      };
    }


    // (المرحلة 2) الرابط العام: تذكرة تأكيد البريد إلزامية للبدء الجديد فقط —
    // الاستئناف معفى (بدّ محاولته الجارية أثبت بريده بتذكرة استُهلكت يومها)،
    // والدعوة الشخصية سرها رمزها فلا تحتاج تذكرة.
    if (entry.via === "public_link") {
      const email = normalizeEmail(String(body.candidate_email ?? ""));
      const okTicket = await consumeTicket(client, entry.companyId, email, body.confirm_ticket ?? null);
      if (!okTicket) {
        throw fieldError([
          { field: "confirm_ticket", message_ar: "أكّد بريدك بالكود المرسل إليك قبل بدء الاختبار.", message_en: "Confirm your email with the code sent to you before starting." },
          { field: "code", message_ar: "أكّد بريدك بالكود المرسل إليك قبل بدء الاختبار.", message_en: "Confirm your email with the code sent to you before starting." },
        ]);
      }
    }

    const used = Number((await client.query("SELECT count(*)::int AS n FROM attempts WHERE company_id = $1 AND candidate_id = $2 AND test_id = $3", [entry.companyId, candidateId, test.id])).rows[0].n);
    const allowed = allowedOf(test);
    // سقف المحاولات: كل محاولة بدأت تُحسب ولو انتهى وقتها
    if (used >= allowed) throw new DomainError(ERROR_CODES.ATTEMPTS_EXCEEDED, { attempts_allowed: allowed, attempts_used: used });

    if (entry.via === "public_link") {
      // استخدام جديد للرابط تحت قفله؛ الرفض بتراجع المعاملة لا يستهلك شيئًا
      const consumed = await client.query("UPDATE test_links SET uses_count = uses_count + 1 WHERE id = $1 AND uses_count < max_uses RETURNING uses_count", [entry.link!.id]);
      if (!consumed.rowCount) throw closed("exhausted", entry.company, test, "public_link");
    }

    // الترتيب يُحفظ في المحاولة فيبقى نفسه عند الاستكمال
    const questionIds = (await client.query("SELECT id FROM test_questions WHERE company_id = $1 AND test_id = $2 ORDER BY position", [entry.companyId, test.id])).rows.map((row) => row.id as string);
    const order = test.shuffle ? shuffled(questionIds) : questionIds;
    // (المرحلة 2d) خلط الاختيارات لكل محاولة: أسئلة الاختيار المتعدد يخلط ترتيب خياراتها
    // لكل محاولة (لا يكشف أطول خيار = الصحيح)، ويُخزّن بخريطة {questionId: [optionIndex…]}
    // في المحاولة فيثبت عبر الطلبات والاستكمال والتصحيح (التصحيح بالمعرف لا بالترتيب).
    const optionOrders: Record<string, number[]> = {};
    for (const qid of order) {
      const snapshot = (await client.query("SELECT snapshot FROM test_questions WHERE company_id = $1 AND id = $2", [entry.companyId, qid])).rows[0]?.snapshot as { options?: unknown[] } | undefined;
      if (snapshot?.options && Array.isArray(snapshot.options) && snapshot.options.length > 1) {
        optionOrders[qid] = shuffled([...snapshot.options.keys()]);
      }
    }
    const attemptToken = generateToken();
    const attempt = (
      await client.query(
        `INSERT INTO attempts (company_id, test_id, candidate_id, invitation_id, test_link_id, token_hash, attempt_no, locale, question_order, option_orders,
                               started_at, expires_at, consent_text, consent_accepted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::uuid[], $12::jsonb, now(), now() + make_interval(mins => $10::int), $11, now())
         RETURNING id, started_at, expires_at`,
        [
          entry.companyId,
          test.id,
          candidateId,
          entry.invitation?.id ?? null,
          entry.link?.id ?? null,
          hashToken(attemptToken),
          used + 1,
          locale,
          order,
          Number(test.duration_min),
          CONSENT_TEXT[locale],
          JSON.stringify(optionOrders),
        ],
      )
    ).rows[0];
    if (entry.invitation) await client.query("UPDATE invitations SET status = 'started' WHERE id = $1", [entry.invitation.id]);
    return {
      statusCode: 201,
      body: {
        attempt_token: attemptToken,
        test: testInfo,
        // ساعة الخادم: بدء المحاولة وانتهاؤها يحسبان في القاعدة (القاعدة 1)
        server_time: new Date(attempt.started_at).toISOString(),
        expires_at: new Date(attempt.expires_at).toISOString(),
        attempt_no: used + 1,
        locale,
        resumed: false,
      },
    };
  });
}

/** بيانات المحاولة التي يحتاجها الإغلاق والتصحيح — كما تُقرأ من رمزها. */
interface AttemptRow extends QueryResultRow {
  id: string;
  company_id: string;
  test_id: string;
  invitation_id: string | null;
  question_order: string[];
  status: AttemptStatusName;
  time_over: boolean;
}

/** بيانات المحاولة التي يحتاجها الإغلاق والتصحيح — كما تُقرأ من رمزها. */
interface AttemptRow extends QueryResultRow {
  id: string;
  company_id: string;
  test_id: string;
  invitation_id: string | null;
  question_order: string[];
  status: AttemptStatusName;
  time_over: boolean;
}

/** يقرأ المحاولة من رمزها — رمز مجهول = 404. */
async function loadAttempt(db: Db, token: string, lock = false): Promise<AttemptRow> {
  if (!TOKEN_PATTERN.test(token)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const attempt = (
    await db.query(
      `SELECT id, company_id, test_id, invitation_id, question_order, status, (expires_at <= now()) AS time_over
         FROM attempts WHERE token_hash = $1${lock ? " FOR UPDATE" : ""}`,
      [hashToken(token)],
    )
  ).rows[0];
  if (!attempt) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return attempt as AttemptRow;
}

/** ما نتج عن إغلاق المحاولة: وقت الإغلاق، ونتيجة التصحيح الموضوعي. */
interface ClosedAttempt {
  submitted_at: string;
  /** نهائية بلا مقالي ينتظر مراجعة؛ وإلا مبدئية (القاعدة 6). */
  outcome: "graded" | "pending_review";
  score_pct: number | null;
  passed: boolean | null;
  auto_score_pct: number;
}

/** شكل اللقطة المجمدة كما يحتاجه التصحيح: زائدًا الإجابة الصحيحة (لا تخرج هذه إلى المتقدم — القاعدة 9). */
type GradeSnapshot = AttemptQuestion & { correct_answer: string | boolean | null };

/** أسئلة المحاولة بترتيبها المحفوظ: نقاطها ولقطاتها المجمدة (القاعدة 5) — لا شيء من خارج المحاولة. */
async function orderedQuestions(db: Db, companyId: string, questionOrder: string[]) {
  const rows = (await db.query("SELECT id, points, snapshot FROM test_questions WHERE company_id = $1 AND id = ANY($2::uuid[])", [companyId, questionOrder])).rows;
  const byId = new Map(rows.map((row) => [row.id as string, row]));
  return questionOrder.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

/**
 * يغلق محاولة قُفل صفها (FOR UPDATE) ويصحح ما أُجيب — بالتسليم أو بانتهاء الوقت (القاعدة 1 والقاعدة 6):
 * الموضوعي يُصحح فورًا، والمقال ينتظر مراجعة بشرية. بلا مقالي منتظر تصبح الحالة graded بدرجتها النهائية
 * وقرار النجاح عند عتبة الاختبار؛ وإلا تبقى submitted/expired على من أغلقها إلى أن تكتمل المراجعة.
 */
async function closeLocked(client: PoolClient, attempt: AttemptRow, via: "candidate" | "system", webBaseUrl = ""): Promise<ClosedAttempt> {
  const questions = await orderedQuestions(client, attempt.company_id, attempt.question_order);
  const saved = new Map(
    (await client.query("SELECT test_question_id, answer FROM attempt_answers WHERE company_id = $1 AND attempt_id = $2", [attempt.company_id, attempt.id])).rows.map(
      (row) => [row.test_question_id as string, row.answer as unknown],
    ),
  );
  const grade = gradeAttempt(
    questions.map((row) => {
      const snapshot = row.snapshot as GradeSnapshot;
      return { id: row.id as string, type: snapshot.type, options: snapshot.options, correct_answer: snapshot.correct_answer, points: Number(row.points) };
    }),
    saved,
  );
  // نتيجة كل إجابة محفوظة تُثبَّت بجانبها: يستقر عليها تقرير المعلم الخامس
  for (const [questionId, result] of Object.entries(grade.answers)) {
    await client.query(
      `UPDATE attempt_answers SET is_correct = $3, points_earned = $4, needs_manual_review = $5, updated_at = now()
        WHERE company_id = $1 AND attempt_id = $2 AND test_question_id = $6`,
      [attempt.company_id, attempt.id, result.is_correct, result.points_earned, result.needs_manual_review, questionId],
    );
  }
  const finalScore = grade.score_pct;
  let passed: boolean | null = null;
  if (finalScore !== null) {
    const threshold = Number((await client.query("SELECT pass_threshold_pct FROM tests WHERE company_id = $1 AND id = $2", [attempt.company_id, attempt.test_id])).rows[0].pass_threshold_pct);
    passed = finalScore >= threshold;
  }
  const closed = await client.query(
    `UPDATE attempts SET status = $2, closed_via = $3, submitted_at = now(), updated_at = now()${finalScore !== null ? ", final_score_pct = $4, is_passed = $5" : ""}
      WHERE id = $1 AND status = 'in_progress' RETURNING submitted_at`,
    finalScore !== null ? [attempt.id, "graded", via, finalScore, passed] : [attempt.id, via === "candidate" ? "submitted" : "expired", via],
  );
  if (!closed.rows[0]) throw new Error("The attempt is no longer in progress");
  // الدعوة «أنهى»: متقدمها سلّم أو انتهى وقته — ولو فات صلاحية رابطها بعد بدء محاولته
  if (attempt.invitation_id) {
    await client.query("UPDATE invitations SET status = 'completed' WHERE company_id = $1 AND id = $2 AND status <> 'completed'", [attempt.company_id, attempt.invitation_id]);
  }
  // إشعار التسليم (US-C11): بريد في الطابور لكل عضو نشط غير مكتوم — داخل معاملة الإغلاق نفسها
  await enqueueSubmissionEmails(client, { companyId: attempt.company_id, attemptId: attempt.id, webBaseUrl });
  return {
    submitted_at: new Date(closed.rows[0].submitted_at).toISOString(),
    outcome: finalScore !== null ? "graded" : "pending_review",
    score_pct: finalScore,
    passed,
    auto_score_pct: grade.auto_score_pct,
  };
}

/** محاولة جارة فات وقتها: يغلقها العامل الخلفي أو أي طلب يقرأها، بسبب النظام، بما أُجيب — إن لم تُغلق قبلًا. */
export async function closeExpiredAttempt(pool: Pool, attemptId: string, webBaseUrl = ""): Promise<ClosedAttempt | null> {
  return inTransaction(pool, async (client) => {
    const row = (
      await client.query(
        `SELECT id, company_id, test_id, invitation_id, question_order, status, (expires_at <= now()) AS time_over
           FROM attempts WHERE id = $1 AND status = 'in_progress' AND expires_at <= now() FOR UPDATE`,
        [attemptId],
      )
    ).rows[0];
    if (!row) return null;
    return closeLocked(client, row as AttemptRow, "system", webBaseUrl);
  });
}

/** داخل معاملة مقفولة: المحاولة فات وقتها — أُغلق إغلاقًا يجب أن يثبت مع رفض الطلب بـ410 (القاعدة 1). */
class TimedOut extends Error {
  constructor(readonly closed: ClosedAttempt) {
    super("attempt timed out");
  }
}

/**
 * يفتح معاملة ويقفل صف المحاولة حتى تنتهي: الحفظ والتسليم والإشارة تتسلسل على المحاولة الواحدة
 * ومع العامل الخلفي. وما أغلق بسبب الوقت يُثبَّت قبل رمي 410 — فلا يمحوه تراجع المعاملة.
 */
async function withAttemptLock<T>(pool: Pool, token: string, fn: (client: PoolClient, attempt: AttemptRow) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query("BEGIN");
    const attempt = await loadAttempt(client, token, true);
    let result: T;
    try {
      result = await fn(client, attempt);
    } catch (error) {
      if (!(error instanceof TimedOut)) throw error;
      await client.query("COMMIT");
      committed = true;
      throw new DomainError(ERROR_CODES.ATTEMPT_EXPIRED);
    }
    await client.query("COMMIT");
    committed = true;
    return result;
  } catch (error) {
    if (!committed) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * حالة المحاولة كما يراها المتقدم: الأسئلة بترتيب المحاولة بلا الإجابة الصحيحة ولا وسم الناقص (القاعدة 9)،
 * وإجاباته المحفوظة لاستكمالها (US-R6)؛ والوقت من ساعة الخادم، وما فات وقته يُغلق هنا بما أُجيب ثم 410.
 */
export async function attemptState(pool: Pool, token: string, webBaseUrl = ""): Promise<AttemptState> {
  const attempt = await loadAttempt(pool, token);
  if (attempt.status === "in_progress" && attempt.time_over) {
    await closeExpiredAttempt(pool, attempt.id, webBaseUrl);
    throw new DomainError(ERROR_CODES.ATTEMPT_EXPIRED);
  }
  const row = (
    await pool.query(
      `SELECT a.company_id, a.status, a.closed_via, a.attempt_no, a.locale, a.question_order, a.started_at, a.expires_at, a.submitted_at, a.consent_text, a.option_orders,
              t.title_ar, t.title_en, t.duration_min, c.reply_promise_days, now() AS server_time,
              EXISTS (SELECT 1 FROM attempt_answers aa
                       WHERE aa.company_id = a.company_id AND aa.attempt_id = a.id AND aa.needs_manual_review AND aa.reviewed_at IS NULL) AS pending_review
         FROM attempts a
         JOIN tests t ON t.company_id = a.company_id AND t.id = a.test_id
         JOIN companies c ON c.id = a.company_id
        WHERE a.id = $1`,
      [attempt.id],
    )
  ).rows[0];
  // (المرحلة 2d) خريطة ترتيب الخيارات المخلوطة لهذه المحاولة (questionId → [optionIndex…])
  const optionOrders = (row.option_orders ?? {}) as Record<string, number[]>;
  const questions = await orderedQuestions(pool, row.company_id, row.question_order as string[]);
  const saved = (await pool.query("SELECT test_question_id, answer, updated_at FROM attempt_answers WHERE company_id = $1 AND attempt_id = $2", [row.company_id, attempt.id])).rows;
  const list: AttemptQuestion[] = questions.map((question, index) => {
    const snapshot = question.snapshot as AttemptQuestion;
    // (المرحلة 2d) الخيارات بترتيب هذه المحاولة المخزّن؛ بلا خريطة فبترتيب اللقطة الأصلي
    const orderMap = optionOrders[question.id as string];
    const options = Array.isArray(snapshot.options) && orderMap
      ? orderMap.flatMap((i) => (snapshot.options![i] != null ? [snapshot.options![i]] : []))
      : snapshot.options;
    return {
      id: question.id as string,
      position: index + 1,
      type: snapshot.type,
      title_ar: snapshot.title_ar,
      title_en: snapshot.title_en,
      options: options as AttemptQuestion["options"],
      max_answer_chars: snapshot.max_answer_chars,
      points: Number(question.points),
      // لغة سؤال الكود (خطة التنفيذ 3.7): الواجهة تعرض المحرر بخط ثابت ووسم اللغة؛ لا شيء من الإجابة النموذجية
      language: snapshot.language ?? null,
    };
  });
  return {
    status: row.status as AttemptStatusName,
    test: { title_ar: row.title_ar ?? null, title_en: row.title_en ?? null, duration_sec: Number(row.duration_min) * 60, questions_count: list.length },
    attempt_no: Number(row.attempt_no),
    locale: row.locale as Locale,
    consent_text: row.consent_text,
    started_at: new Date(row.started_at).toISOString(),
    server_time: new Date(row.server_time).toISOString(),
    expires_at: new Date(row.expires_at).toISOString(),
    submitted_at: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
    reply_promise_days: Number(row.reply_promise_days),
    answers: saved.map((answer) => ({
      question_id: answer.test_question_id as string,
      answer: typeof answer.answer === "string" || typeof answer.answer === "boolean" ? answer.answer : null,
      saved_at: new Date(answer.updated_at).toISOString(),
    })),
    // المحاولة المفتوحة لا نتيجة لها؛ والمغلقة: من أغلقها ونتيجة تصحيحها الموضوعي — بلا درجة تُعرض على المتقدم
    closure:
      attempt.status === "in_progress"
        ? null
        : { via: row.closed_via as "candidate" | "system", outcome: row.pending_review ? "pending_review" : "graded", submitted_at: new Date(row.submitted_at).toISOString() },
    questions: list,
  };
}
/** تسجيل إشارة جلسة (US-R7): بتوقيت الخادم؛ مغادرة التبويب تُعدّ وتُخزن أوقاتها، وخروج ملء الشاشة في الإشارات الأخرى. */
export async function recordEvent(pool: Pool, token: string, type: AttemptEventTypeName, webBaseUrl = ""): Promise<AttemptEventResponse> {
  return withAttemptLock(pool, token, async (client, attempt) => {
    if (attempt.status === "in_progress" && attempt.time_over) throw new TimedOut(await closeLocked(client, attempt, "system", webBaseUrl));
    if (attempt.status !== "in_progress") throw new DomainError(ERROR_CODES.ATTEMPT_CLOSED);
    // وقت الإشارة نص ISO بتوقيت UTC كما يُعاد للعميل، فيقرأه التقرير لاحقًا بلا تفسير
    const sql =
      type === "tab_switch"
        ? "UPDATE attempts SET tab_switch_count = tab_switch_count + 1, tab_switch_times = array_append(tab_switch_times, now()), updated_at = now() WHERE id = $1 RETURNING tab_switch_times[cardinality(tab_switch_times)] AS at"
        : `UPDATE attempts SET other_signals = other_signals || jsonb_build_object('type', $2::text, 'at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), updated_at = now()
            WHERE id = $1 RETURNING (other_signals->-1->>'at') AS at`;
    const updated = await client.query(sql, type === "tab_switch" ? [attempt.id] : [attempt.id, type]);
    return { recorded: true, at: new Date(updated.rows[0].at).toISOString() };
  });
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** نص المحاولة المغلقة حين يعني الكود إجابات وتسليمًا لا إشارات وحدها. */
const CLOSED_ATTEMPT_MESSAGES = {
  ar: "هذه المحاولة مغلقة؛ لا تُقبل عليها إجابات جديدة ولا تسليم.",
  en: "This attempt is closed; it no longer accepts answers or submission.",
};
const PENDING_REVIEW_NOTE = { ar: "بانتظار تصحيح الإجابات المقالية", en: "Waiting for the essay answers to be reviewed" };

/** نوع السؤال يحكم شكل الإجابة المقبولة: الاختيار رقم الخيار، والصواب/الخطأ قيمة منطقية، والمقال نص. */
function answerValueOf(snapshot: GradeSnapshot, body: SaveAnswerRequest): { value: string | boolean | null } {
  const rejects = (field: "answer" | "answer_text", message_ar: string, message_en: string) => fieldError([{ field, message_ar, message_en }]);
  const wantsObjective = body.answer !== undefined && body.answer !== null;
  const wantsText = typeof body.answer_text === "string" && body.answer_text !== "";
  if (snapshot.type === "short_essay") {
    if (wantsObjective) throw rejects("answer", "هذا سؤال مقالي؛ تُرسل إجابته نصًا.", "This is an essay question; its answer is sent as text.");
    if (typeof body.answer_text !== "string") throw rejects("answer_text", "اكتب الإجابة نصًا.", "Write the answer as text.");
    const limit = snapshot.max_answer_chars ?? ESSAY_MAX_ANSWER_CHARS;
    if (body.answer_text.length > limit) throw rejects("answer_text", `طول الإجابة حتى ${limit} حرفًا.`, `The answer is limited to ${limit} characters.`);
    // النص الفارغ يلغي الإجابة: سؤال بلا إجابة لا يدخل مراجعة المقالات
    return { value: body.answer_text.trim() === "" ? null : body.answer_text };
  }
  if (wantsText) {
    throw rejects("answer_text", "هذا سؤال اختيار؛ تُرسل إجابته رقم الخيار أو صواب/خطأ.", "This is a choice question; its answer is an option number or true/false.");
  }
  if (snapshot.type === "true_false") {
    if (typeof body.answer !== "boolean") throw rejects("answer", "أجب بصواب أو بخطأ.", "Answer with true or false.");
    return { value: body.answer };
  }
  const options = snapshot.options ?? [];
  const answer = body.answer;
  if (typeof answer !== "number" || !Number.isInteger(answer) || answer < 1 || answer > options.length) {
    throw rejects("answer", `رقم الخيار بين 1 و${options.length}.`, `The option number is between 1 and ${options.length}.`);
  }
  // يُحفظ معرّف الخيار لا رقمه: يبقى صحيحًا مهما تغير ترتيب العرض، ويُقارن مباشرة بالإجابة الصحيحة
  return { value: String(options[answer - 1]!.id) };
}

/**
 * حفظ إجابة (US-R6): متكرر الأثر بأمان — الإجابة نفسها مرتين صف واحد، وتغييرها يحدّثه.
 * أي طلب بعد انتهاء المهلة يُرفض بـ410 وتُغلق المحاولة تلقائيًا بما أُجيب (القاعدة 1)؛ وبعد إغلاقها 409.
 */
export async function saveAnswer(pool: Pool, token: string, questionId: string, body: SaveAnswerRequest, webBaseUrl = ""): Promise<SaveAnswerResponse> {
  // سؤال خارج المحاولة — أو من شركة أخرى — مجهول: 404 بلا تفريق
  if (!UUID_PATTERN.test(questionId)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return withAttemptLock(pool, token, async (client, attempt) => {
    if (attempt.status === "in_progress" && attempt.time_over) throw new TimedOut(await closeLocked(client, attempt, "system", webBaseUrl));
    if (attempt.status !== "in_progress") throw new DomainError(ERROR_CODES.ATTEMPT_CLOSED, undefined, CLOSED_ATTEMPT_MESSAGES);
    const question = (
      await client.query("SELECT id, snapshot FROM test_questions WHERE company_id = $1 AND id = $2 AND id = ANY($3::uuid[])", [
        attempt.company_id,
        questionId,
        attempt.question_order,
      ])
    ).rows[0];
    if (!question) throw new DomainError(ERROR_CODES.NOT_FOUND);
    const { value } = answerValueOf(question.snapshot as GradeSnapshot, body);
    if (value === null) {
      const cleared = await client.query(
        "DELETE FROM attempt_answers WHERE company_id = $1 AND attempt_id = $2 AND test_question_id = $3 RETURNING now() AS saved_at",
        [attempt.company_id, attempt.id, questionId],
      );
      return { saved: true, saved_at: new Date(cleared.rows[0].saved_at).toISOString() };
    }
    const saved = await client.query(
      `INSERT INTO attempt_answers (company_id, attempt_id, test_question_id, answer)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (attempt_id, test_question_id) DO UPDATE SET answer = EXCLUDED.answer, updated_at = now()
       RETURNING updated_at AS saved_at`,
      [attempt.company_id, attempt.id, questionId, JSON.stringify(value)],
    );
    return { saved: true, saved_at: new Date(saved.rows[0].saved_at).toISOString() };
  });
}

/**
 * التسليم النهائي (US-R8): يغلق المحاولة بيد المتقدم (closed_via = 'candidate') ويصححها — اختبار موضوعي كله يعود graded
 * بدرجته وقرار النجاح؛ ومع إجابة مقالية pending_review ودرجة مبدئية إلى أن تكتمل المراجعة (القاعدة 6).
 * بعد انتهاء المهلة 410 (والإغلاق ثابت)، وبعد أن أُغلت 409.
 */
export async function submitAttempt(pool: Pool, token: string, webBaseUrl = ""): Promise<SubmitAttemptResponse> {
  const { closed, replyPromiseDays, showScore } = await withAttemptLock(pool, token, async (client, attempt) => {
    if (attempt.status === "in_progress" && attempt.time_over) throw new TimedOut(await closeLocked(client, attempt, "system", webBaseUrl));
    if (attempt.status !== "in_progress") throw new DomainError(ERROR_CODES.ATTEMPT_CLOSED, undefined, CLOSED_ATTEMPT_MESSAGES);
    const closed = await closeLocked(client, attempt, "candidate", webBaseUrl);
    // (المرحلة 2) الدرجة لا ترجع للمتقدم إلا بإعداد الشركة (الافتراضي: الإخفاء)
    const company = (await client.query("SELECT reply_promise_days, show_score_to_candidate FROM companies WHERE id = $1", [attempt.company_id])).rows[0];
    return { closed, replyPromiseDays: Number(company.reply_promise_days), showScore: Boolean(company.show_score_to_candidate) };
  });
  if (closed.score_pct !== null && closed.passed !== null) {
    return { submitted_at: closed.submitted_at, status: "graded", score_pct: closed.score_pct, passed: closed.passed, reply_promise_days: replyPromiseDays };
  }
  return {
    submitted_at: closed.submitted_at,
    status: "pending_review",
    // (المرحلة 2) الجزء الآلي يُخفى أيضًا إلا بإظهار الدرجة
    auto_score_pct: showScore ? closed.auto_score_pct : undefined,
    note_ar: PENDING_REVIEW_NOTE.ar,
    note_en: PENDING_REVIEW_NOTE.en,
    reply_promise_days: replyPromiseDays,
  };
}
