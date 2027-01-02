/** (خطة التنفيذ 7.5/4 — المرحلة 0) الوظائف والتقديمات والحساب الخفيف وأحداث المحاولة والاستئناف (7.2):
 *  jobs وjob_applications (تقديم واحد لكل متقدم لكل وظيفة)، candidate_users (الحساب الخفيف بالبريد الموثق؛
 *  المحاولة توجد بدونه — الربط اختياري)، attempt_events (كل إشارة حدث مستقل بدل المصفوفات على صف المحاولة،
 *  لخط زمني كامل في التقرير 5.3)، appeals (استئناف الإيقاف الآلي 4.5).
 *  كل جدول يحمل company_id لعزل المستأجرين عدا candidate_users (حساب المتقدم نفسه). */
export const up = (pgm) => {
  // معرّف uuid كما في بقية الجداول (init.sql) — اختصار "id" يُنشئ serial عدديًا فتفشل الروابط الأجنبية uuid
  const UUID_ID = { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") };
  pgm.sql(`CREATE TYPE job_status AS ENUM ('draft', 'published', 'closed', 'archived')`);
  pgm.sql(`CREATE TYPE application_status AS ENUM ('new', 'in_review', 'accepted', 'rejected', 'test_again', 'interview')`);
  pgm.sql(`CREATE TYPE appeal_status AS ENUM ('open', 'upheld', 'overturned', 'retest')`);

  pgm.createTable("jobs", {
    id: UUID_ID,
    company_id: { type: "uuid", notNull: true, references: "companies" },
    slug: { type: "text", notNull: true, unique: true },
    title_ar: { type: "text", notNull: true },
    title_en: { type: "text", null: true },
    summary_ar: { type: "text", null: true },
    summary_en: { type: "text", null: true },
    boundaries_ar: { type: "text", null: true },
    boundaries_en: { type: "text", null: true },
    experience_level: { type: "text", null: true },
    knowledge: { type: "jsonb", null: true },
    test_id: { type: "uuid", null: true },
    status: { type: "job_status", notNull: true, default: "draft" },
    created_by: { type: "uuid", null: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    published_at: { type: "timestamptz", null: true },
  });
  pgm.createTable("candidate_users", {
    id: UUID_ID,
    email: { type: "text", notNull: true, unique: true },
    verified_at: { type: "timestamptz", null: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    visibility: { type: "text", notNull: true, default: "private" },
  });
  pgm.createTable("job_applications", {
    id: UUID_ID,
    company_id: { type: "uuid", notNull: true, references: "companies" },
    job_id: { type: "uuid", notNull: true, references: "jobs" },
    candidate_id: { type: "uuid", notNull: true, references: "candidates" },
    cv_file_id: { type: "uuid", null: true },
    attempt_id: { type: "uuid", null: true },
    status: { type: "application_status", notNull: true, default: "new" },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  }, { unique: [{ columns: ["job_id", "candidate_id"] }] });
  pgm.sql(`CREATE INDEX IF NOT EXISTS job_applications_job_status_idx ON job_applications (job_id, status)`);
  pgm.createTable("attempt_events", {
    id: UUID_ID,
    company_id: { type: "uuid", notNull: true, references: "companies" },
    attempt_id: { type: "uuid", notNull: true, references: "attempts" },
    kind: { type: "text", notNull: true },
    at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    meta: { type: "jsonb", null: true },
  });
  pgm.sql(`CREATE INDEX IF NOT EXISTS attempt_events_attempt_at_idx ON attempt_events (attempt_id, at)`);
  pgm.createTable("appeals", {
    id: UUID_ID,
    company_id: { type: "uuid", notNull: true, references: "companies" },
    attempt_id: { type: "uuid", notNull: true, references: "attempts" },
    candidate_note: { type: "text", notNull: true },
    status: { type: "appeal_status", notNull: true, default: "open" },
    created_by: { type: "uuid", null: true },
    decided_by: { type: "uuid", null: true },
    decided_at: { type: "timestamptz", null: true },
    decision_note: { type: "text", null: true },
  });
  // ربط ملف المتقدم داخل الشركة ومحاولاته بالحساب الخفيف — اختياري: المحاولة توجد بدونه (2.4)
  pgm.addColumns("candidates", { candidate_user_id: { type: "uuid", null: true, references: "candidate_users" } });
  pgm.addColumns("attempts", { candidate_user_id: { type: "uuid", null: true, references: "candidate_users" } });
};

export const down = (pgm) => {
  pgm.dropColumns("attempts", ["candidate_user_id"]);
  pgm.dropColumns("candidates", ["candidate_user_id"]);
  for (const table of ["appeals", "attempt_events", "job_applications", "candidate_users", "jobs"]) pgm.dropTable(table);
  for (const type of ["appeal_status", "application_status", "job_status"]) pgm.sql(`DROP TYPE IF EXISTS ${type}`);
};
