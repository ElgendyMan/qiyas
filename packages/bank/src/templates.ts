/**
 * قوالب الوظائف الثلاثة (US-C5) — بيانات إصدارية تشير إلى مفاتيح ثابتة في البنك.
 * القالب ليس سطرًا في قاعدة البيانات: تعديل القالب = تعديل إصدار من المستودع، والاختبارات المنشورة لا تتأثر (لقطات).
 */

import type { JobTemplate, JobTemplateId, JobTemplateSummary, QuestionSectionName, SpecialityName } from "@qiyas/contracts";
import { sectionCounts } from "@qiyas/core";
import type { BankQuestion } from "./define.js";

export interface TemplateTexts {
  title_ar: string;
  title_en: string;
  job_role_ar: string;
  job_role_en: string;
  description_ar: string;
  description_en: string;
}

/** قواعد موحدة للقوالب: 35 دقيقة لـ 20 سؤالًا = 105 ثانية للسؤال (فوق حد 45)، محاولة واحدة، نجاح 60%. */
export const TEMPLATE_DURATION_MIN = 35;
export const TEMPLATE_ATTEMPTS = 1;
export const TEMPLATE_PASS_PCT = 60;

/** التوزيع نفسه في التخصصات الثلاثة: منطق 4، لغة 3، تقني 8، سلوك 5 = 20 سؤالًا؛ 30 نقطة. */
const SHARED_QUESTIONS: { key: string; points: number }[] = [
  { key: "log-01", points: 1 },
  { key: "log-03", points: 1 },
  { key: "log-06", points: 1 },
  { key: "log-08", points: 1 },
  { key: "lang-01", points: 1 },
  { key: "lang-03", points: 1 },
  { key: "lang-08", points: 3 },
  { key: "tech-01", points: 1 },
  { key: "tech-02", points: 1 },
  { key: "tech-03", points: 1 },
  { key: "tech-04", points: 1 },
  { key: "tech-11", points: 1 },
  { key: "tech-12", points: 1 },
  { key: "tech-15", points: 2 },
  { key: "tech-18", points: 3 },
  { key: "beh-01", points: 2 },
  { key: "beh-02", points: 2 },
  { key: "beh-03", points: 2 },
  { key: "beh-07", points: 1 },
  { key: "beh-08", points: 3 },
];

function template(id: JobTemplateId, speciality: SpecialityName, texts: TemplateTexts): JobTemplate {
  return {
    id,
    speciality,
    ...texts,
    duration_min: TEMPLATE_DURATION_MIN,
    attempts_allowed: TEMPLATE_ATTEMPTS,
    pass_threshold_pct: TEMPLATE_PASS_PCT,
    shuffle: true,
    questions: SHARED_QUESTIONS.map((item) => ({ key: `${speciality}:${item.key}`, points: item.points })),
  };
}

export const JOB_TEMPLATES: JobTemplate[] = [
  template("frontend", "frontend", {
    title_ar: "اختبار مطوّر واجهات أمامية",
    title_en: "Front-End Developer Test",
    job_role_ar: "مطوّر واجهات أمامية",
    job_role_en: "Front-End Developer",
    description_ar:
      "تقييم شامل لمطوّر الواجهات الأمامية: أساسيات HTML وCSS وJavaScript وReact، سيناريوهات عمل شائعة كإصلاح زر لا يستجيب للوحة المفاتيح وتحسين أداء مربع البحث، تحقق منطقي، وقدرة على التواصل الكتابي.",
    description_en:
      "A full assessment for a front-end developer: HTML, CSS, JavaScript and React basics, common work scenarios such as a keyboard-unfriendly button and a slow search box, logical reasoning and written communication.",
  }),
  template("support", "support", {
    title_ar: "اختبار موظف دعم فني",
    title_en: "Support Agent Test",
    job_role_ar: "موظف دعم فني",
    job_role_en: "Support Agent",
    description_ar:
      "تقييم لموظف الدعم: أساسيات إدارة التذاكر واتفاقيات مستوى الخدمة، سيناريوهات مع عملاء غاضبين أو طلبات خارج السياسة، حسابات أولويات ومتوسطات بسيطة، وصياغة ردود مهنية وواضحة.",
    description_en:
      "An assessment for a support agent: ticketing and SLA basics, scenarios with angry customers or out-of-policy requests, simple priority and average calculations, and clear professional reply writing.",
  }),
  template("sales", "sales", {
    title_ar: "اختبار موظف مبيعات",
    title_en: "Sales Representative Test",
    job_role_ar: "موظف مبيعات",
    job_role_en: "Sales Representative",
    description_ar:
      "تقييم لموظف المبيعات: مصطلحات CRM وخط المبيعات، حسابات العمولات ومعدلات التحويل والقيمة المتوقعة، سيناريوهات التعامل مع اعتراض السعر وطلبات الميزات غير المتاحة، وصياغة رسائل واضحة ومقنعة.",
    description_en:
      "An assessment for a sales rep: CRM and pipeline terms, commission, conversion and expected-value math, scenarios such as price objections and requests for unavailable features, and clear persuasive messaging.",
  }),
];

/** ملخص القالب كما تعرضه القائمة: الوصف والمدة وعدد الأسئلة وتوزيعها على الأقسام وإجمالي النقاط. */
export function templateSummary(tpl: JobTemplate, byKey: ReadonlyMap<string, BankQuestion>): JobTemplateSummary {
  const { questions, ...rest } = tpl;
  const sections = questions.map((item) => byKey.get(item.key)?.shape.section ?? ("technical" as QuestionSectionName));
  return {
    ...rest,
    question_count: questions.length,
    total_points: questions.reduce((sum, item) => sum + item.points, 0),
    sections: sectionCounts(sections).filter((item) => item.count > 0),
  };
}
