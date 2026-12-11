/**
 * دخول المتقدم (US-R1 إلى US-R3 والقواعد 1 و7 و9):
 * - صفحة التعريف بلا تسجيل: الدعوة تُعرّف متقدمها، والرابط العام لا يعرف أحدًا قبل خطوة التعرف (الاسم والبريد).
 * - الباب المغلق أمامه برسالة مهذبة (انتهاء/استنفاد/إيقاف) تحمل اسم الشركة ووظيفتها — بلا أكواد تقنية.
 * - البدء معاملة واحدة: الموافقة الإلزامية، وسقف المحاولات، وزيادة عداد الرابط، والترتيب العشوائي المحفوظ،
 *   والوقت من ساعة الخادم (started_at وexpires_at تُحسبان في القاعدة).
 * - المحاولة الجارة تُستكمل (رمز جديد، لا محاولة جديدة ولا استهلاك للرابط) بلغتها التي بدأت بها؛
 *   ومن بدأ من رابط مغلق (إيقاف أو انتهاء أو استنفاد) يستكمل محاولته الجارية ببريده ولا يبدأ أخرى.
 */
import type { Pool, PoolClient, QueryResultRow } from "pg";
import {
  ERROR_CODES,
  TRIAL_QUESTION,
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
  type StartAttemptRequest,
  type StartAttemptResponse,
} from "@qiyas/contracts";
import { CONSENT_TEXT, generateToken, hashToken, shuffled } from "@qiyas/core";
import { DomainError } from "../../shared/domain-error.js";
import { fieldError } from "../../shared/field-error.js";
import { inTransaction } from "../../shared/transaction.js";
import { jobTitleOf } from "../sharing/access.js";
import { isEmail, nameFromEmail, normalizeEmail } from "../invitations/invitation-input.js";

type Db = Pool | PoolClient;
type Locale = "ar" | "en";

/** رمز الدخول كما يُصدر (32 بايت base64url)؛ ما خلافه ليس رمزًا فلا يُبحث عنه. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;

const COMPANY_SELECT = "c.name AS company_name, c.slug, c.default_locale, c.reply_promise_days, (f.id IS NOT NULL) AS has_logo";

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
      `SELECT i.id, i.company_id, i.test_id, i.candidate_id, i.candidate_email, i.locale, i.status, (i.expires_at <= now()) AS time_over, ${COMPANY_SELECT}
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
      `SELECT l.id, l.company_id, l.test_id, l.max_uses, l.uses_count, l.is_paused, l.expires_at, (l.expires_at <= now()) AS time_over, ${COMPANY_SELECT}
         FROM test_links l JOIN companies c ON c.id = l.company_id
         LEFT JOIN files f ON f.id = c.logo_file_id AND f.deleted_at IS NULL
        WHERE l.token_hash = $1${lock ? " FOR UPDATE OF l" : ""}`,
      [hash],
    )
  ).rows[0];
  if (!link) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const test = await testOf(db, link.company_id, link.test_id);
  const company = companyContext(link);
  if (test.status !== "published") throw closed("test_unavailable", company, test, "public_link");
  // القاعدة 8: إيقاف، أو انتهاء تاريخ، أو استنفاد سقف — يمنع الدخول الجديد، ويبقى استكمال محاولة جارية بدأت من هذا الرابط
  const reason: EntryClosedReason | null = link.is_paused ? "paused" : link.time_over ? "expired" : Number(link.uses_count) >= Number(link.max_uses) ? "exhausted" : null;
  if (reason && !(await resumableFromLink(db, link, resumer))) throw closed(reason, company, test, "public_link");
  return { via: "public_link", companyId: link.company_id, company, test, invitation: null, link, closed: reason };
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
    attempts: counters.attempts,
    in_progress: counters.running,
    trial_needed: !counters.everTried,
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
    return { candidate: { name: candidate.name, email: invitation.candidate_email }, attempts: counters.attempts, in_progress: counters.running, trial_needed: !counters.everTried };
  }
  if (!isEmail(email)) {
    throw fieldError([{ field: "candidate_email", message_ar: "أدخل بريدًا صالحًا بالصيغة name@example.com.", message_en: "Enter a valid email in the form name@example.com." }]);
  }
  const known = (await pool.query("SELECT id, name FROM candidates WHERE company_id = $1 AND lower(email) = $2", [entry.companyId, email])).rows[0];
  // الاسم المكتوب مقدمًا إلا أن يكون الموجود اسمًا حقيقيًا والقادم فارغًا أو اسم البريد الافتراضي
  const defaultName = nameFromEmail(email);
  const name = known && known.name !== defaultName ? known.name : typedName || defaultName;
  const counters = await countersFor(pool, entry.companyId, known?.id ?? null, entry.test);
  return { candidate: { name, email }, attempts: counters.attempts, in_progress: counters.running, trial_needed: !counters.everTried };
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
    const attemptToken = generateToken();
    const attempt = (
      await client.query(
        `INSERT INTO attempts (company_id, test_id, candidate_id, invitation_id, test_link_id, token_hash, attempt_no, locale, question_order,
                               started_at, expires_at, consent_text, consent_accepted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::uuid[], now(), now() + make_interval(mins => $10::int), $11, now())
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

/** يقرأ المحاولة من رمزها — رمز مجهول = 404. */
async function loadAttempt(db: Db, token: string, lock = false): Promise<QueryResultRow> {
  if (!TOKEN_PATTERN.test(token)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const attempt = (
    await db.query(
      `SELECT id, status, (expires_at <= now()) AS time_over
         FROM attempts WHERE token_hash = $1${lock ? " FOR UPDATE" : ""}`,
      [hashToken(token)],
    )
  ).rows[0];
  if (!attempt) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return attempt;
}

/** إغلاق محاولة فات وقتها بسبب النظام بما أُجيب عليه (القاعدة 1) — كما يفعل العامل الخلفي. */
async function closeTimedOut(db: Db, attemptId: string): Promise<void> {
  await db.query("UPDATE attempts SET status = 'expired', closed_via = 'system', submitted_at = now(), updated_at = now() WHERE id = $1 AND status = 'in_progress'", [attemptId]);
}

/** حالة المحاولة كما يراها المتقدم: الأسئلة بترتيب المحاولة، بلا الإجابة الصحيحة ولا وسم الناقص (القاعدة 9). */
export async function attemptState(pool: Pool, token: string): Promise<AttemptState> {
  const attempt = await loadAttempt(pool, token);
  if (attempt.status === "in_progress" && attempt.time_over) {
    await closeTimedOut(pool, attempt.id);
    throw new DomainError(ERROR_CODES.ATTEMPT_EXPIRED);
  }
  const row = (
    await pool.query(
      `SELECT a.id, a.company_id, a.status, a.attempt_no, a.locale, a.question_order, a.started_at, a.expires_at, a.submitted_at, a.consent_text,
              t.title_ar, t.title_en, t.duration_min, now() AS server_time
         FROM attempts a JOIN tests t ON t.company_id = a.company_id AND t.id = a.test_id
        WHERE a.id = $1`,
      [attempt.id],
    )
  ).rows[0];
  const questions = (
    await pool.query("SELECT id, points, snapshot FROM test_questions WHERE company_id = $1 AND id = ANY($2::uuid[])", [
      row.company_id,
      row.question_order,
    ])
  ).rows;
  const byId = new Map(questions.map((question) => [question.id, question]));
  const list: AttemptQuestion[] = [];
  (row.question_order as string[]).forEach((id, index) => {
    const question = byId.get(id);
    if (!question) return;
    const snapshot = question.snapshot as AttemptQuestion;
    list.push({
      id,
      position: index + 1,
      type: snapshot.type,
      title_ar: snapshot.title_ar,
      title_en: snapshot.title_en,
      options: snapshot.options,
      max_answer_chars: snapshot.max_answer_chars,
      points: Number(question.points),
    });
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
    questions: list,
  };
}

/** تسجيل إشارة جلسة (US-R7): بتوقيت الخادم؛ مغادرة التبويب تُعدّ وتُخزن أوقاتها، وخروج ملء الشاشة في الإشارات الأخرى. */
export async function recordEvent(pool: Pool, token: string, type: AttemptEventTypeName): Promise<AttemptEventResponse> {
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query("BEGIN");
    const attempt = await loadAttempt(client, token, true);
    if (attempt.status === "in_progress" && attempt.time_over) {
      // تُغلق وتُثبَّت قبل أن يُرمى خطأ 410: فتراجع المعاملة بسبب الخطأ لا يمحو الإغلاق (القاعدة 1)
      await closeTimedOut(client, attempt.id);
      await client.query("COMMIT");
      committed = true;
      throw new DomainError(ERROR_CODES.ATTEMPT_EXPIRED);
    }
    if (attempt.status !== "in_progress") throw new DomainError(ERROR_CODES.ATTEMPT_CLOSED);
    // وقت الإشارة نص ISO بتوقيت UTC كما يُعاد للعميل، فيقرأه التقرير لاحقًا بلا تفسير
    const sql =
      type === "tab_switch"
        ? "UPDATE attempts SET tab_switch_count = tab_switch_count + 1, tab_switch_times = array_append(tab_switch_times, now()), updated_at = now() WHERE id = $1 RETURNING tab_switch_times[cardinality(tab_switch_times)] AS at"
        : `UPDATE attempts SET other_signals = other_signals || jsonb_build_object('type', $2::text, 'at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), updated_at = now()
            WHERE id = $1 RETURNING (other_signals->-1->>'at') AS at`;
    const updated = await client.query(sql, type === "tab_switch" ? [attempt.id] : [attempt.id, type]);
    await client.query("COMMIT");
    committed = true;
    return { recorded: true, at: new Date(updated.rows[0].at).toISOString() };
  } catch (error) {
    // ما لم يثبت يُتراجع (رفض الإشارة لا يغير شيئًا)
    if (!committed) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
