/** (خطة التنفيذ 7.5/1 — المرحلة 0) قيم جديدة في الأنواع المعددة: تخصصات حزم الشبكات والأمن
 *  (it_support وnetwork وsoc) ونوع سؤال الكود code. تُضاف في هجرة منفصلة ولا تُستخدم القيم
 *  في المعاملة نفسها (Postgres لا يسمح باستخدام قيمة enum أُضيفت في المعاملة الجارية). */
export const up = (pgm) => {
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'it_support'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'network'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'soc'`);
  pgm.sql(`ALTER TYPE question_type ADD VALUE IF NOT EXISTS 'code'`);
};

// Postgres cannot drop an enum value.
export const down = () => {};
