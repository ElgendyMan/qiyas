// @vitest-environment jsdom
/** ملف المتقدم (US-C15 وUS-C16): النقل بملاحظة إلزامية عند القبول أو الرفض، ورفع السيرة بفحص النوع والحجم، والمحاولات والسجل الزمني، والحذف للمالك وحده. */

import type { CandidateProfile } from "@qiyas/contracts";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { type ApiCall, alerts, buttonNamed, click, mockApi, render, setValue, submit, tick } from "../../testing/render.js";
import { CandidatePage } from "./CandidatePage.js";

const profile: CandidateProfile = {
  candidate: { id: "c1", name: "سارة محمد", email: "sara@example.com", stage: "tested", created_at: "2026-11-20T09:00:00Z", cv: null },
  timeline: [{ id: "e1", from_stage: "new", to_stage: "tested", note: null, by_name: "مالك الفريق", at: "2026-12-01T09:30:00Z" }],
  attempts: [
    {
      id: "a1",
      test_id: "t1",
      test_title_ar: "اختبار الواجهات",
      test_title_en: null,
      attempt_no: 1,
      status: "graded",
      score_pct: 83.33,
      auto_score_pct: null,
      passed: true,
      final: true,
      submitted_at: "2026-12-01T10:40:11Z",
    },
  ],
};

function setup(reply: (call: ApiCall) => { body: unknown } | undefined, role: "owner" | "hr" = "owner") {
  const calls: ApiCall[] = [];
  mockApi((call) => {
    calls.push(call);
    const replyBody = reply(call);
    if (replyBody) return replyBody;
    throw new Error(`نداء غير متوقع: ${call.method} ${call.path}`);
  });
  return { calls, renderPage: () => render(<CandidatePage id="c1" role={role} />) };
}

describe("ملف المتقدم وخط القرار", () => {
  it("البيانات والمحاولات والسجل الزمني في صفحة واحدة، والحذف للمالك وحده", async () => {
    const { calls, renderPage } = setup((call) => {
      if (call.path === "/candidates/c1") return { body: profile };
      return undefined;
    });
    const { host, errors } = await renderPage();

    expect(host.textContent).toContain("سارة محمد");
    expect(host.textContent).toContain("اختبر");
    expect(host.textContent).toContain("اختبار الواجهات");
    expect(host.textContent).toContain("83.33%");
    expect(host.textContent).toContain("مالك الفريق");
    // زر التقرير ينقل إلى تقرير المحاولة
    await click(buttonNamed(host, "التقرير"));
    expect(window.location.hash).toBe("#/attempts/a1/report");
    expect(errors).toEqual([]);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("القبول بلا ملاحظة مرفوض عند الحقل، وبالملاحظة يُنقل ويظهر في السجل", async () => {
    let current = { ...profile };
    const { renderPage } = setup((call) => {
      if (call.path === "/candidates/c1") return { body: current };
      if (call.path === "/candidates/c1/stage") {
        current = {
          ...current,
          candidate: { ...current.candidate, stage: "accepted" },
          timeline: [{ id: "e2", from_stage: "tested", to_stage: "accepted", note: "عرض مقبول", by_name: "مالك الفريق", at: "2026-12-02T08:00:00Z" }, ...current.timeline],
        };
        return { body: { candidate_id: "c1", stage: "accepted", event: current.timeline[0] } };
      }
      return undefined;
    });
    const { host, errors } = await renderPage();

    await setValue(host.querySelector("select"), "accepted");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toContain("ملاحظة إلزامية عند القبول أو الرفض.");

    await setValue(host.querySelector("textarea"), "عرض مقبول بعد المقابلة");
    await submit(host.querySelector("form"));
    expect(host.textContent).toContain("نُقل المتقدم إلى «مقبول».");
    expect(host.textContent).toContain("عرض مقبول");
    expect(errors).toEqual([]);
  });

  it("رفع السيرة يفحص النوع قبل النداء، والملف الصحيح يُرفع ويُعلن", async () => {
    let uploaded = false;
    const { calls, renderPage } = setup((call) => {
      if (call.method === "POST" && call.path.startsWith("/candidates/c1/cv")) {
        uploaded = true;
        return { status: 201, body: { cv: { id: "f1", filename: "cv.pdf", byte_size: 2048, mime: "application/pdf" } } };
      }
      if (call.path === "/candidates/c1") {
        return { body: uploaded ? { ...profile, candidate: { ...profile.candidate, cv: { id: "f1", filename: "cv.pdf", byte_size: 2048, mime: "application/pdf" as const } } } : profile };
      }
      return undefined;
    });
    const { host, errors } = await renderPage();
    expect(host.textContent).toContain("لا سيرة مرفوعة بعد.");

    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const pick = async (file: File) => {
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      await act(async () => {
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await tick();
    };
    await pick(new File(["x"], "logo.png", { type: "image/png" }));
    expect(uploaded).toBe(false);
    expect(host.textContent).toContain("السيرة بصيغة PDF أو DOCX فقط.");

    await pick(new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    expect(uploaded).toBe(true);
    expect(host.textContent).toContain("رُفعت السيرة «cv.pdf».");
    expect(calls.some((call) => call.method === "POST" && call.path.startsWith("/candidates/c1/cv"))).toBe(true);
    expect(errors).toEqual([]);
  });

  it("الحذف النهائي بتأكيد، ولمسؤول الموارد لا زر حذف أصلًا", async () => {
    let deleted = false;
    mockApi((call) => {
      if (call.method === "DELETE" && call.path === "/candidates/c1") {
        deleted = true;
        return { body: { id: "c1", deleted: true } };
      }
      if (call.path === "/candidates/c1") return deleted
        ? { status: 404, body: { error: { code: "NOT_FOUND", message_ar: "المسار غير موجود.", message_en: "" } } }
        : { body: profile };
      throw new Error(`نداء غير متوقع: ${call.method} ${call.path}`);
    });
    const { host } = await render(<CandidatePage id="c1" role="owner" />);
    await click(buttonNamed(host, "حذف المتقدم نهائيًا"));
    // نافذة التأكيد الموحدة (US-UX): بلا حذف حتى يُؤكَّد داخلها
    const dialog = host.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(deleted).toBe(false);

    await click(buttonNamed(dialog!, "حذف"));
    expect(deleted).toBe(true);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(window.location.hash).toBe("#/tests");

    deleted = false;
    const hrView = await render(<CandidatePage id="c1" role="hr" />);
    expect(hrView.host.textContent).toContain("سارة محمد");
    expect(hrView.host.textContent).not.toContain("حذف المتقدم نهائيًا");
    expect(hrView.errors).toEqual([]);
  });
});
