import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password.js";

describe("تجزئة كلمات المرور (argon2id)", () => {
  it("التجزئة تتطابق مع كلمة المرور نفسها وتخالف غيرها", () => {
    const stored = hashPassword("password-12345");
    expect(stored.startsWith("$argon2id$")).toBe(true);
    expect(verifyPassword("password-12345", stored)).toBe(true);
    expect(verifyPassword("password-12346", stored)).toBe(false);
  });

  it("التجزئة نفسها لا تتكرر (ملح عشوائي) وقيمة تالفة أو فارغة لا تجتاز", () => {
    expect(hashPassword("password-12345")).not.toBe(hashPassword("password-12345"));
    expect(verifyPassword("x", null)).toBe(false);
    expect(verifyPassword("x", "not-a-hash")).toBe(false);
  });
});
