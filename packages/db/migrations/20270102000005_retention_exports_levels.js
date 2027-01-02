/** (خطة التنفيذ 7.5/5 — المرحلة 0) الاحتفاظ والتصدير ومستوى الاختبار:
 *  companies.retention_days (الافتراضي 90 يومًا، بحد 30–365) وcompanies.settings (منع النسخ/ملء الشاشة/
 *  العلامة المائية/وعد الرد) — القسم 6؛ data_deletion_requests (طلب حذف المتقدم) وexports (كل تصدير يُسجل
 *  لأن حذف المنصة لا يغطي ملفات الشركة المصدَّرة)؛ tests.level وdifficulty_profile وblueprint (8.6) لمستوى
 *  الوظيفة ونسب السحب — السحب الفعلي يربط بها لاحقًا (محرك السحب في packages/bank/draw.ts). */
export const up = (pgm) => {
  // معرّف uuid كما في بقية الجداول (init.sql) — اختصار "id" يُنشئ serial عدديًا فتفشل الروابط الأجنبية uuid
  const UUID_ID = { type: "uuid", primaryKey: true, default: pgm.func("gen_random_uuid()") };
  pgm.addColumns("companies", {
    retention_days: { type: "int", notNull: true, default: 90 },
    settings: { type: "jsonb", notNull: true, default: "{}" },
  });
  pgm.sql(`ALTER TABLE companies ADD CONSTRAINT companies_retention_days_range CHECK (retention_days BETWEEN 30 AND 365)`);
  pgm.createTable("data_deletion_requests", {
    id: UUID_ID,
    company_id: { type: "uuid", notNull: true, references: "companies" },
    attempt_id: { type: "uuid", notNull: true, references: "attempts" },
    requested_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    executed_at: { type: "timestamptz", null: true },
  });
  pgm.createTable("exports", {
    id: UUID_ID,
    company_id: { type: "uuid", notNull: true, references: "companies" },
    kind: { type: "text", notNull: true },
    created_by: { type: "uuid", null: true },
    created_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
    row_count: { type: "int", notNull: true, default: 0 },
  });
  pgm.sql(`CREATE TYPE test_level AS ENUM ('junior', 'mid', 'senior', 'custom')`);
  pgm.addColumns("tests", {
    level: { type: "test_level", null: true },
    difficulty_profile: { type: "jsonb", null: true },
    blueprint: { type: "jsonb", null: true },
  });
};

export const down = (pgm) => {
  pgm.dropColumns("tests", ["level", "difficulty_profile", "blueprint"]);
  pgm.sql(`DROP TYPE IF EXISTS test_level`);
  pgm.dropTable("exports");
  pgm.dropTable("data_deletion_requests");
  pgm.sql(`ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_retention_days_range`);
  pgm.dropColumns("companies", ["retention_days", "settings"]);
};
