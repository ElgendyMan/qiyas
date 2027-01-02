#!/usr/bin/env node
/** فحص مخطط قاعدة البيانات بعد الهجرة (خطة M0): الجداول والأنواع والأعمدة الحرجة والفهارس والمحفزات.
 * يعمل على القاعدة المشار إليها بـ DATABASE_URL؛ يعيد 1 عند أول فشل. */
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("حدد DATABASE_URL أولًا");
  process.exit(1);
}

const TABLES = ["appeals", "attempt_answers", "attempt_events", "attempts", "audit_log", "bank_questions", "candidate_users", "candidates", "companies",
  "company_questions", "confirm_code_events", "data_deletion_requests", "email_log", "exports", "files", "invitations", "job_applications", "jobs", "pipeline_events", "staff_users",
  "test_links", "test_notification_mutes", "test_questions", "tests"];

const COLUMNS = [
  ["staff_users", "invite_token_hash"], ["staff_users", "reset_token_hash"],
  ["staff_users", "failed_login_count"], ["staff_users", "session_version"],
  ["invitations", "token_hash"], ["test_links", "token_hash"], ["attempts", "token_hash"],
  ["attempts", "closed_via"], ["attempts", "question_order"], ["attempts", "consent_text"],
  ["email_log", "next_attempt_at"], ["email_log", "attempt_count"], ["email_log", "last_error"],
  ["audit_log", "actor_type"], ["audit_log", "meta"],
  ["test_links", "uses_count"], ["test_links", "is_paused"],
  // (المرحلة 0 من خطة التنفيذ) حقول الشرح والنزاهة والاحتفاظ والمستويات
  ["bank_questions", "topic"], ["bank_questions", "rationale"], ["bank_questions", "model_answer"], ["bank_questions", "rubric"], ["bank_questions", "language"],
  ["bank_questions", "reviewed_by"], ["bank_questions", "reviewed_at"],
  ["company_questions", "topic"], ["company_questions", "rationale"], ["company_questions", "model_answer"], ["company_questions", "rubric"], ["company_questions", "language"],
  ["attempts", "pledge_text"], ["attempts", "device_fingerprint"], ["attempts", "away_seconds"], ["attempts", "integrity_state"], ["attempts", "integrity_reason"],
  ["attempts", "reference_code"], ["attempts", "retention_expires_at"], ["attempts", "candidate_user_id"],
  ["attempt_answers", "first_viewed_at"], ["attempt_answers", "answer_changes"], ["attempt_answers", "paste_attempts"], ["attempt_answers", "review_scores"],
  ["companies", "retention_days"], ["companies", "settings"],
  ["candidates", "candidate_user_id"],
  ["tests", "level"], ["tests", "difficulty_profile"], ["tests", "blueprint"],
  ["jobs", "slug"], ["jobs", "test_id"], ["jobs", "status"],
  ["job_applications", "job_id"], ["job_applications", "candidate_id"], ["job_applications", "attempt_id"],
  ["attempt_events", "attempt_id"], ["attempt_events", "kind"], ["attempt_events", "at"],
  ["appeals", "attempt_id"], ["appeals", "candidate_note"], ["appeals", "status"],
  ["data_deletion_requests", "attempt_id"], ["data_deletion_requests", "executed_at"],
  ["exports", "kind"], ["exports", "row_count"],
];

const pool = new pg.Pool({ connectionString: url });
const fails = [];

async function check(name, cond, detail = "") {
  console.log(`${cond ? "[PASS]" : "[FAIL]"} ${name}${!cond && detail ? ` — ${detail}` : ""}`);
  if (!cond) fails.push(name);
}

const one = async (text) => (await pool.query(text)).rows[0]?.v;

// جداول خارج فحص العزل: companies (الشركة نفسها) وbank_questions (بنك المنصة المشترك بين الشركات)
// وcandidate_users (حساب المتقدم نفسه لا يخص شركة واحدة — خطة التنفيذ 2.4)
const APP_TABLES = TABLES.filter((t) => !["companies", "bank_questions", "candidate_users"].includes(t));

const tables = (await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> 'pgmigrations' ORDER BY 1")).rows.map((r) => r.table_name);
await check("24 جدولًا بأسمائها (عدا جدول الهجرات pgmigrations)", JSON.stringify(tables) === JSON.stringify(TABLES), tables.join(","));

const enums = (await pool.query("SELECT typname FROM pg_type WHERE typtype='e' ORDER BY 1")).rows.map((r) => r.typname);
await check("19 نوعًا معدَّدًا", enums.length === 19, enums.join(","));

for (const [table, column] of COLUMNS) {
  const found = await one(`SELECT count(*)::text AS v FROM information_schema.columns WHERE table_name='${table}' AND column_name='${column}'`);
  await check(`العمود ${table}.${column} موجود`, found === "1");
}

for (const table of APP_TABLES) {
  const found = await one(`SELECT count(*)::text AS v FROM information_schema.columns WHERE table_name='${table}' AND column_name='company_id'`);
  await check(`${table}.company_id موجود (العزل)`, found === "1");
}

// العدد الكلي يتغير مع كل هجرة تضيف/تحذف فهرسًا؛ عند عدم التطابق تُطبع القائمة الفعلية كاملة
// ليكتشف الفارق فورًا بدل رقم مجرد. آخر تحديث: +1 تذكرة تأكيد الرابط العام (المرحلة 2) و+1 قائمة
// دعوات الاختبار (المرحلة 4-و: invitations_company_test_status_idx) → 59، ثم +3 لجدول
// أحداث إرسال أكواد التأكيد (P1-07: المفتاح الأساسي ونافذتا البريد والـIP) → 62، ثم +14 لهجرات المرحلة 0 من
// خطة التنفيذ (المفاتيح الأساسية والفريدة لسبعة جداول جديدة، وفهارس السحب والاحتفاظ والوظائف والأحداث) → 76.
const EXPECTED_IDX = 76;
const idxRows = (await pool.query("SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename <> 'pgmigrations' ORDER BY indexname")).rows;
const idxOk = idxRows.length === EXPECTED_IDX;
await check(`عدد الفهارس ${EXPECTED_IDX}`, idxOk, `وجد ${idxRows.length}`);
if (!idxOk) {
  console.log("قائمة الفهارس الفعلية في القاعدة:");
  for (const r of idxRows) console.log(`  ${r.indexname} — ${r.indexdef}`);
}

const trg = await one("SELECT count(*)::text AS v FROM information_schema.triggers WHERE trigger_schema='public'");
await check("عدد المحفزات 9", trg === "9", `وجد ${trg}`);

const uniqueCompaniesSlug = await one("SELECT count(*)::text AS v FROM pg_indexes WHERE indexdef ILIKE '%CREATE UNIQUE%companies%'");
await check("تفرد slug للشركات", uniqueCompaniesSlug !== "0");

const lowerEmailUnique = await one("SELECT count(*)::text AS v FROM pg_indexes WHERE indexdef ILIKE '%lower(email)%' AND indexdef ILIKE '%UNIQUE%'");
await check("تفرد البريد غير الحساس لحالة الأحرف", lowerEmailUnique !== "0");

const fkAttempts = await one("SELECT count(*)::text AS v FROM information_schema.table_constraints WHERE constraint_type='FOREIGN KEY' AND table_name IN ('attempt_answers','attempts')");
await check("مفاتيح أجنبية للمحاولة وإجاباتها", Number(fkAttempts) >= 3, `وجد ${fkAttempts}`);

await pool.end();
if (fails.length) {
  console.error(`
فشل ${fails.length} فحصًا`);
  process.exit(1);
}
console.log(`
فحص المخطط: كل الفحوص عبرت`);
