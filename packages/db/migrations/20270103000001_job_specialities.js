/** (توسيع بنك الأسئلة — خطة التنفيذ 8.7/8.8) 31 وظيفة جديدة في نوع speciality: كل وظيفة حزمة 530 سؤالًا مولَّدة
 *  (جدول معرفة + حساب وظيفي + منطق + مواقف + مقالات) مع الحزم الأساسية الست. تُضاف القيم في هجرة منفصلة ولا تُستخدم
 *  في المعاملة نفسها. */
export const up = (pgm) => {
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'sysadmin'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'network_security'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'pentest'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'backend'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'qa_manual'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'qa_automation'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'devops'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'fullstack'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'android'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'ios'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'cloud'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'embedded'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'data_analyst'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'data_engineer'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'ml'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'bi'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'accounting'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'hr'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'ux'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'product_manager'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'business_analyst'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'technical_writing'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'reasoning'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'numerical'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'arabic_work'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'english_work'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'leadership'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'projects'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'operations'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'retail_management'`);
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'logistics'`);
};

// Postgres cannot drop an enum value.
export const down = () => {};
