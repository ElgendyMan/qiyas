/** (المرحلة 4-و) فهرس مركب لقائمة دعوات الاختبار: النمط الفعلي
 * "WHERE i.company_id = $1 AND i.test_id = $2 [AND i.status = $3]"
 * مع ترتيب الأحدث إنشاءً — القائمة والعد والفلترة كلها من الفهرس مباشرة. */
export const up = (pgm) => {
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS invitations_company_test_status_idx
      ON invitations (company_id, test_id, status DESC, created_at DESC)
  `);
};

export const down = (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS invitations_company_test_status_idx`);
};
