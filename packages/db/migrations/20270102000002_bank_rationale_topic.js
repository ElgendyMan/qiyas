/** (خطة التنفيذ 7.5/2 — المرحلة 0) حقول الشرح والموضوع والإجابة النموذجية والمعايير ولغة الكود
 *  على بنك المنصة وأسئلة الشركة (7.1): الشرح لكل اختيار باللغتين، ووسم الموضوع للفلترة وتوزيع السحب،
 *  والإجابة النموذجية والمعايير للمقال والكود (يراها المراجع)، وتسجيل من راجع الحزمة ومتى.
 *  اللقطة المجمدة في test_questions.snapshot تحمل الحقول نفسها (snapshotOf) فلا تُكرَّر أعمدة هناك.
 *  فهرس سحب الحزم: bank_questions(speciality, section, difficulty, is_active) — السحب يستعلم بالثلاثة معًا. */
export const up = (pgm) => {
  for (const table of ["bank_questions", "company_questions"]) {
    pgm.addColumns(table, {
      topic: { type: "text", null: true },
      rationale: { type: "jsonb", null: true },
      model_answer: { type: "text", null: true },
      rubric: { type: "jsonb", null: true },
      language: { type: "text", null: true },
    });
  }
  // مراجعة الخبير للحزمة قبل النشر (خطة التنفيذ 8.10): من راجع ومتى — null تعني مسودة بلا مراجعة
  pgm.addColumns("bank_questions", {
    reviewed_by: { type: "uuid", null: true },
    reviewed_at: { type: "timestamptz", null: true },
  });
  pgm.sql(`CREATE INDEX IF NOT EXISTS bank_questions_draw_idx ON bank_questions (speciality, section, difficulty, is_active)`);
};

export const down = (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS bank_questions_draw_idx`);
  pgm.dropColumns("bank_questions", ["reviewed_by", "reviewed_at"]);
  for (const table of ["bank_questions", "company_questions"]) {
    pgm.dropColumns(table, ["topic", "rationale", "model_answer", "rubric", "language"]);
  }
};
