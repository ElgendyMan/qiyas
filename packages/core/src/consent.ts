/** نص الموافقة الصريحة قبل بدء الاختبار (US-R2): يُعدد ما يُسجَّل أثناء الجلسة، ويُحفظ نصه ووقت قبوله مع المحاولة (9.4). */
export const CONSENT_TEXT: Record<"ar" | "en", string> = {
  ar: "أوافق على بدء الاختبار الآن، وأفهم الآتي: مغادرة صفحة الاختبار أو الانتقال إلى تبويب آخر تُسجَّل وتُعدّ ويُظهرها التقرير لفريق الشركة. والوقت يُحسب من ساعة الخادم لا من جهازي؛ وعند انتهاء المدة تُغلق المحاولة تلقائيًا بما أُجيب عليه. وتُحفظ إجاباتي تلقائيًا أثناء التقدم.",
  en: "I agree to start the test now, and I understand the following: leaving the test page or switching to another tab is recorded, counted and shown to the company's team in the report. Time is measured from the server clock, not my device; when the time ends the attempt closes automatically with what has been answered. My answers are saved automatically as I go.",
};
