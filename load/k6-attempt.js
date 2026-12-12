import http from "k6/http";
import { check, fail, sleep } from "k6";

/** سيناريو محاولة المتقدم بمئة تزامن (المعلم الرابع، خطة 7.3 والمواصفات 9.1): كل VU متقدم واحد
 * يفتح صفحة التعريف من رابط عام، يبدأ محاولته، يجيب أسئلتها كلها حفظًا بعد كل اختيار، يسجّل إشارة جلسة، ثم يسلّم.
 * العتبات: حفظ الإجابة أقل من 400 مللي ثانية للمئين 95، وفتح صفحة التعريف أقل من 3 ثوانٍ للمئين 95، ولا فشل يُذكر.
 * يشترط: رابطًا عامًا يتسع لعدد المحاولات (LINK_TOKEN)، وخدمة تثق بعنوان الوكيل (TRUST_PROXY)
 * لأن عنوان كل متقدم يُرسل في X-Forwarded-For فتبقى حدود المعدل لكل متقدم وحده كما هي خلف nginx.
 * التشغيل: LINK_TOKEN=... k6 run load/k6-attempt.js
 * المتغيرات: VUS (100) · THINK_MS وقفة الإجابة (300) · BASE_URL (http://localhost:8080) · IP_PREFIX (198.51.100) */
export const options = {
  scenarios: {
    attempt: { executor: "shared-iterations", vus: Number(__ENV.VUS || 100), iterations: Number(__ENV.VUS || 100), maxDuration: "10m" },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{name:intro}": ["p(95)<3000"],
    "http_req_duration{name:save}": ["p(95)<400"],
  },
};

const BASE = (__ENV.BASE_URL || "http://localhost:8080").replace(/\/$/, "");
const LINK = __ENV.LINK_TOKEN || fail("LINK_TOKEN إلزامي: رمز رابط عام يتسع لعدد المتقدمين");
const IP_PREFIX = __ENV.IP_PREFIX || "198.51.100";
const THINK_S = Number(__ENV.THINK_MS ?? 300) / 1000;

/** جسم إجابة على حسب نوع السؤال: اختيار برقم خيار، وصواب/خطأ بقيمة منطقية، ومقال بنص. */
const answerFor = (question, variant) => {
  if (question.type === "short_essay") return { answer_text: "شرح الإجابة بالتفصيل مع مثال عملي من العمل. ".repeat(4) };
  if (question.type === "true_false") return { answer: variant % 2 === 0 };
  return { answer: (variant % (question.options?.length ?? 1)) + 1 };
};

export default function () {
  // عنوان المتقدم ثابت لكل VU فتبقى حدود المعدل له وحده حتى مع تكرار السيناريو؛ وبريده جديد في كل دورة
  const ip = `${IP_PREFIX}.${(__VU % 250) + 1}`;
  const headers = { "x-forwarded-for": ip };
  const email = `k6-${__VU}-${__ITER}@load.test`;
  const candidate = { candidate_name: `متقدم ${__VU}`, candidate_email: email };
  const json = (name) => ({ tags: { name }, headers: { ...headers, "content-type": "application/json" } });
  const post = (route, body, name) => http.post(`${BASE}/api${route}`, JSON.stringify(body), json(name));

  const intro = http.get(`${BASE}/api/apply/${LINK}`, { tags: { name: "intro" }, headers });
  if (!check(intro, { "صفحة التعريف تفتح (200)": (r) => r.status === 200 })) fail(intro.status.toString());
  check(post(`/apply/${LINK}/identity`, candidate, "identity"), { "التعرف على المتقدم (200)": (r) => r.status === 200 });

  const start = post("/attempts/start", { public_link_token: LINK, ...candidate, consent: true, locale: "ar" }, "start");
  if (!check(start, { "المحاولة تبدأ (201)": (r) => r.status === 201 })) fail(start.status.toString());
  const token = start.json("attempt_token");
  const state = http.get(`${BASE}/api/attempts/${token}`, { tags: { name: "state" }, headers });
  const questions = state.json("questions") ?? [];
  if (!check(state, { "حالة المحاولة تُقرأ (200) بأسئلتها": (r) => r.status === 200 && questions.length > 0 })) fail("state");

  for (const question of questions) {
    sleep(THINK_S);
    check(http.put(`${BASE}/api/attempts/${token}/answers/${question.id}`, JSON.stringify(answerFor(question, __VU + __ITER)), json("save")), {
      "الإجابة تُحفظ (200)": (r) => r.status === 200,
    });
  }
  check(post(`/attempts/${token}/events`, { type: "tab_switch" }, "event"), { "إشارة الجلسة تُسجل (201)": (r) => r.status === 201 });
  const submit = post(`/attempts/${token}/submit`, {}, "submit");
  check(submit, { "التسليم مقبول: مصحح أو بانتظار مراجعة المقالات": (r) => r.status === 200 && ["graded", "pending_review"].includes(r.json("status")) });
  sleep(1);
}
