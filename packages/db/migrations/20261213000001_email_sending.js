/** هجرة مستقلة (لا تستخدم القيمة في نفس معاملتها): إضافة حالة sending لبريد قيد الإرسال.
 * الطابور يحجز الصف بـsending في معاملة قصيرة، ويرسل خارجها، ثم يثبت sent/failed — فتُسترجع الصفوف العالقة بعد مهلة. */
export const up = (pgm) => {
  pgm.sql("ALTER TYPE email_status ADD VALUE IF NOT EXISTS 'sending'");
};

export const down = () => {
  // قيم enum لا تُحذف في PostgreSQL — التعني إعادة بناء النوع؛ نتركها موثقة هنا
  // ولا ننفذ down فعليًا لتجنب إعادة بناء النوع على بيانات حية.
};
