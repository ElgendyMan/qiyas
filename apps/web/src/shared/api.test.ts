import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, api } from "./api.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("عميل الواجهة", () => {
  it("يعيد الجسد عند النجاح مع الكوكيز", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ status: "ok" }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(api("/healthz")).resolves.toEqual({ status: "ok" });
    expect(fetchMock.mock.calls[0][0]).toEqual("/api/healthz");
  });

  it("يرمي الصيغة الموحدة عند الفشل مع الرسالتين", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ error: { code: "UNAUTHORIZED", message_ar: "الجلسة غير صالحة؛ سجّل الدخول من جديد.", message_en: "Your session is invalid; sign in again." } }),
      { status: 401, headers: { "content-type": "application/json" } },
    )));
    try {
      await api("/auth/me");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError);
      const clientError = error as ApiClientError;
      expect(clientError.shape.code).toBe("UNAUTHORIZED");
      expect(clientError.shape.message_ar).toMatch(/الجلسة/);
      expect(clientError.shape.message_en).toMatch(/sign in/);
    }
  });
});
