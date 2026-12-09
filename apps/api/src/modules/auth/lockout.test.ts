import { describe, expect, it } from "vitest";
import { FAILED_LOGIN_WINDOW_MS, activeFailures, escalationDelaySec, retryAfterSec } from "./lockout.js";

describe("التأخير التصاعدي (US-C2)", () => {
  const now = new Date("2026-12-09T10:00:00Z");

  it("قبل الخامسة لا انتظار، وبعدها يتضاعف: 2، 4، 8، 16 حتى سقف 60", () => {
    expect(escalationDelaySec(0)).toBe(0);
    expect(escalationDelaySec(4)).toBe(0);
    expect(escalationDelaySec(5)).toBe(2);
    expect(escalationDelaySec(6)).toBe(4);
    expect(escalationDelaySec(7)).toBe(8);
    expect(escalationDelaySec(8)).toBe(16);
    expect(escalationDelaySec(30)).toBe(60);
  });

  it("العد يتصفر بمضي 15 دقيقة على آخر فشل", () => {
    const lastFailure = new Date(now.getTime() - FAILED_LOGIN_WINDOW_MS - 1);
    expect(activeFailures(7, lastFailure, now)).toBe(0);
    expect(activeFailures(7, new Date(now.getTime() - FAILED_LOGIN_WINDOW_MS + 1000), now)).toBe(7);
    expect(activeFailures(7, null, now)).toBe(0);
  });

  it("الانتظار المتبقي يتناقص حتى يسمح بمحاولة جديدة", () => {
    const lastFailure = new Date(now.getTime() - 1000);
    expect(retryAfterSec(5, lastFailure, now)).toBe(1);
    expect(retryAfterSec(5, new Date(now.getTime() - 3000), now)).toBe(0);
  });
});
