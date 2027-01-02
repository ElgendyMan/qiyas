/** بذر بنك الأسئلة: رفع فعلّي (upsert) بمعرفات ثابتة — إعادة التشغيل تحدّث المحتوى ولا تكرّر الصفوف.
 *  دالة واحدة يستدعيها أمر البذر وخط التكامل قبل اختبارات بنك الأسئلة (المعلم الثاني). */

import { BANK_MIN_PER_SPECIALITY, BANK_QUESTIONS, bankIntegrityErrors } from "@qiyas/bank";
import type { Pool } from "pg";
import { inTransaction } from "../../shared/transaction.js";

export interface SeedBankResult {
  inserted: number;
  updated: number;
  /** عدد أسئلة كل تخصص بعد البذر، وإن كان أقل من الحد الأدنى (50). */
  counts: { speciality: string; total: number; belowMinimum: boolean }[];
}

/** معاملة واحدة لكل البنك: إما أن يكتمل أو لا يُلمَس. محتوى البنك غير السليم يُرفض قبل لمس القاعدة. */
export async function seedBank(pool: Pool): Promise<SeedBankResult> {
  const errors = bankIntegrityErrors();
  if (errors.length > 0) throw new Error(`بنك الأسئلة غير سالم:\n${errors.join("\n")}`);

  return inTransaction(pool, async (client) => {
    // (توسيع البنك إلى 20,000) upsert على دفعات من 400 صفًا في أمر واحد: 20 ألف أمر منفصل كان سيأخذ دقائق
    // في الإقلاع؛ 50 أمرًا مركّبة تكفي. القفل مع الصف: إدراج أو تحديث كامل للحقول القابلة للتغيير.
    const BATCH = 400;
    const rows = BANK_QUESTIONS.map((item) => {
      const shape = item.shape;
      return [
        item.id,
        shape.speciality,
        shape.section,
        shape.type,
        shape.title_ar,
        shape.title_en,
        shape.options ? JSON.stringify(shape.options) : null,
        shape.correct_answer === null ? null : JSON.stringify(shape.correct_answer),
        shape.difficulty,
        shape.topic ?? null,
        shape.rationale ? JSON.stringify(shape.rationale) : null,
        shape.model_answer ?? null,
        shape.rubric ? JSON.stringify(shape.rubric) : null,
        shape.language ?? null,
      ];
    });
    let inserted = 0;
    let updated = 0;
    for (let at = 0; at < rows.length; at += BATCH) {
      const batch = rows.slice(at, at + BATCH);
      const values: unknown[] = [];
      const tuples = batch.map((row, index) => {
        const base = index * 14;
        values.push(...row);
        return `(${Array.from({ length: 14 }, (_, column) => `$${base + column + 1}${[6, 7, 10, 12].includes(column) ? "::jsonb" : ""}`).join(", ")})`;
      });
      const result = await client.query(
        `INSERT INTO bank_questions (id, speciality, section, type, title_ar, title_en, options, correct_answer, difficulty, topic, rationale, model_answer, rubric, language, is_active)
         VALUES ${tuples.map((tuple) => `${tuple.slice(0, -1)}, TRUE)`).join(", ")}
         ON CONFLICT (id) DO UPDATE SET
           speciality = EXCLUDED.speciality, section = EXCLUDED.section, type = EXCLUDED.type,
           title_ar = EXCLUDED.title_ar, title_en = EXCLUDED.title_en, options = EXCLUDED.options,
           correct_answer = EXCLUDED.correct_answer, difficulty = EXCLUDED.difficulty,
           topic = EXCLUDED.topic, rationale = EXCLUDED.rationale, model_answer = EXCLUDED.model_answer,
           rubric = EXCLUDED.rubric, language = EXCLUDED.language, is_active = TRUE, updated_at = now()
         RETURNING (xmax = 0) AS inserted`,
        values,
      );
      for (const row of result.rows) {
        if (row.inserted) inserted += 1;
        else updated += 1;
      }
    }

    const counts = await client.query<{ speciality: string; total: string }>(
      "SELECT speciality, COUNT(*)::text AS total FROM bank_questions GROUP BY speciality ORDER BY speciality",
    );
    return {
      inserted,
      updated,
      counts: counts.rows.map((row) => ({ speciality: row.speciality, total: Number(row.total), belowMinimum: Number(row.total) < BANK_MIN_PER_SPECIALITY })),
    };
  });
}
