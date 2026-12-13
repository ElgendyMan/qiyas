// @vitest-environment jsdom
/** طابور المراجعة (US-C13): البطاقة بالسؤال والمقال ودرجة السؤال، والتصحيح يرسل الدرجة ويُعلن مبدئيةً أو نهائية. */

import type { ReviewQueueItem } from "@qiyas/contracts";
import { describe, expect, it } from "vitest";
import { type ApiCall, alerts, buttonNamed, click, mockApi, render, setValue } from "../../testing/render.js";
import { ReviewQueuePage } from "./ReviewQueuePage.js";

const item = (over: Partial<ReviewQueueItem>): ReviewQueueItem => ({
  answer_id: over.answer_id ?? "ans-1",
  attempt_id: "a1",
  test_id: "t1",
  test_title_ar: "اختبار الواجهات",
  test_title_en: null,
  candidate_id: "c1",
  candidate_name: "سارة محمد",
  question_id: "q2",
  question_title_ar: "اشرح خطواتك",
  question_title_en: null,
  essay_text: "خطوة أولى ثم مثال عملي من عملي السابق.",
  points: 2,
  submitted_at: "2026-12-01T10:40:11Z",
  ...over,
});

describe("طابور مراجعة المقالية", () => {
  it("لا مصححات: بطاقة فراغ واضحة", async () => {
    mockApi((call) => {
      if (call.path === "/reviews/queue") return { body: [] };
      throw new Error(`نداء غير متوقع: ${call.path}`);
    });
    const { host, errors } = await render(<ReviewQueuePage />);
    expect(host.textContent).toContain("لا إجابات مقالية تنتظر التصحيح.");
    expect(errors).toEqual([]);
  });

  it("التصحيح الجزئي يعلن المبدئية، والنهائي يعلن الدرجة والقرار ويخرج من الطابور", async () => {
    let graded = false;
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      if (call.path === "/reviews/queue") return { body: graded ? [] : [item({ answer_id: "ans-1" }), item({ answer_id: "ans-2", candidate_name: "أحمد" })] };
      if (call.path === "/answers/ans-1/review") {
        graded = true;
        return { body: { answer_id: "ans-1", attempt_id: "a1", score_pct: null, auto_score_pct: 70, passed: null, final: false } };
      }
      if (call.path === "/answers/ans-2/review") {
        return { body: { answer_id: "ans-2", attempt_id: "a2", score_pct: 85, auto_score_pct: 85, passed: true, final: true } };
      }
      throw new Error(`نداء غير متوقع: ${call.path}`);
    });
    const { host, errors } = await render(<ReviewQueuePage />);

    expect(host.querySelectorAll("article")).toHaveLength(2);
    expect(host.textContent).toContain("خطوة أولى ثم مثال عملي");
    expect(host.textContent).toContain("من 2");

    // خارج المدى: يرفض قبل النداء برسالة واضحة
    const input = host.querySelector<HTMLInputElement>('input[type="number"]');
    await setValue(input, "3");
    await click(buttonNamed(host, "حفظ التصحيح"));
    expect(alerts(host)).toContain("الدرجة بين 0 ودرجة السؤال بمنزلتين على الأكثر.");
    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(0);

    await setValue(input, "1.5");
    await click(buttonNamed(host, "حفظ التصحيح"));
    expect(calls.find((call) => call.path === "/answers/ans-1/review")?.body).toEqual({ points_earned: 1.5 });
    expect(host.textContent).toContain("الدرجة ما تزال مبدئية: 70%.");
    expect(host.querySelectorAll("article")).toHaveLength(1);

    await setValue(host.querySelector<HTMLInputElement>('input[type="number"]'), "2");
    await click(buttonNamed(host, "حفظ التصحيح"));
    expect(host.textContent).toContain("اكتمل تصحيح المحاولة: الدرجة النهائية 85% — ناجح.");
    expect(host.querySelectorAll("article")).toHaveLength(0);
    expect(errors).toEqual([]);
  });
});
