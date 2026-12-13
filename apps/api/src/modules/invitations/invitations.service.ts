/**
 * الدعوات (US-C9 والقاعدة 3):
 * - الدفعة تُرسل للاختبار المنشور فقط، والاختبار مقفول فتُسلسل الدفعات ولا تتسابق على الفهرس الفريد.
 * - البريد الموجود سابقًا لنفس الاختبار لا ينشئ مكررًا: الدعوة نفسها تُحدَّث برمز جديد وتُعاد (رسالة جديدة)؛
 *   ومن بدأ الاختبار أو أنهه لا تُعاد دعوته.
 * - الصلاحية 14 يومًا من الإرسال (قيمة ثابتة في الكود).
 * - الرمز يُخزَّن تجزئة، فكل إعادة إرسال تُصدر رمزًا جديدًا ويصير القديم باطلًا.
 * - المتقدم صف واحد لكل بريد في الشركة: الدعوة الأولى تنشئه والتالية تعيد استخدامه.
 */

import {
  ERROR_CODES,
  INVITATION_TTL_DAYS,
  type InvitationCounts,
  type InvitationListQuery,
  type InvitationListResponse,
  type InvitationPreview,
  type InvitationStatusName,
  type InvitationSummary,
  RESENDABLE_STATUSES,
  type ResendInvitationResponse,
  type SendInvitationsRequest,
  type SendInvitationsResponse,
} from "@qiyas/contracts";
import { generateToken, hashToken, isUuid, webUrl } from "@qiyas/core";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { type InvitationEmailPayload, renderEmail } from "../../shared/email-templates.js";
import { inTransaction } from "../../shared/transaction.js";
import { jobTitleOf, lockOwnedTest, requirePublished } from "../sharing/access.js";
import type { Actor } from "../tests/tests.service.js";
import { collectInvitationEmails, nameFromEmail } from "./invitation-input.js";

type Locale = "ar" | "en";

/** حمولة بريد الدعوة: ما يجب أن يذكره (اسم الشركة والوظيفة والمدة وعدد الأسئلة والرابط) وصلاحيته. */
function emailPayload(input: {
  company: QueryResultRow;
  test: QueryResultRow;
  questionCount: number;
  link: string;
  expiresAt: string;
  locale: Locale;
  candidateName: string;
}): InvitationEmailPayload {
  // اسم الوظيفة وعنوان الاختبار بلغة الرسالة، واللغة الأخرى احتياط
  const job = jobTitleOf(input.test);
  const jobTitle = input.locale === "en" ? job.en ?? job.ar : job.ar;
  const testTitle = (input.locale === "en" ? input.test.title_en ?? input.test.title_ar : input.test.title_ar ?? input.test.title_en) ?? jobTitle;
  return {
    company_name: input.company.name,
    job_title: jobTitle,
    test_title: testTitle,
    duration_min: Number(input.test.duration_min),
    question_count: input.questionCount,
    attempts_allowed: Number(input.test.attempts_allowed),
    link: input.link,
    expires_at: input.expiresAt,
    locale: input.locale,
    candidate_name: input.candidateName,
    reply_promise_days: Number(input.company.reply_promise_days),
  };
}

async function companyContext(db: Pool | PoolClient, companyId: string): Promise<QueryResultRow> {
  const company = (await db.query("SELECT name, default_locale, reply_promise_days FROM companies WHERE id = $1", [companyId])).rows[0];
  if (!company) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return company;
}

const questionCountOf = async (db: Pool | PoolClient, testId: string): Promise<number> =>
  Number((await db.query("SELECT count(*)::int AS n FROM test_questions WHERE test_id = $1", [testId])).rows[0].n);

/** المعاينة قبل الإرسال: النص نفسه الذي سيصل المتقدم، بلغة الاختيار أو الافتراضية للشركة. */
export async function invitationPreview(
  pool: Pool,
  companyId: string,
  testId: string,
  requested: Locale | undefined,
  webBaseUrl: string,
): Promise<InvitationPreview> {
  const test = await lockOwnedTest(pool, companyId, testId);
  const company = await companyContext(pool, companyId);
  const locale = requested ?? (company.default_locale as Locale);
  const mail = renderEmail(
    "invitation",
    emailPayload({
      company,
      test,
      questionCount: await questionCountOf(pool, testId),
      link: webUrl(webBaseUrl, "apply/…"),
      expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000).toISOString(),
      locale,
      candidateName: "sara.ali",
    }),
  );
  return { locale, subject: mail.subject, body: mail.body };
}

/** الدفعة (لصق أو CSV): كل بريد يمر بالمسار نفسه — إنشاء أو إعادة إرسال أو تجاهل — في معاملة واحدة. */
export async function sendInvitations(
  pool: Pool,
  actor: Actor,
  testId: string,
  body: SendInvitationsRequest,
  webBaseUrl: string,
): Promise<SendInvitationsResponse> {
  // قبل أي قفل: سقف الدفعة ثم صياغة كل بريد — الدفعة المرفوضة لا تُرسل شيئًا
  const { emails } = collectInvitationEmails(body);
  return inTransaction(pool, async (client) => {
    const test = await lockOwnedTest(client, actor.companyId, testId);
    requirePublished(test.status);
    const company = await companyContext(client, actor.companyId);
    const questionCount = await questionCountOf(client, testId);
    const expiresAt = new Date((await client.query("SELECT now() + make_interval(days => $1::int) AS at", [INVITATION_TTL_DAYS])).rows[0].at).toISOString();

    const existing = await client.query(
      "SELECT id, lower(candidate_email) AS email, status, locale FROM invitations WHERE test_id = $1 AND lower(candidate_email) = ANY($2::text[]) FOR UPDATE",
      [testId, emails],
    );
    const before = new Map<string, QueryResultRow>();
    for (const row of existing.rows) before.set(row.email, row);
    // لغة الدعوة: المختارة، وإلا الافتراضية للشركة للجديدة ولغة الدعوة السابقة للمعادة
    const localeOf = (email: string): Locale =>
      (body.locale ?? (before.has(email) ? before.get(email)!.locale : company.default_locale)) as Locale;
    const fresh = emails.filter((email) => !before.has(email));
    const resend = emails.filter((email) => before.has(email) && RESENDABLE_STATUSES.includes(before.get(email)!.status as InvitationStatusName));
    const skipped = emails.length - fresh.length - resend.length;

    // كل دعوة (جديدة أو معادة) رمز جديد: تجزئته في الدعوة، وعينه في رابط رسالتها
    const tokenOf = new Map<string, string>();
    for (const email of [...fresh, ...resend]) tokenOf.set(email, generateToken());

    if (fresh.length > 0) {
      // متقدم واحد لكل بريد في الشركة: الموجود يُعاد استخدامه (بلا مكرر) والجديد اسمه الجزء قبل @
      const candidates = await client.query(
        `INSERT INTO candidates (company_id, email, name)
         SELECT $1, c.email, c.name FROM unnest($2::text[], $3::text[]) AS c(email, name)
         ON CONFLICT (company_id, lower(email)) DO UPDATE SET updated_at = now()
         RETURNING id, lower(email) AS email`,
        [actor.companyId, fresh, fresh.map(nameFromEmail)],
      );
      const candidateIds = new Map<string, string>();
      for (const row of candidates.rows) candidateIds.set(row.email, row.id);
      await client.query(
        `INSERT INTO invitations (company_id, test_id, candidate_id, candidate_email, token_hash, locale, expires_at)
         SELECT $1, $2, c.id, c.email, c.hash, c.locale, now() + make_interval(days => $3::int)
           FROM unnest($4::uuid[], $5::text[], $6::text[], $7::text[]) AS c(id, email, hash, locale)`,
        [
          actor.companyId,
          testId,
          INVITATION_TTL_DAYS,
          fresh.map((email) => candidateIds.get(email)),
          fresh,
          fresh.map((email) => hashToken(tokenOf.get(email)!)),
          fresh.map(localeOf),
        ],
      );
    }
    if (resend.length > 0) {
      // إعادة الإرسال = تحديث الدعوة نفسها برمز جديد: الفهرس الفريد على (test_id, lower(email)) يمنع مكررًا
      await client.query(
        `UPDATE invitations i
            SET token_hash = u.hash, status = 'sent', sent_at = now(), expires_at = now() + make_interval(days => $4::int), locale = u.locale
           FROM unnest($1::uuid[], $2::text[], $3::text[]) AS u(id, hash, locale)
          WHERE i.id = u.id`,
        [resend.map((email) => before.get(email)!.id), resend.map((email) => hashToken(tokenOf.get(email)!)), resend.map(localeOf), INVITATION_TTL_DAYS],
      );
    }

    if (fresh.length + resend.length > 0) {
      const names = new Map<string, string>();
      const known = await client.query("SELECT lower(email) AS email, name FROM candidates WHERE company_id = $1 AND lower(email) = ANY($2::text[])", [actor.companyId, emails]);
      for (const row of known.rows) names.set(row.email, row.name);
      // الرابط مرة واحدة في حمولة الطابور؛ الرسالة المعادة تحمل رمز دعوتها الجديد
      const queued = [...fresh, ...resend].map((email) => ({
        to: email,
        payload: emailPayload({
          company,
          test,
          questionCount,
          link: webUrl(webBaseUrl, `apply/${tokenOf.get(email)}`),
          expiresAt,
          locale: localeOf(email),
          candidateName: names.get(email) ?? nameFromEmail(email),
        }),
      }));
      // «to» كلمة محجوزة في SQL فيُقتبس اسم عمودها في قائمة تعريف الأعمدة
      await client.query(
        `INSERT INTO email_log (company_id, to_email, template, payload)
         SELECT $1, e."to", 'invitation', e.payload FROM jsonb_to_recordset($2::jsonb) AS e("to" text, payload jsonb)`,
        [actor.companyId, JSON.stringify(queued)],
      );
    }

    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "invitation.send",
      entity: "test",
      entityId: testId,
      meta: { created: fresh.length, resent: resend.length, skipped, locale: body.locale ?? company.default_locale, source: body.emails !== undefined ? "paste" : "csv" },
    });
    return { created: fresh.length, resent: resend.length, skipped, sent: fresh.length + resend.length, expires_at: expiresAt };
  });
}

/** إعادة إرسال فردي: رمز جديد وصلاحية جديدة لنفس الدعوة؛ «بدأ» و«أنهى» ممنوعان (INVITATION_LOCKED). */
export async function resendInvitation(
  pool: Pool,
  actor: Actor,
  invitationId: string,
  locale: Locale | undefined,
  webBaseUrl: string,
): Promise<ResendInvitationResponse> {
  if (!isUuid(invitationId)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return inTransaction(pool, async (client) => {
    const found = await client.query(
      `SELECT i.id, i.test_id, i.candidate_id, i.status, i.locale,
              t.title_ar, t.title_en, t.job_role, t.job_role_en, t.duration_min, t.attempts_allowed, t.status AS test_status
         FROM invitations i JOIN tests t ON t.company_id = i.company_id AND t.id = i.test_id
        WHERE i.company_id = $1 AND i.id = $2 FOR UPDATE OF i`,
      [actor.companyId, invitationId],
    );
    // دعوة شركة أخرى = غير موجودة (عزل المستأجرين)
    if (!found.rowCount) throw new DomainError(ERROR_CODES.NOT_FOUND);
    const invitation = found.rows[0];
    requirePublished(invitation.test_status);
    if (!RESENDABLE_STATUSES.includes(invitation.status as InvitationStatusName)) {
      throw new DomainError(ERROR_CODES.INVITATION_LOCKED, { status: invitation.status });
    }
    const company = await companyContext(client, actor.companyId);
    const token = generateToken();
    const nextLocale = locale ?? (invitation.locale as Locale);
    const updated = await client.query(
      `UPDATE invitations
          SET token_hash = $3, status = 'sent', sent_at = now(), expires_at = now() + make_interval(days => $4::int), locale = $5
        WHERE id = $1 AND company_id = $2
        RETURNING sent_at, expires_at`,
      [invitation.id, actor.companyId, hashToken(token), INVITATION_TTL_DAYS, nextLocale],
    );
    const candidate = (await client.query("SELECT name, email FROM candidates WHERE company_id = $1 AND id = $2", [actor.companyId, invitation.candidate_id])).rows[0];
    const payload = emailPayload({
      company,
      test: invitation,
      questionCount: await questionCountOf(client, invitation.test_id),
      link: webUrl(webBaseUrl, `apply/${token}`),
      expiresAt: new Date(updated.rows[0].expires_at).toISOString(),
      locale: nextLocale,
      candidateName: candidate.name,
    });
    await client.query("INSERT INTO email_log (company_id, to_email, template, payload) VALUES ($1, $2, 'invitation', $3::jsonb)", [
      actor.companyId,
      candidate.email,
      JSON.stringify(payload),
    ]);
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "invitation.resend",
      entity: "invitation",
      entityId: invitation.id,
      meta: { locale: nextLocale },
    });
    return {
      id: invitation.id,
      status: "sent",
      locale: nextLocale,
      sent_at: new Date(updated.rows[0].sent_at).toISOString(),
      expires_at: new Date(updated.rows[0].expires_at).toISOString(),
    };
  });
}

/** بحث نصي حرفي في البريد أو اسم المتقدم (بلا محارف النمط % و_ و\). */
const searchClause = (n: number) => `($${n}::text IS NULL OR i.candidate_email ILIKE '%' || $${n} || '%' OR c.name ILIKE '%' || $${n} || '%')`;

function toSummary(row: QueryResultRow): InvitationSummary {
  return {
    id: row.id,
    candidate_email: row.candidate_email,
    candidate_name: row.candidate_name ?? "",
    status: row.status as InvitationStatusName,
    locale: row.locale as Locale,
    sent_at: new Date(row.sent_at).toISOString(),
    expires_at: new Date(row.expires_at).toISOString(),
    created_at: new Date(row.created_at).toISOString(),
  };
}

/** قائمة الدعوات مع عدادات الحالات الخمس للبحث الحالي (بلا فلتر الحالة) — تظهر مع كل قائمة (US-C9). */
export async function listInvitations(pool: Pool, companyId: string, testId: string, query: InvitationListQuery): Promise<InvitationListResponse> {
  if (!isUuid(testId) || !(await pool.query("SELECT 1 FROM tests WHERE company_id = $1 AND id = $2", [companyId, testId])).rowCount) {
    throw new DomainError(ERROR_CODES.NOT_FOUND);
  }
  const page = query.page ?? 1;
  const pageSize = query.page_size ?? 20;
  const search = (query.q ?? "").replace(/[%_\\]/g, "").trim() || null;
  const scope = "FROM invitations i JOIN candidates c ON c.company_id = i.company_id AND c.id = i.candidate_id WHERE i.company_id = $1 AND i.test_id = $2";
  const total = (await pool.query(`SELECT count(*)::int AS total ${scope} AND ($3::invitation_status IS NULL OR i.status = $3::invitation_status) AND ${searchClause(4)}`, [
    companyId,
    testId,
    query.status ?? null,
    search,
  ])).rows[0].total;
  const rows = await pool.query(
    `SELECT i.id, i.candidate_email, c.name AS candidate_name, i.status, i.locale, i.sent_at, i.expires_at, i.created_at
       ${scope} AND ($3::invitation_status IS NULL OR i.status = $3::invitation_status) AND ${searchClause(4)}
      ORDER BY i.created_at DESC, i.id LIMIT $5 OFFSET $6`,
    [companyId, testId, query.status ?? null, search, pageSize, (page - 1) * pageSize],
  );
  const countRows = await pool.query(`SELECT i.status, count(*)::int AS n ${scope} AND ${searchClause(3)} GROUP BY i.status`, [companyId, testId, search]);
  const counts: InvitationCounts = { sent: 0, opened: 0, started: 0, completed: 0, expired: 0, total: 0 };
  for (const row of countRows.rows) {
    const status = row.status as InvitationStatusName;
    counts[status] = Number(row.n);
    counts.total += Number(row.n);
  }
  return { items: rows.rows.map(toSummary), page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize), counts };
}
