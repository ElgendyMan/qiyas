/** تعريف الوظائف (التخصصات): أسماء السياق لكل وظيفة (تُحقن في قوالب الحساب والمواقف والمقالات)، وجدول المعرفة
 *  الذي تُسحب منه أسئلتها التقنية، وقوالب المواقف السلوكية (16) والمقالات (8) المشتركة مع سياق الوظيفة.
 *  المستوى: مبتدئ. القوالب بالعربية المعيارية والإنجليزية، والمواقف تعكس ممارسات مهنية عامة (توثيق، تصعيد،
 *  شفافية، احترام السياسات) تصلح لكل الوظائف مع تغير السياق. */

import type { EssayItem, GenItem, MCItem, Pair, RoleNouns } from "./families.js";
import { shuffledMC, WRITING_RUBRIC } from "./families.js";
import type { FactTable } from "./tables.js";
import * as T from "./tables.js";

export interface RoleDef {
  nouns: RoleNouns;
  table: FactTable;
}

const role = (items: Pair, single: Pair, state: Pair, actor: Pair, system: Pair, table: FactTable): RoleDef => ({ nouns: { items, single, state, actor, system }, table });

export const ROLES: Record<string, RoleDef> = {
  frontend: role(["واجهات", "screens"], ["واجهة", "screen"], ["أُنجزت", "completed"], ["مطوّرًا", "developer"], ["التطبيق", "the app"], T.PROGRAMMING_TABLE),
  support: role(["تذاكر الدعم", "support tickets"], ["تذكرة", "ticket"], ["أُغلقت", "closed"], ["موظف دعم", "support agent"], ["نظام التذاكر", "the ticketing system"], T.IT_TABLE),
  sales: role(["صفقات", "deals"], ["صفقة", "deal"], ["أُبرمت", "closed"], ["مندوبًا", "rep"], ["نظام البيعات", "the sales system"], T.WORKPLACE_TABLE),
  general: role(["مهام", "tasks"], ["مهمة", "task"], ["أُنجزت", "completed"], ["موظفًا", "employee"], ["النظام", "the system"], T.WORKPLACE_TABLE),
  it_support: role(["أجهزة", "devices"], ["جهازًا", "device"], ["أُصلحت", "fixed"], ["فنيًا", "technician"], ["نظام الدعم", "the support system"], T.IT_TABLE),
  network: role(["مبدلات", "switches"], ["مبدلًا", "switch"], ["أُعاد ضبطها", "reconfigured"], ["مهندس شبكات", "network engineer"], ["الشبكة", "the network"], T.NETWORK_TABLE),
  soc: role(["تنبيهات", "alerts"], ["تنبيهًا", "alert"], ["أُغلقت", "closed"], ["محللًا", "analyst"], ["منصة العمليات", "the SOC platform"], T.SECURITY_TABLE),
  sysadmin: role(["خوادم", "servers"], ["خادمًا", "server"], ["أُعيد ضبطها", "reconfigured"], ["مسؤول أنظمة", "sysadmin"], ["البنية التحتية", "the infrastructure"], T.NETWORK_TABLE),
  network_security: role(["قواعد جدار الحماية", "firewall rules"], ["قاعدة", "rule"], ["حُدثت", "updated"], ["مهندس أمن", "security engineer"], ["جدار الحماية", "the firewall"], T.SECURITY_TABLE),
  pentest: role(["أنظمة مختبرة", "tested systems"], ["نظامًا", "system"], ["فُحصت", "tested"], ["مختبر اختراق", "pentester"], ["بيئة الاختبار", "the test environment"], T.SECURITY_TABLE),
  backend: role(["واجهات برمجية", "APIs"], ["واجهة", "API"], ["نُشرت", "deployed"], ["مطوّر خلفية", "backend developer"], ["الخادم", "the server"], T.PROGRAMMING_TABLE),
  qa_manual: role(["حالات اختبار", "test cases"], ["حالة", "case"], ["نُفذت", "executed"], ["مختبرًا", "tester"], ["النسخة", "the release"], T.QA_TABLE),
  qa_automation: role(["اختبارات آلية", "automated tests"], ["اختبارًا", "test"], ["أُتمتت", "automated"], ["مهندم اختبارات", "test engineer"], ["خط الاختبار", "the test pipeline"], T.QA_TABLE),
  devops: role(["خطوط نشر", "pipelines"], ["خطًا", "pipeline"], ["نُشرت", "deployed"], ["مهندس DevOps", "DevOps engineer"], ["خط التسليم", "the delivery pipeline"], T.DEVOPS_TABLE),
  fullstack: role(["ميزات", "features"], ["ميزة", "feature"], ["أُطلقت", "shipped"], ["مطوّر Full-Stack", "full-stack developer"], ["المنصة", "the platform"], T.PROGRAMMING_TABLE),
  android: role(["شاشات التطبيق", "app screens"], ["شاشة", "screen"], ["أُصدرت", "released"], ["مطوّر أندرويد", "Android developer"], ["تطبيق أندرويد", "the Android app"], T.MOBILE_TABLE),
  ios: role(["شاشات التطبيق", "app screens"], ["شاشة", "screen"], ["أُصدرت", "released"], ["مطوّر iOS", "iOS developer"], ["تطبيق iOS", "the iOS app"], T.MOBILE_TABLE),
  cloud: role(["موارد سحابية", "cloud resources"], ["موردًا", "resource"], ["نُشرت", "provisioned"], ["مهندس سحابة", "cloud engineer"], ["الحساب السحابي", "the cloud account"], T.DEVOPS_TABLE),
  embedded: role(["لوحات مدمجة", "boards"], ["لوحة", "board"], ["بُرمدجت", "flashed"], ["مهندس أنظمة مدمجة", "embedded engineer"], ["الجهاز المدمج", "the embedded device"], T.EMBEDDED_TABLE),
  data_analyst: role(["تقارير تحليلية", "analyses"], ["تقريرًا", "report"], ["أُنجزت", "completed"], ["محلل بيانات", "data analyst"], ["مستودع البيانات", "the data warehouse"], T.DATA_TABLE),
  data_engineer: role(["خطوط بيانات", "data pipelines"], ["خطًا", "pipeline"], ["شُغلت", "run"], ["مهندس بيانات", "data engineer"], ["منصة البيانات", "the data platform"], T.DATA_TABLE),
  ml: role(["نماذج", "models"], ["نموذجًا", "model"], ["دُربت", "trained"], ["مهندس تعلّم آلي", "ML engineer"], ["منصة النماذج", "the ML platform"], T.ML_TABLE),
  bi: role(["لوحات معلومات", "dashboards"], ["لوحة", "dashboard"], ["حُدثت", "refreshed"], ["محلل BI", "BI analyst"], ["أداة التقارير", "the reporting tool"], T.DATA_TABLE),
  accounting: role(["قيود محاسبية", "journal entries"], ["قيدًا", "entry"], ["سُجلت", "recorded"], ["محاسبًا", "accountant"], ["النظام المالي", "the finance system"], T.ACCOUNTING_TABLE),
  hr: role(["طلبات توظيف", "hiring requests"], ["طلبًا", "request"], ["عولجت", "processed"], ["أخصائي موارد بشرية", "HR specialist"], ["نظام الموارد البشرية", "the HR system"], T.HR_TABLE),
  ux: role(["شاشات التصميم", "design screens"], ["شاشة", "screen"], ["صُممت", "designed"], ["مصمم تجربة", "UX designer"], ["النموذج الأولي", "the prototype"], T.PRODUCT_TABLE),
  product_manager: role(["ميزات المنتج", "product features"], ["ميزة", "feature"], ["أُطلقت", "shipped"], ["مدير منتج", "product manager"], ["المنتج", "the product"], T.PRODUCT_TABLE),
  business_analyst: role(["متطلبات", "requirements"], ["متطلبًا", "requirement"], ["وُثقت", "documented"], ["محلل أعمال", "business analyst"], ["النظام المستهدف", "the target system"], T.PRODUCT_TABLE),
  technical_writing: role(["مستندات", "documents"], ["مستندًا", "document"], ["نُشرت", "published"], ["كاتبًا تقنيًا", "technical writer"], ["بوابة الوثائق", "the docs portal"], T.PRODUCT_TABLE),
  reasoning: role(["مسائل منطقية", "logic problems"], ["مسألة", "problem"], ["حُلت", "solved"], ["متدربًا", "trainee"], ["الاختبار", "the test"], T.WORKPLACE_TABLE),
  numerical: role(["مسائل حسابية", "numerical problems"], ["مسألة", "problem"], ["حُلت", "solved"], ["متدربًا", "trainee"], ["الاختبار", "the test"], T.WORKPLACE_TABLE),
  arabic_work: role(["نصوص", "texts"], ["نصًا", "text"], ["صُححت", "edited"], ["كاتبًا", "writer"], ["النص", "the document"], T.ARABIC_TABLE),
  english_work: role(["رسائل", "emails"], ["رسالة", "email"], ["صُححت", "edited"], ["كاتبًا", "writer"], ["الرسالة", "the email"], T.ENGLISH_TABLE),
  leadership: role(["أعضاء الفريق", "team members"], ["عضوًا", "member"], ["أُنجزت", "completed"], ["قائد فريق", "team lead"], ["الفريق", "the team"], T.MANAGEMENT_TABLE),
  projects: role(["مهام مشروع", "project tasks"], ["مهمة", "task"], ["أُنجزت", "completed"], ["مدير مشروع", "project manager"], ["المشروع", "the project"], T.MANAGEMENT_TABLE),
  operations: role(["عمليات", "operations"], ["عملية", "operation"], ["نُفذت", "executed"], ["مسؤول عمليات", "operations manager"], ["العمليات", "operations"], T.MANAGEMENT_TABLE),
  retail_management: role(["فروعًا", "branches"], ["فرعًا", "branch"], ["افتُتحت", "opened"], ["مدير فرع", "branch manager"], ["الفرع", "the branch"], T.MANAGEMENT_TABLE),
  logistics: role(["شحنات", "shipments"], ["شحنة", "shipment"], ["شُحنت", "shipped"], ["مسؤول لوجستيات", "logistics coordinator"], ["سلسلة الإمداد", "the supply chain"], T.MANAGEMENT_TABLE),
};

/** قوالب المواقف السلوكية (16): الموضع الصحيح 0 قبل الخلط؛ {a} موظف، {s} نظام، {i} عناصر. */
const SCENE_VARIANTS: Pair[] = [
  ["", ""],
  ["في اليوم الأول من عملك ", "On your first day "],
  ["أثناء غياب مديرك المباشر ", "While your direct manager is away "],
  ["في أسبيع مزدحم بالأعمال ", "During a busy week "],
  ["بعد تغيير كبير في الإجراءات ", "After a major procedural change "],
];
const ESSAY_AUDIENCES: Pair[] = [
  ["", ""],
  ["لمديرك المباشر ", "to your direct manager "],
  ["لفريق العمليات ", "to the operations team "],
  ["لعميل مهم ", "to a key customer "],
  ["لفريق الدعم الفني ", "to the support team "],
];

export function scenarioItems(r: () => number, n: RoleNouns): GenItem[] {
  const a = n.actor[0];
  const aEn = n.actor[1];
  const s = n.system[0];
  const sEn = n.system[1];
  const i = n.items[0];
  const iEn = n.items[1];
  const templates: (Omit<MCItem, "correct" | "options" | "why"> & { options: Pair[]; why: Pair[] })[] = [
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "process",
      title: [`مديرك يطلب تجاوز الإجراء المتبع في ${s} «لتسريع العمل». ما التصرف المهني؟`, `Your manager asks you to skip the approved procedure on ${sEn} to speed things up. What is the professional response?`],
      options: [["التنفيذ فورًا لأنه المدير", "Comply immediately because they are the manager"], ["شرح المخاطر واقتراح بديل ملتزم بالأجراؤ", "Explain the risk and propose a compliant alternative"], ["تجاهل الطلب تمامًا", "Ignore the request entirely"], ["تعطيل الضوابط المؤقتة", "Disable the controls temporarily"]],
      why: [["السرعة لا تبرر تجاوز إجراء يحمي العمل", "Speed does not justify skipping a safeguard"], ["الشرح مع البديل يحقق الهدف بأمان", "Explaining with an alternative meets the goal safely"], ["التجاهل يهمل الطلب", "Ignoring neglects the request"], ["تعطيل الحماية خطر كبير", "Disabling protection is a major risk"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "security",
      title: [`زميل يطلب بيانات ${i} لا يملك صلاحيتها «لإنهاء الأمر سريعًا». ما الرد الصحيح؟`, `A colleague asks for ${iEn} data they are not authorised to see to finish quickly. What is the right reply?`],
      options: [["مشاركة البيانات لإنهاء الموضوع", "Share the data to end the matter"], ["الرفض بأدب مع توجيهه للقناة المعتمدة", "Refuse politely and point to the approved channel"], ["نشرها في قناة الفريق", "Post them in the team channel"], ["إعطاؤه كلمة مرورك", "Give him your password"]],
      why: [["المشاركة غير المصرح بها تسريب", "Unauthorised sharing is a leak"], ["السياسة تحدد من يصل إلى ماذا", "Policy decides who reaches what"], ["النشر يوسع التسريب", "Posting widens the leak"], ["كلمة المرور لا تُشارك أبدًا", "Passwords are never shared"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "integrity",
      title: [`اكتشفت أن تعديلك بالأمس تسبّب في خلل في ${s}. ما التصرف الصحيح؟`, `You discover that yesterday's change of yours caused a fault in ${sEn}. What should you do?`],
      options: [["إخفاء السبب", "Hide the cause"], ["إلقاء اللوم على زميل", "Blame a colleague"], ["الإبلاغ الفوري وإصلاح ما يمكن وتوثيق الحادث", "Report immediately, fix what you can and document the incident"], ["حذف سجل التغيير", "Delete the change log"]],
      why: [["الإخفاء يطيل الضرر", "Hiding prolongs the harm"], ["اللوم يضلل التحقيق", "Blaming misleads the investigation"], ["الشفافية والإصلاح والتوثيق يعالجان السبب", "Transparency, repair and documentation address the cause"], ["حذف السجل تدمير للأدلة", "Deleting the log destroys evidence"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 1, topic: "handover",
      title: [`نهاية وردية وعمل مفتوح على ${s}. ما أهم ما في التسليم؟`, `Your shift ends with open work on ${sEn}. What matters most in the handover?`],
      options: [["عدد المهام التي أنجزتها", "The number of tasks you completed"], ["ملخص الحالة وما تبقى والخطوة التالية والمالك", "A summary of state, open items, next step and owner"], ["رأيك في الفريق", "Your opinion of the team"], ["لا شيء، سيكتشفه من يأتي", "Nothing, the next person will find out"]],
      why: [["العدد مؤشر شغل لا حالة", "A count is a workload figure, not a state"], ["التسليم المكتوب يحمي الاستمرارية", "A written handover protects continuity"], ["الرأي ليس معلومة تشغيلية", "Opinion is not operational information"], ["الصمت يضيع وقت من يأتي", "Silence wastes the next person's time"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 3, topic: "escalation",
      title: [`تنبيه خطير غير مؤكد على ${s} في وقت متأخر، والمسؤول المباشر لا يرد. ما التصرف؟`, `A serious but unconfirmed alert on ${sEn} late at night, and your direct lead is not answering. What do you do?`],
      options: [["الانتظار حتى الصباح", "Wait until morning"], ["التصعيد للمستوى التالي مع احتواء قابل للرجوع وتسجيل كل خطوة", "Escalate to the next level with reversible containment and log every step"], ["احتواء كامل منفرد بلا إبلاغ", "Full containment alone without informing anyone"], ["إغلاق التنبيه حتى يتأكد", "Close the alert until it is confirmed"]],
      why: [["الانتظار يمنح المشكلة وقتًا", "Waiting gives the problem time"], ["التصعيد مع الاحتواء القابل للرجوع يوازن السرعة والمسؤولية", "Escalation with reversible containment balances speed and responsibility"], ["الانفراد يمنع التنسيق", "Acting alone prevents coordination"], ["الإغلاق بلا تحقق خطر مباشر", "Closing without verification is a direct risk"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "metrics",
      title: [`مدير يطلب إغلاق ${i} كمنجزة قبل التحقق لتحسين المؤشرات. ما التصرف؟`, `A manager asks you to mark ${iEn} as done before verification to improve metrics. What do you do?`],
      options: [["التنفيذ لأن المؤشر مهم", "Comply because the metric matters"], ["شرح المخاطر واقتراح حالة صادقة وتقرير شفاف عن التراكم", "Explain the risk and propose an honest status and a transparent backlog report"], ["إغلاقها بأسباب غير حقيقية", "Close them with made-up reasons"], ["تجاهل الطلب كليًا", "Ignore the request entirely"]],
      why: [["تحسين المؤشر على حساب الدقة يضر العمل", "Improving the metric at the cost of accuracy harms the work"], ["الشفافية تحفظ الثقة وتعالج التراكم", "Transparency keeps trust and addresses the backlog"], ["الأسباب غير الحقيقية تلوث السجلات", "Made-up reasons pollute records"], ["التجاهل يحول الطلب إلى خلاف", "Ignoring turns the request into a conflict"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "change",
      title: [`يُطلب منك تعديل على ${s} في وقت الذروة. ما التصرف؟`, `You are asked to change ${sEn} at peak time. What do you do?`],
      options: [["التنفيذ فورًا", "Do it immediately"], ["اقتراح نافذة صيانة مع خطة رجوع", "Propose a maintenance window with a rollback plan"], ["الرفض المطلق", "Refuse outright"], ["التنفيذ دون إبلاغ", "Do it without informing anyone"]],
      why: [["الذروة أسوأ وقت لمخاطرة", "Peak time is the worst time for a risk"], ["النافذة وخطة الرجوع تحميان الخدمة", "A window and a rollback plan protect the service"], ["الرفض المطلق يوقف العمل", "Outright refusal stops work"], ["التنفيذ بصمت يمنع الدعم عند الفشل", "Silent changes prevent support on failure"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 1, topic: "communication",
      title: [`انقطاع في ${s} أثّر على ${a}ين كثرين. ما الشكل الصحيح للتحديث؟`, `An outage of ${sEn} affected many ${aEn}s. What should an update look like?`],
      options: [["«في مشكلة ونعمل عليها»", "\"There is a problem and we are working on it\""], ["الوقت والنطاق والأثر والإجراء وموعد التحديث القادم", "Time, scope, impact, action taken and the next update time"], ["الصمت حتى الحل", "Silence until it is solved"], ["«انتهى الأمر تمامًا» قبل التأكد", "\"It is completely over\" before confirming"]],
      why: [["العمومية لا تساعد على القرار", "Vagueness does not help decisions"], ["الحقائق والموعد تبني الثقة", "Facts and a time build trust"], ["الصمت يولّد التكهنات", "Silence breeds speculation"], ["إعلان النهاية مبكرًا يضر الثقة", "Declaring the end early damages trust"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 3, topic: "integrity",
      title: [`أغمقت ${i} بالأمس كمعالجة، واليوم تبيّن أن القرار كان خطأً وتفاقم الأثر. ما التصرف؟`, `You closed ${iEn} yesterday as handled; today the decision proves wrong and the impact has grown. What do you do?`],
      options: [["إخفاء الخطأ", "Hide the mistake"], ["إلقاء اللوم على القاعدة", "Blame the rule"], ["الإبلاغ الفوري والمساعدة في الاحتواء وتصحيح السجل", "Report immediately, help contain and correct the record"], ["حذف سجل الإغلاق", "Delete the closure record"]],
      why: [["الإخفاء يطيل الضرر", "Hiding prolongs the harm"], ["اللوم لا يحتوي الأثر", "Blame does not contain the impact"], ["الشفافية الفورية تحد الضرر", "Immediate transparency limits the harm"], ["الحذف تدمير للأدلة", "Deletion destroys evidence"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "collaboration",
      title: [`قاعدة زميلك على ${s} تُنتج ضجيجًا يصرف الفريق عن العمل الجاد. ما الأنسب؟`, `A colleague's rule on ${sEn} produces noise that distracts the team. What is best?`],
      options: [["الشكوى لمديره مباشرة", "Complain to their manager directly"], ["جمع أمثلة وقياس النسبة واقتراح تعديل معه", "Gather examples, measure the ratio and propose a change with them"], ["كتم تنبيهاته من عندك", "Mute their alerts yourself"], ["التجاهل", "Ignore it"]],
      why: [["الشكوى قبل المحاولة تضر الفريق", "Complaining before trying harms the team"], ["البيانات والتعاون يحلان الضجيج", "Data and collaboration solve the noise"], ["الكتم يخفي تغطية", "Muting hides coverage"], ["التجاهل يراكم الإجهاد", "Ignoring accumulates fatigue"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "process",
      title: [`المنهجية المكتوبة لحالة على ${s} لا تناسب ما تراه فعلًا. ما التصرف؟`, `The written runbook for a case on ${sEn} does not fit what you actually see. What do you do?`],
      options: [["تطبيقها حرفيًا رغم عدم الملاءمة", "Apply it literally despite the mismatch"], ["تجاهل الحادث", "Ignore the incident"], ["توثيق الانحراف والتصعيد واقتراح تحديث المنهجية", "Document the deviation, escalate and propose a runbook update"], ["حذف المنهجية", "Delete the runbook"]],
      why: [["التطبيق غير المناسب قد يضر", "A mismatched application may cause harm"], ["التجاهل خطر", "Ignoring is dangerous"], ["التوثيق والتحديث يحسّنان النظام", "Documenting and updating improve the system"], ["الحذف يفقد المعرفة", "Deletion loses knowledge"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "confidentiality",
      title: [`زميل من فريق آخر يسألك عن تفاصيل حادث على ${s} لم يُعلن بعد. ما التصرف؟`, `A colleague from another team asks for details of an unannounced incident on ${sEn}. What do you do?`],
      options: [["مشاركة كل التفاصيل", "Share every detail"], ["نشرها في قناة عامة", "Post them in a public channel"], ["الالتزام بسياسة الإفصاح وتوجيهه للقناة الرسمية", "Follow the disclosure policy and direct them to the official channel"], ["اختراع تفاصيل", "Invent details"]],
      why: [["المشاركة غير المصرح بها تسريب", "Unauthorised sharing is a leak"], ["النشر تسريب أوسع", "Posting is a wider leak"], ["السياسة تحدد من يعرف ماذا ومتى", "Policy decides who knows what and when"], ["الاختراع أسوأ", "Inventing is worse"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 1, topic: "documentation",
      title: [`أصلحت عطلًا في ${s} ووجدت سببه غير موثق في أي مكان. ما التصرف الصحيح؟`, `You fixed a fault on ${sEn} and found its cause documented nowhere. What should you do?`],
      options: [["تركه كما هو", "Leave it as is"], ["توثيق السبب والحل في السجل", "Document the cause and fix in the record"], ["حذف الأدلة", "Delete the evidence"], ["لوم زميل سابق", "Blame a former colleague"]],
      why: [["الترك يضيع المعرفة", "Leaving it loses the knowledge"], ["التوثيق يمنع تكرار البحث", "Documentation prevents repeated investigation"], ["الحذف مخالفة", "Deletion is a violation"], ["اللوم لا يحل شيئًا", "Blame solves nothing"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 2, topic: "vendor",
      title: [`مزود ${s} يقول إن المشكلة في إعداداتك، وعندك سجلات تثبت أن الفقد بعد نقطة التسليم. ما الصح؟`, `The ${sEn} provider says the problem is your configuration, while your logs prove the loss is beyond the handover point. What is right?`],
      options: [["تغيير إعداداتك بلا دليل", "Change your settings without evidence"], ["إغلاق التذكرة والمضي", "Close the ticket and move on"], ["إرسال الأدلة وطلب فحص المسار والتصعيد عند عدم الاستجابة", "Send the evidence, request a path check and escalate if there is no response"], ["الشكوى على وسائل التواصل", "Complain on social media"]],
      why: [["التغيير بلا دليل يمحو الأثر", "Changing without evidence erases the trail"], ["الإغلاق يضيع حق المتابعة", "Closing loses the right to follow up"], ["الأدلة الموثقة تحدد المسؤولية وتحرك المزود", "Documented evidence assigns responsibility and moves the provider"], ["الشكوى العامة لا تحل مشكلة فنية", "Public complaints do not solve technical problems"]],
    },
    {
      kind: "mc", section: "behavioral", type: "work_scenario", difficulty: 1, topic: "communication",
      title: [`في اجتماع عن ${s} سُئلت عن سبب المشكلة ولست متأكدًا. ما الأنسب؟`, `In a meeting about ${sEn} you are asked for the cause and you are not sure. What is best?`],
      options: [["قول سبب محتمل كأنه مؤكد", "State a likely cause as certain"], ["قول ما تعرفه وما لسه غير مؤكد والخطوة الجاية ووقت التحديث", "State what you know, what is still uncertain, the next step and the update time"], ["قول «لا أعرف» والصمت", "Say I don't know and stay silent"], ["تحويل السؤال لزميل بلا معلومة", "Pass the question to a colleague without information"]],
      why: [["اليقين الكاذب يوجّه الفريق خطأً", "False certainty misdirects the team"], ["فصل المعلوم عن المؤكد مع خطة يبني الثقة", "Separating known from uncertain with a plan builds trust"], ["الصمت يترك فراغًا", "Silence leaves a gap"], ["التحويل بلا سياق لا يساعد", "Passing without context does not help"]],
    },
  ];
  const out: GenItem[] = [];
  for (const variant of SCENE_VARIANTS) {
    for (const item of templates) out.push(shuffledMC({ ...item, title: [`${variant[0]}${item.title[0]}`, `${variant[1]}${item.title[1]}`], correct: 0 }, r));
  }
  return out;
}

/** قوالب المقالات (8): العنوان والإجابة النموذجية بسياق الوظيفة، والمعايير مشتركة. */
export function essayItems(_r: () => number, n: RoleNouns): EssayItem[] {
  const s = n.system[0];
  const sEn = n.system[1];
  const i = n.items[0];
  const iEn = n.items[1];
  const a = n.actor[0];
  const aEn = n.actor[1];
  const templates: { difficulty: 1 | 2 | 3; topic: string; title: Pair; model: Pair }[] = [
    { difficulty: 1, topic: "maintenance-notice", title: [`اكتب إشعار صيانة من جملتين عن ${s} يذكر الموعد والمدة والأثر.`, `Write a two-sentence maintenance notice for ${sEn} stating time, duration and impact.`], model: [`ستُجرى صيانة على ${s} يوم الخميس من 02:00 إلى 02:10 بتوقيت القاهرة. سيُقطع الخدمة عشر دقائق ثم تعود تلقائيًا.`, `Maintenance on ${sEn} will take place on Thursday from 02:00 to 02:10 Cairo time. The service will be interrupted for ten minutes and will return automatically.`] },
    { difficulty: 1, topic: "delay-reply", title: [`اكتب ردًا قصيرًا لـ${a} يوضح أن طلبه يحتاج وقتًا أطول دون وعد كاذب.`, `Write a short reply to a ${aEn} explaining that their request needs more time without a false promise.`], model: [`شكرًا لتواصلك؛ نحتاج وقتًا إضافيًا لمراجعة الطلب وسنعود إليك فور اكتمال المراجعة.`, `Thank you for reaching out; we need more time to review the request and will get back to you as soon as the review is complete.`] },
    { difficulty: 2, topic: "incident-update", title: [`اكتب تحديثًا من 3–4 جمل لـ${a}ين عن انقطاع في ${s} والوقت المتوقع للعودة.`, `Write a 3–4 sentence update for ${aEn}s about an outage of ${sEn} and the expected recovery.`], model: [`${s} متوقف منذ 09:20 ونعمل على إعادته. السبب المرجح عطل في وصلة خارجية. نتوقع عودة الخدمة خلال ساعة وسنعلمكم فور عودتها.`, `${sEn} has been down since 09:20 and we are working to restore it. The likely cause is an external link fault. We expect service back within an hour and will notify you as soon as it returns.`] },
    { difficulty: 3, topic: "lessons-learned", title: [`اكتب ملخص دروس مستفادة من 4–6 جمل لمدير عن حادث في ${s}: ما حدث والسبب وما سيتغير.`, `Write a 4–6 sentence lessons-learned summary for a manager about an incident on ${sEn}: what happened, the cause and what will change.`], model: [`توقف ${s} يوم الثلاثاء من 11:20 إلى 11:45 بسبب خطأ في تغيير روتيني. رجعنا التغيير فورًا وعادت الخدمة. وثقنا الحادث في السجل. سنعتمد مراجعة ثانية إلزامية لكل تغيير قبل تطبيقه.`, `${sEn} was down on Tuesday from 11:20 to 11:45 due to an error in a routine change. We rolled back the change and service returned. The incident is documented. We will require a mandatory second review for every change before it is applied.`] },
    { difficulty: 2, topic: "escalation", title: [`اكتب رسالة تصعيد من جملتين لفريق المستوى الثاني عن حالة على ${s} مع الإجراء المطلوب.`, `Write a two-sentence escalation to the second-level team about a case on ${sEn} with the action you need.`], model: [`أصعد الحالة على ${s}: نشاط غير معتاد منذ 09:41 مع جمع الأدلة في التذكرة INC-4412. المطلوب مراجعة الأدلة وتحديد ما إذا كان الحساب مخترقًا.`, `Escalating the case on ${sEn}: unusual activity since 09:41 with evidence collected in ticket INC-4412. Please review the evidence and determine whether the account is compromised.`] },
    { difficulty: 1, topic: "handover", title: [`اكتب ملاحظة تسليم مناوبة من 2–3 جمل عن ${i} مفتوح.`, `Write a 2–3 sentence shift handover note about an open ${iEn} item.`], model: [`الحالة على ${s} ما زالت مفتوحة بعد أول إجراء احتواء. المطلوب مراجعة السجلات عند بداية المناوبة التالية. إذا تكرر النشاط تُصعّد فورًا.`, `The case on ${sEn} remains open after initial containment. Please review the logs at the start of the next shift. If the activity recurs, escalate immediately.`] },
    { difficulty: 2, topic: "status-to-manager", title: [`اكتب تحديث حالة من 3 جمل لمديرك عن تقدم معالجة ${i}.`, `Write a 3-sentence status update for your manager on progress handling ${iEn}.`], model: [`عولجنا 60% من ${i} حتى الآن دون مشكلات. النسبة المتبقية مقررة غدًا صباحًا. أي تغيير في الجدول سيُبلَّغ فورًا.`, `We have handled 60% of the ${iEn} so far without issues. The remainder is scheduled for tomorrow morning. Any schedule change will be reported immediately.`] },
    { difficulty: 2, topic: "info-request", title: [`اكتب طلب معلومات من جملتين لفريق آخر لتوضيح أثر تغيير على ${s}.`, `Write a two-sentence information request to another team about the impact of a change on ${sEn}.`], model: [`نرغب في معرفة ما إذا كان التغيير المقرر على ${s} يؤثر على تكاملاتكم يوم الأحد. أرسل لنا أي قيود قبل الخميس لضمان نافذة آمنة.`, `We would like to know whether the planned change on ${sEn} affects your integrations on Sunday. Please send any constraints by Thursday to ensure a safe window.`] },
  ];
  const out: EssayItem[] = [];
  for (const audience of ESSAY_AUDIENCES) {
    for (const item of templates) out.push({ kind: "essay", ...item, title: [`${item.title[0].replace("اكتب", `اكتب ${audience[0]}`)}`, `${item.title[1].replace("Write", `Write ${audience[1]}`)}`], rubric: WRITING_RUBRIC });
  }
  return out;
}

