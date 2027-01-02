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
    let inserted = 0;
    let updated = 0;
    for (const item of BANK_QUESTIONS) {
      const shape = item.shape;
      const result = await client.query(
        `INSERT INTO bank_questions (id, speciality, section, type, title_ar, title_en, options, correct_answer, difficulty, is_active,
                                      topic, rationale, model_answer, rubric, language)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, TRUE, $10, $11::jsonb, $12, $13::jsonb, $14)
         ON CONFLICT (id) DO UPDATE SET
           speciality = EXCLUDED.speciality, section = EXCLUDED.section, type = EXCLUDED.type,
           title_ar = EXCLUDED.title_ar, title_en = EXCLUDED.title_en, options = EXCLUDED.options,
           correct_answer = EXCLUDED.correct_answer, difficulty = EXCLUDED.difficulty,
           topic = EXCLUDED.topic, rationale = EXCLUDED.rationale, model_answer = EXCLUDED.model_answer,
           rubric = EXCLUDED.rubric, language = EXCLUDED.language, updated_at = now()
         RETURNING (xmax = 0) AS inserted`,
        [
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
        ],
      );
      if (result.rows[0].inserted) inserted += 1;
      else updated += 1;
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
