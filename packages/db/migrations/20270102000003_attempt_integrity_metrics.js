/** (خطة التنفيذ 7.5/3 — المرحلة 0) مقاييس نزاهة المحاولة وتفاصيل كل إجابة (7.1):
 *  نص التعهد ووقت الموافقة (3.1)، بصمة الجهاز ووقت الغياب (3.4/3.6)، حالة النزاهة وسبب الإيقاف (4.4)،
 *  الرقم المرجعي للمتقدم (2.2)، وتاريخ انتهاء الاحتفاظ الذي تبنى عليه وظيفة الحذف اليومية (6).
 *  attempt_events (7.2) يحمل الأحداث المنفردة؛ العدّادات هنا تبقى للأداء والعرض السريع.
 *  فهرس attempts(retention_expires_at) لوظيفة الحذف حتى لا تمسح الجدول كله كل يوم. */
export const up = (pgm) => {
  pgm.sql(`CREATE TYPE integrity_state AS ENUM ('clean', 'flagged', 'stopped')`);
  pgm.addColumns("attempts", {
    pledge_text: { type: "text", null: true },
    pledged_at: { type: "timestamptz", null: true },
    device_fingerprint: { type: "text", null: true },
    away_seconds: { type: "int", notNull: true, default: 0 },
    away_count: { type: "int", notNull: true, default: 0 },
    longest_away_seconds: { type: "int", notNull: true, default: 0 },
    integrity_state: { type: "integrity_state", notNull: true, default: "clean" },
    integrity_reason: { type: "text", null: true },
    stopped_at: { type: "timestamptz", null: true },
    reference_code: { type: "text", null: true, unique: true },
    retention_expires_at: { type: "timestamptz", null: true },
  });
  pgm.sql(`CREATE INDEX IF NOT EXISTS attempts_retention_idx ON attempts (retention_expires_at)`);
  pgm.addColumns("attempt_answers", {
    first_viewed_at: { type: "timestamptz", null: true },
    first_answered_at: { type: "timestamptz", null: true },
    last_answered_at: { type: "timestamptz", null: true },
    answer_changes: { type: "int", notNull: true, default: 0 },
    paste_attempts: { type: "int", notNull: true, default: 0 },
    review_scores: { type: "jsonb", null: true },
  });
};

export const down = (pgm) => {
  pgm.dropColumns("attempt_answers", ["first_viewed_at", "first_answered_at", "last_answered_at", "answer_changes", "paste_attempts", "review_scores"]);
  pgm.sql(`DROP INDEX IF EXISTS attempts_retention_idx`);
  pgm.dropColumns("attempts", [
    "pledge_text", "pledged_at", "device_fingerprint", "away_seconds", "away_count", "longest_away_seconds",
    "integrity_state", "integrity_reason", "stopped_at", "reference_code", "retention_expires_at",
  ]);
  pgm.sql(`DROP TYPE IF EXISTS integrity_state`);
};
