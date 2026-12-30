import { hashToken } from "@qiyas/core";
import { createPool } from "@qiyas/db";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeExpiredAttempts, closeExpiredInvitations, processEmailQueue, purgeOldConfirmEvents, purgeUnconfirmedCandidates, reclaimStuckSending, scrubSentPayloads } from "./sweepers.js";

/** اختبارات تكامل على قاعدة حقيقية بعد الهجرة؛ تعمل فقط إذا حُدِّد DATABASE_URL (كما في خط التكامل).
 * ملاحظة: الدعوة فريدة لكل (اختبار، بريد) فتستخدم كل بذرة بريدًا مختلفًا. */
const url = process.env.DATABASE_URL;
const slug = `m0-worker-${Date.now()}`;
const ctx: { company: string; test: string; candidate: string } = { company: "", test: "", candidate: "" };
let pool: Pool;
let mail = 0;

function nextEmail(): string {
  mail += 1;
  return `candidate-${mail}@m0.test`;
}

describe.skipIf(!url)("العامل الخلفي على قاعدة حقيقية", () => {
  beforeAll(async () => {
    pool = createPool(url!);
    const company = (await pool.query("INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id", ["شركة اختبار العامل", slug])).rows[0].id;
    const role = (await pool.query("SELECT unnest(enum_range(NULL::staff_role)) AS role LIMIT 1")).rows[0].role;
    const staff = (await pool.query("INSERT INTO staff_users (company_id, email, name, role) VALUES ($1, $2, $3, $4) RETURNING id", [company, "owner@m0.test", "مالك", role])).rows[0].id;
    const test = (await pool.query(
      "INSERT INTO tests (company_id, title_ar, duration_min, pass_threshold_pct, created_by) VALUES ($1, $2, 30, 60, $3) RETURNING id",
      [company, "اختبار مبدئي", staff],
    )).rows[0].id;
    const candidate = (await pool.query("INSERT INTO candidates (company_id, email, name) VALUES ($1, $2, $3) RETURNING id", [company, "candidate@m0.test", "متقدم"])).rows[0].id;
    Object.assign(ctx, { company, test, candidate });
  });

  it("يغلق الدعوة المنتهية ويترك غير المنتهية", async () => {
    const expiredEmail = nextEmail();
    const futureEmail = nextEmail();
    const expiredId = (await pool.query(
      `INSERT INTO invitations (company_id, test_id, candidate_id, candidate_email, token_hash, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'sent', now() - interval '5 minutes') RETURNING id`,
      [ctx.company, ctx.test, ctx.candidate, expiredEmail, hashToken(`expired-${expiredEmail}`)],
    )).rows[0].id;
    await pool.query(
      `INSERT INTO invitations (company_id, test_id, candidate_id, candidate_email, token_hash, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'sent', now() + interval '2 days')`,
      [ctx.company, ctx.test, ctx.candidate, futureEmail, hashToken(`future-${futureEmail}`)],
    );

    const closed = await closeExpiredInvitations(pool);
    expect(closed).toBeGreaterThanOrEqual(1);
    expect((await pool.query("SELECT status FROM invitations WHERE id = $1", [expiredId])).rows[0].status).toBe("expired");
    const stillSent = (await pool.query("SELECT count(*)::int AS n FROM invitations WHERE company_id = $1 AND status = 'sent'", [ctx.company])).rows[0].n;
    expect(stillSent).toBe(1);
  });

  it("يغلق المحاولة الجارية المنتهية بسبب النظام", async () => {
    // المحاولة مرتبطة بدعوة (قيد attempts_source_check: دعوة أو رابط لا كلاهما ولا عدمهما)
    const email = nextEmail();
    const invitation = (await pool.query(
      `INSERT INTO invitations (company_id, test_id, candidate_id, candidate_email, token_hash, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'sent', now() + interval '2 days') RETURNING id`,
      [ctx.company, ctx.test, ctx.candidate, email, hashToken(`attempt-inv-${email}`)],
    )).rows[0].id;
    const attempt = (await pool.query(
      `INSERT INTO attempts (company_id, test_id, candidate_id, invitation_id, token_hash, attempt_no, locale, question_order, consent_text, consent_accepted_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, 1, 'ar', '{}', 'نص الموافقة', now(), now() - interval '1 minute') RETURNING id`,
      [ctx.company, ctx.test, ctx.candidate, invitation, hashToken(`attempt-${Math.random()}`)],
    )).rows[0].id;
    const closed = await closeExpiredAttempts(pool);
    expect(closed).toBeGreaterThanOrEqual(1);
    const row = (await pool.query("SELECT status, closed_via, submitted_at FROM attempts WHERE id = $1", [attempt])).rows[0];
    expect(row.status).toBe("expired");
    expect(row.closed_via).toBe("system");
    expect(row.submitted_at).not.toBeNull();
  });

  it("يعالج طابور البريد: المرسل ينجح والفاشل يعود بتراجع ثم يفشل نهائيًا", async () => {
    // إفراغ الطابور أولًا: الدفعة عشرة صفوف فقط، ورسائل تسجيل الشركات في ملفات اختبار أخرى تبقى مستحقة
    // فتحجب صفوف هذا الاختبار عن الدفعة الأولى — وكأن العامل سبق فسحٍ أقدم منها (تسليم مرة واحدة على الأقل)
    await pool.query("UPDATE email_log SET next_attempt_at = now() WHERE status = 'queued'");
    for (let guard = 0; guard < 1000; guard += 1) {
      const drained = await processEmailQueue(pool, async () => {});
      if (drained.processed === 0) break;
      expect(drained.failed).toBe(0);
    }
    const backlog = await pool.query("SELECT count(*)::int AS n FROM email_log WHERE status = 'queued'");
    expect(backlog.rows[0].n).toBe(0);

    const ok = (await pool.query(
      "INSERT INTO email_log (company_id, to_email, template) VALUES ($1, $2, 'invitation') RETURNING id",
      [ctx.company, "ok@m0.test"],
    )).rows[0].id;
    const bad = (await pool.query(
      "INSERT INTO email_log (company_id, to_email, template) VALUES ($1, $2, 'invitation') RETURNING id",
      [ctx.company, "bad@m0.test"],
    )).rows[0].id;

    const result = await processEmailQueue(pool, async (row) => {
      if (row.to_email === "bad@m0.test") throw new Error("smtp 504");
    });
    // الطابور خالٍ سوى صفَّي هذا الاختبار، فتُعالَج الدفعة كلها: صف يُرسل وصف يُعاد بتراجع ولا يُعدّ فاشلًا نهائيًا بعد
    expect(result).toEqual({ processed: 2, sent: 1, failed: 0 });

    const okRow = (await pool.query("SELECT status, attempt_count FROM email_log WHERE id = $1", [ok])).rows[0];
    expect(okRow.status).toBe("sent");
    expect(Number(okRow.attempt_count)).toBe(1);

    const badRow = (await pool.query("SELECT status, attempt_count, next_attempt_at FROM email_log WHERE id = $1", [bad])).rows[0];
    expect(badRow.status).toBe("queued");
    expect(Number(badRow.attempt_count)).toBe(1);
    expect(new Date(badRow.next_attempt_at).getTime()).toBeGreaterThan(Date.now());

    // لا يُسحب الصف قبل موعد إعادة المحاولة
    const idle = await processEmailQueue(pool, async () => {});
    expect(idle.processed).toBe(0);

    // بعد محاولات فاشلة إضافية يُعلَّم فاشلًا نهائيًا عند الحد الخامس
    await pool.query("UPDATE email_log SET next_attempt_at = now() WHERE id = $1", [bad]);
    for (let i = 0; i < 4; i += 1) {
      await processEmailQueue(pool, async (row) => {
        if (row.id === bad) throw new Error("smtp 504");
      });
      await pool.query("UPDATE email_log SET next_attempt_at = now() WHERE id = $1", [bad]);
    }
    const final = (await pool.query("SELECT status, attempt_count FROM email_log WHERE id = $1", [bad])).rows[0];
    expect(final.status).toBe("failed");
    expect(Number(final.attempt_count)).toBe(5);
  });

  it("المرحلة 1: يحجز بـsending ويعزل فشل الصف عن بقية الدفعة ويسترجع العالق بعد مهلة", async () => {
    // صف عالق: حُجز بـsending ثم انقطع العامل — يعود للطابور بعد المهلة
    const stuck = (
      await pool.query("INSERT INTO email_log (company_id, to_email, template, status, payload, updated_at) VALUES ($1, $2, 'invitation', 'sending', $3::jsonb, now() - interval '5 minutes') RETURNING id", [ctx.company, "stuck@m0.test", JSON.stringify({ link: "https://stale/x" })])
    ).rows[0].id;
    const reclaimed = await reclaimStuckSending(pool);
    expect(reclaimed).toBeGreaterThanOrEqual(1);
    const stuckRow = (await pool.query("SELECT status FROM email_log WHERE id = $1", [stuck])).rows[0];
    expect(stuckRow.status).toBe("queued");

    // عزل الصف: صف يرمي لا يوقف البقية، والفاتل النهائي يُنبَّه عليه عبر onRowError
    const alert: string[] = [];
    const ok2 = (await pool.query("INSERT INTO email_log (company_id, to_email, template) VALUES ($1, $2, 'invitation') RETURNING id", [ctx.company, "ok2@m0.test"])).rows[0].id;
    const bad2 = (await pool.query("INSERT INTO email_log (company_id, to_email, template, attempt_count) VALUES ($1, $2, 'invitation', 5) RETURNING id", [ctx.company, "bad2@m0.test"])).rows[0].id;
    const result = await processEmailQueue(pool, async (row) => {
      if (row.to_email === "bad2@m0.test") throw new Error("smtp 554");
    }, (row, error, fatal) => {
      if (fatal) alert.push(`${row.id}:${String((error as Error).message)}`);
    });
    expect(result.processed).toBeGreaterThanOrEqual(2);
    expect(alert.some((a) => a.includes("smtp 554"))).toBe(true);
    const ok2Row = (await pool.query("SELECT status FROM email_log WHERE id = $1", [ok2])).rows[0];
    expect(ok2Row.status).toBe("sent");
  });

  it("المرحلة 1: يمسح الروابط والرموز من الحمولة بعد الحالة النهائية", async () => {
    const withLink = (
      await pool.query("INSERT INTO email_log (company_id, to_email, template, payload, status) VALUES ($1, $2, 'invitation', $3, 'sent') RETURNING id", [ctx.company, "scrub@m0.test", JSON.stringify({ link: "https://app/reset?token=SECRET", token: "SECRET", note: "يبقى" })])
    ).rows[0].id;
    const failedWithToken = (
      await pool.query("INSERT INTO email_log (company_id, to_email, template, payload, status) VALUES ($1, $2, 'invitation', $3, 'failed') RETURNING id", [ctx.company, "scrub2@m0.test", JSON.stringify({ invite_token: "SECRET2" })])
    ).rows[0].id;
    // كود تأكيد البريد (المرحلة 2) يُمسح كذلك بعد الإرسال: صيغته المكشوفة لا تبقى في سجل البريد (الخادم يحفظ بصمته وحدها)
    const sentCode = (
      await pool.query("INSERT INTO email_log (company_id, to_email, template, payload, status) VALUES ($1, $2, 'confirm-code', $3, 'sent') RETURNING id", [ctx.company, "scrub3@m0.test", JSON.stringify({ code: "482913", company_name: "شركة" })])
    ).rows[0].id;
    await scrubSentPayloads(pool);
    const row = (await pool.query("SELECT payload FROM email_log WHERE id = $1", [withLink])).rows[0];
    expect(row.payload.link).toBeUndefined();
    expect(row.payload.token).toBeUndefined();
    expect(row.payload.note).toBe("يبقى");
    const row2 = (await pool.query("SELECT payload FROM email_log WHERE id = $1", [failedWithToken])).rows[0];
    expect(row2.payload.invite_token).toBeUndefined();
    const row3 = (await pool.query("SELECT payload FROM email_log WHERE id = $1", [sentCode])).rows[0];
    expect(row3.payload.code).toBeUndefined();
    expect(row3.payload.company_name).toBe("شركة");
  });

  it("(P1-06) محو المتقدمين غير المكتملين بعد ٢٤ ساعة، وحفظ من له دعوة أو تذكرة أو محاولة", async () => {
    const stamp = Date.now();
    const insert = (email: string, opts: { old: boolean; ticket?: boolean }) =>
      pool.query(
        `INSERT INTO candidates (company_id, email, name, created_at, confirm_ticket, confirm_ticket_expires_at)
         VALUES ($1, $2, 'متقدم غير مكتمل', ${opts.old ? "now() - interval '25 hours'" : "now()"}, $3, $4) RETURNING id`,
        [ctx.company, email, opts.ticket ? hashToken(`tkt-${email}`) : null, opts.ticket ? new Date(Date.now() + 600_000) : null],
      );
    const gone = (await insert(`purge-gone-${stamp}@m0.test`, { old: true })).rows[0].id;
    const keptFresh = (await insert(`purge-fresh-${stamp}@m0.test`, { old: false })).rows[0].id;
    const keptTicket = (await insert(`purge-ticket-${stamp}@m0.test`, { old: true, ticket: true })).rows[0].id;
    const keptInvited = (await insert(`purge-invited-${stamp}@m0.test`, { old: true })).rows[0].id;
    await pool.query(
      `INSERT INTO invitations (company_id, test_id, candidate_id, candidate_email, token_hash, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'sent', now() + interval '2 days')`,
      [ctx.company, ctx.test, keptInvited, `purge-invited-${stamp}@m0.test`, hashToken(`purge-${stamp}`)],
    );
    const purged = await purgeUnconfirmedCandidates(pool);
    expect(purged).toBeGreaterThanOrEqual(1);
    const alive = async (id: string) => Number((await pool.query("SELECT count(*)::int AS n FROM candidates WHERE id = $1", [id])).rows[0].n);
    expect(await alive(gone)).toBe(0); // بلا غرض قائم: مُحي بعد ٢٤ ساعة
    expect(await alive(keptFresh)).toBe(1); // حديث: لم تُطاله المهلة بعد
    expect(await alive(keptTicket)).toBe(1); // مثبت البريد ولم تبدأ مهلته
    expect(await alive(keptInvited)).toBe(1); // مدعو: غرض قائم
  });

  it("(P1-07) أحداث إرسال الأكواد خارج نافذة الساعة تُمحى وما داخلها يبقى", async () => {
    const stamp = Date.now();
    await pool.query(
      `INSERT INTO confirm_code_events (company_id, email, ip, sent_at) VALUES
        ($1, 'ev-old-${stamp}@m0.test', '192.0.2.9', now() - interval '3 hours'),
        ($1, 'ev-new-${stamp}@m0.test', '192.0.2.9', now() - interval '30 minutes')`,
      [ctx.company],
    );
    const purged = await purgeOldConfirmEvents(pool);
    expect(purged).toBeGreaterThanOrEqual(1);
    const kept = await pool.query("SELECT count(*)::int AS n FROM confirm_code_events WHERE company_id = $1 AND email = $2", [ctx.company, `ev-new-${stamp}@m0.test`]);
    expect(kept.rows[0].n).toBe(1);
    const gone = await pool.query("SELECT count(*)::int AS n FROM confirm_code_events WHERE company_id = $1 AND email = $2", [ctx.company, `ev-old-${stamp}@m0.test`]);
    expect(gone.rows[0].n).toBe(0);
  });

  afterAll(async () => {
    if (pool) {
      // حذف الأبناء قبل الأب: المخطط لا يسمح بحذف شركة لها أعضاء أو اختبارات بلا CASCADE (عمدًا)
      const id = ctx.company;
      if (id) {
        await pool.query("DELETE FROM confirm_code_events WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM email_log WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM attempt_answers WHERE attempt_id IN (SELECT id FROM attempts WHERE company_id = $1)", [id]);
        await pool.query("DELETE FROM attempts WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM invitations WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM test_links WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM test_questions WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM tests WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM candidates WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM staff_users WHERE company_id = $1", [id]);
        await pool.query("DELETE FROM companies WHERE id = $1", [id]);
      }
      await pool.end();
    }
  });
});
