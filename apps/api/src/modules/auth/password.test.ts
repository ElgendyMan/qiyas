import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, verifyPasswordSync } from "./password.js";

describe("تجزئة كلمات المرور (argon2id عبر خيط worker)", () => {
  it("التجزئة تتطابق مع كلمة المرور نفسها وتخالف غيرها", async () => {
    const stored = await hashPassword("password-12345");
    expect(stored.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword("password-12345", stored)).toBe(true);
    expect(await verifyPassword("password-12346", stored)).toBe(false);
  });

  it("التجزئة نفسها لا تتكرر (ملح عشوائي) وقيمة تالفة أو فارغة ترفض", async () => {
    expect(await hashPassword("password-12345")).not.toBe(await hashPassword("password-12345"));
    expect(await verifyPassword("x", null)).toBe(false);
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  });

  it("(المرحلة 3-ب) النسخة المتزامنة للضرورات تظل متطابقة مع صيغة الخيط", async () => {
    const stored = await hashPassword("sync-check-pass");
    expect(verifyPasswordSync("sync-check-pass", stored)).toBe(true);
    expect(verifyPasswordSync("wrong", stored)).toBe(false);
  });
});
