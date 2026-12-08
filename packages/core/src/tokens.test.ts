import { describe, expect, it } from "vitest";
import { constantTimeEqual, generateToken, hashToken } from "./tokens.js";

describe("الرموز", () => {
  it("كل رمز فريد وطويل بما يكفي", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(40);
  });

  it("التجزئة ثابتة ولا تكشف الرمز", () => {
    const token = generateToken();
    const hash = hashToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
    expect(hashToken(token)).toEqual(hash);
    expect(constantTimeEqual(token, "another-token")).toBe(false);
  });
});
