// @vitest-environment jsdom
/** صفحة النتائج (US-C11 وUS-C14): العدادات والفرز بالنقر والفلترة وتصدير CSV والكتم والتحديث كل 30 ثانية والوقت المتبقي. */

import type { ComparisonRow } from "@qiyas/contracts";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { type ApiCall, alerts, buttonNamed, buttonsNamed, click, mockApi, render, setValue } from "../../testing/render.js";
import { ResultsPage } from "./ResultsPage.js";

const TEST_ID = "11111111-1111-4111-8111-111111111111";

const row = (over: Partial<ComparisonRow> & { email: string; name?: string }): ComparisonRow => ({
  candidate: { id: `id-${over.email}`, name: over.name ?? over.email, email: over.email },
  stage: over.stage ?? "new",
  attempt:
    over.attempt ?? { id: null, attempt_no: null, status: null, score_pct: null, auto_score_pct: null, passed: null, final: false, submitted_at: null },
  in_progress: over.in_progress ?? null,
  tab_switches: over.tab_switches ?? 0,
});

const graded = (email: string, score: number, passed: boolean, stage: ComparisonRow["stage"] = "tested"): ComparisonRow =>
  row({ email, stage, attempt: { id: `a-${email}`, attempt_no: 1, status: "graded", score_pct: score, auto_score_pct: null, passed, final: true, submitted_at: "2026-12-01T10:40:11Z" } });

function fixture(): { headers: Record<string, string>; body: ComparisonRow[] } {
  return {
    headers: { "x-server-time": new Date().toISOString(), "x-notification-muted": "0" },
    body: [
      graded("sara@example.com", 82, true),
      row({
        email: "ahmed@example.com",
        stage: "interview",
        attempt: { id: "a2", attempt_no: 1, status: "submitted", score_pct: null, auto_score_pct: 64.5, passed: null, final: false, submitted_at: "2026-12-01T10:52:47Z" },
        tab_switches: 2,
      }),
      row({ email: "laila@example.com" }),
      row({
        email: "omar@example.com",
        in_progress: { id: "a3", attempt_no: 2, started_at: "2026-12-01T10:00:00Z", expires_at: new Date(Date.now() + 12 * 60_000).toISOString() },
      }),
    ],
  };
}

describe("صفحة النتائج والمتابعة", () => {
  it("العدادات الثلاثة، والوقت المتبقي للمحاولة الجارية، والدرجة المبدئية مقابل النهائية", async () => {
    const { headers, body } = fixture();
    mockApi((call) => {
      if (call.path === `/tests/${TEST_ID}/attempts`) return { body, headers };
      return { body: { id: TEST_ID, status: "published", title_ar: "اختبار الواجهات", title_en: null } };
    });
    const { host, errors } = await render(<ResultsPage id={TEST_ID} role="hr" />);

    expect(host.querySelector('[data-testid="counter-notStarted"]')?.textContent).toBe("1");
    expect(host.querySelector('[data-testid="counter-running"]')?.textContent).toBe("1");
    expect(host.querySelector('[data-testid="counter-finished"]')?.textContent).toBe("2");
    // المبدئية بشارة صفراء والنهائية بشارة خضراء والمتبقي ظاهر للجارية
    expect(host.textContent).toContain("64.5%");
    expect(host.textContent).toContain("مبدئية");
    expect(host.textContent).toContain("متبقٍ: 1");
    // حذف الاختبار للمالك وحده وعلى المؤرشف فقط: مسؤول الموارد لا يراه
    expect(buttonsNamed(host, "حذف الاختبار نهائيًا")).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("الفرز بالنقر على العنوان، وفلتر «الناجحون فقط» وفلتر المرحلة، والتصدير ينشئ ملفًا", async () => {
    const { headers, body } = fixture();
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      if (call.path === `/tests/${TEST_ID}/attempts`) return { body, headers };
      return { body: { id: TEST_ID, status: "published", title_ar: "اختبار الواجهات", title_en: null } };
    });
    const { host, errors } = await render(<ResultsPage id={TEST_ID} role="hr" />);

    // الافتراضي الدرجة تنازليًا: الأولى سارة (82) قبل أحمد (64.5 مبدئية)
    const emails = () => [...host.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("p")?.textContent);
    expect(emails()?.slice(0, 2)).toEqual(["sara@example.com", "ahmed@example.com"]);

    // رأس العمود زر يحمل سهم الاتجاه: يُطابق بجزء من نصه
    const headerButton = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("thead button")].find((button) => button.textContent?.includes(name))!;
    await click(headerButton("الدرجة"));
    // تصاعديًا: بلا محاولة أولًا (لَيْلى وعمر) ثم أحمد (64.5) فسارة (82)
    expect(emails()).toEqual(["laila@example.com", "omar@example.com", "ahmed@example.com", "sara@example.com"]);

    // مربع اختيار يُفعَّل بالنقر (لا بقيمة نصية)
    await click(host.querySelector('input[type="checkbox"]'));
    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(host.textContent).toContain("sara@example.com");

    await setValue(host.querySelector('select'), "interview");
    // لا ناجح في مرحلة مقابلة: القائمة تفرغ ورسالة الفراغ ظاهرة
    expect(host.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(host.textContent).toContain("لا متقدمين بعد هذه الفلاتر.");
    await setValue(host.querySelector('select'), "");

    const created = vi.fn(() => "blob:mock");
    Object.defineProperty(URL, "createObjectURL", { value: created, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await click(buttonNamed(host, "تصدير CSV"));
    expect(created).toHaveBeenCalled();
    expect(anchorClick).toHaveBeenCalled();
    expect(errors).toEqual([]);
  });

  it("الكتم يستدعي المسار ويظهر رسالته، والتحديث كل 30 ثانية يعيد الطلب", async () => {
    vi.useFakeTimers();
    try {
      const { headers, body } = fixture();
      const calls: ApiCall[] = [];
      mockApi((call) => {
        calls.push(call);
        if (call.path === `/tests/${TEST_ID}/attempts`) return { body, headers };
        if (call.path === `/tests/${TEST_ID}`) return { body: { id: TEST_ID, status: "published", title_ar: "اختبار الواجهات", title_en: null } };
        return { body: { test_id: TEST_ID, muted: true } };
      });
      const { host, errors } = await render(<ResultsPage id={TEST_ID} role="hr" />);
      const comparisons = () => calls.filter((call) => call.path === `/tests/${TEST_ID}/attempts`);

      await act(async () => {
        vi.advanceTimersByTime(30_000);
      });
      expect(comparisons()).toHaveLength(2);

      await click(buttonNamed(host, "كتم إشعارات هذا الاختبار"));
      expect(calls.find((call) => call.path.endsWith("/notification-mute"))?.body).toEqual({ muted: true });
      expect(host.textContent).toContain("لن تصلك إشعارات تسليم هذا الاختبار.");
      expect(buttonNamed(host, "إلغاء الكتم")).toBeTruthy();
      expect(errors).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
