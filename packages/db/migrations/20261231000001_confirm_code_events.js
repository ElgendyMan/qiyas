/** (P1-07 من تدقيق الإنتاج) سجل أحداث إرسال أكواد التأكيد: كل إرسال صف مستقل
 * فيُحصى العدد الفعلي للرسائل لكل بريد ولكل IP داخل نافذة الساعة —
 * صف المتقدم الوحيد كان يجعل العدد 1 مهما تكرر الإرسال فلا يُطبَّق الحد المصمم.
 * الحدث يُدرج قبل الإرسال ويُرفض الطلب إن تجاوز العدد الحد (العدّ ذرّي على مستوى الجدول). */
export const up = (pgm) => {
  pgm.createTable("confirm_code_events", {
    id: "id",
    company_id: { type: "uuid", notNull: true, references: "companies" },
    email: { type: "text", notNull: true },
    ip: { type: "text", notNull: true },
    sent_at: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
  pgm.sql(`
    CREATE INDEX confirm_code_events_email_window_idx
      ON confirm_code_events (company_id, email, sent_at DESC)
  `);
  pgm.sql(`
    CREATE INDEX confirm_code_events_ip_window_idx
      ON confirm_code_events (ip, sent_at DESC)
  `);
};

export const down = (pgm) => {
  pgm.dropTable("confirm_code_events");
};
