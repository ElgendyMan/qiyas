/** هجرة المرحلة 2 (نزاهة الاختبار):
 * 1) كود تأكيد دخول المتقدم عبر الرابط العام: بصمة كود، تذكرة البدء، المحاولات الفاشلة والنوافذ — للرابط العام فقط.
 * 2) إعدادا الشركة: إظهار الدرجة للمتقدم، وتعطيل الرابط العام (دعوات فقط).
 * 3) خلط الاختيارات لكل محاولة: ترتيب الاختيارات المخزن في سطر الإجابة.
 * لا تُستخدم أي قيمة enum جديدة في هذه الهجرة نفسها. */
export const up = (pgm) => {
  pgm.sql(`
    ALTER TABLE candidates
      ADD COLUMN confirm_code_hash    text,
      ADD COLUMN confirm_expires_at   timestamptz,
      ADD COLUMN confirm_attempts     smallint NOT NULL DEFAULT 0,
      ADD COLUMN confirm_ticket       text,
      ADD COLUMN confirm_ticket_expires_at timestamptz,
      ADD COLUMN confirm_sent_at      timestamptz,
      ADD COLUMN confirm_ip           text;
    CREATE INDEX candidates_company_confirm_ticket_idx
      ON candidates (company_id, confirm_ticket)
      WHERE confirm_ticket IS NOT NULL;
    ALTER TABLE companies
      ADD COLUMN show_score_to_candidate boolean NOT NULL DEFAULT false,
      ADD COLUMN public_links_disabled   boolean NOT NULL DEFAULT false;
    ALTER TABLE attempt_answers
      ADD COLUMN option_order jsonb;
    ALTER TABLE attempts
      ADD COLUMN option_orders jsonb NOT NULL DEFAULT '{}'::jsonb;
  `);
};

export const down = (pgm) => {
  pgm.sql(`
    ALTER TABLE candidates
      DROP COLUMN IF EXISTS confirm_code_hash,
      DROP COLUMN IF EXISTS confirm_expires_at,
      DROP COLUMN IF EXISTS confirm_attempts,
      DROP COLUMN IF EXISTS confirm_ticket,
      DROP COLUMN IF EXISTS confirm_ticket_expires_at,
      DROP COLUMN IF EXISTS confirm_sent_at,
      DROP COLUMN IF EXISTS confirm_ip;
    DROP INDEX IF EXISTS candidates_company_confirm_ticket_idx;
    ALTER TABLE companies
      DROP COLUMN IF EXISTS show_score_to_candidate,
      DROP COLUMN IF EXISTS public_links_disabled;
    ALTER TABLE attempt_answers
      DROP COLUMN IF EXISTS option_order;
    ALTER TABLE attempts
      DROP COLUMN IF EXISTS option_orders;
  `);
};
