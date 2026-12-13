// @vitest-environment jsdom
/** صفحة التقرير (US-C12): الخلاصة وإشارات الجلسة بصياغة إشارة والأسئلة بالصحيحة وفتح السيرة برابط موقّع. */

import type { CandidateReport } from "@qiyas/contracts";
import { describe, expect, it, vi } from "vitest";
import { buttonNamed, click, mockApi, render } from "../../testing/render.js";
import { ReportPage } from "./ReportPage.js";

const report: CandidateReport = {
  test: { id: "t1", title_ar: "اختبار الواجهات", title_en: null, pass_threshold_pct: 60 },
  candidate: { id: "c1", name: "سارة محمد", email: "sara@example.com", stage: "interview", cv: { id: "f1", filename: "cv.pdf", byte_size: 2048, mime: "application/pdf" } },
  attempt: {
    id: "a1",
    attempt_no: 1,
    status: "graded",
    closed_via: "candidate",
    started_at: "2026-12-01T10:00:00Z",
    submitted_at: "2026-12-01T10:40:11Z",
    score_pct: 83.33,
    auto_score_pct: 66.67,
    passed: true,
    final: true,
    tab_switch_count: 2,
    tab_switch_times: ["2026-12-01T10:05:00Z", "2026-12-01T10:12:30Z"],
    other_signals: [{ type: "fullscreen_exit", at: "2026-12-01T10:20:00Z" }],
  },
  questions: [
    {
      id: "q1",
      position: 1,
      type: "multiple_choice",
      title_ar: "ما هو الـDOM؟",
      title_en: null,
      points: 1,
      answer_ar: "واجهة الشجرة",
      answer_en: "The tree interface",
      correct_ar: "واجهة الشجرة",
      correct_en: "The tree interface",
      is_correct: true,
      needs_manual_review: false,
      points_earned: 1,
      reviewed_by_name: null,
      reviewed_at: null,
    },
    {
      id: "q2",
      position: 2,
      type: "short_essay",
      title_ar: "اشرح خطواتك",
      title_en: null,
      points: 2,
      answer_ar: "خطوة أولى ثم مثال عملي",
      answer_en: "First step then an example",
      correct_ar: null,
      correct_en: null,
      is_correct: null,
      needs_manual_review: true,
      points_earned: 1.5,
      reviewed_by_name: "مالك الفريق",
      reviewed_at: "2026-12-02T09:00:00Z",
    },
  ],
  timeline: [{ id: "e1", from_stage: "new", to_stage: "interview", note: "أداء جيد", by_name: "مالك الفريق", at: "2026-12-02T08:00:00Z" }],
};

describe("صفحة تقرير المتقدم", () => {
  it("الخلاصة بالدرجة النهائية والنجاح، والإشارات بصياغة إشارة بأوقاتها، والمقالي بمصححه ودرجته", async () => {
    mockApi((call) => {
      if (call.path === "/attempts/a1/report") return { body: report };
      throw new Error(`نداء غير متوقع: ${call.path}`);
    });
    const { host, errors } = await render(<ReportPage id="a1" />);

    expect(host.textContent).toContain("83.33%");
    expect(host.textContent).toContain("ناجح");
    expect(host.textContent).toContain("درجة النجاح: 60%");
    // صياغة إشارة لا اتهام (القاعدة 7)
    expect(host.textContent).toContain("غادر صفحة الاختبار 2 مرة.");
    expect(host.querySelectorAll("section[aria-label='إشارات الجلسة'] ul li")).toHaveLength(2);
    expect(host.textContent).toContain("خرج من ملء الشاشة");
    // السؤال الموضوعي: إجابته وصحيحته والنتيجة
    expect(host.textContent).toContain("واجهة الشجرة");
    // المقالي: مراجعة يدوية باسم المصحح ودرجته من درجة السؤال
    expect(host.textContent).toContain("مراجعة يدوية");
    expect(host.textContent).toContain("مالك الفريق · 1.5/2");
    // ملاحظات الفريق في الصفحة نفسها
    expect(host.textContent).toContain("أداء جيد");
    expect(errors).toEqual([]);
  });

  it("فتح السيرة يطلب رابطًا موقّعًا ويفتحه في تبويب جديد", async () => {
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    mockApi((call) => {
      if (call.path === "/attempts/a1/report") return { body: report };
      if (call.path === "/candidates/c1/cv-url") return { body: { url: "/api/files/f1?exp=1&sig=x", expires_at: new Date(Date.now() + 900_000).toISOString() } };
      throw new Error(`نداء غير متوقع: ${call.path}`);
    });
    const { host, errors } = await render(<ReportPage id="a1" />);

    await click(buttonNamed(host, "فتح السيرة الذاتية"));
    expect(opened).toHaveBeenCalledWith("/api/files/f1?exp=1&sig=x", "_blank", "noopener");
    expect(host.textContent).toContain("صالح 15 دقيقة");
    expect(errors).toEqual([]);
  });
});
