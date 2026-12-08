import { describe, expect, it } from "vitest";
import { ERROR_CODES } from "@qiyas/contracts";
import { assertMemberOfCompany } from "./tenant.js";

describe("حارس العزل", () => {
  it("الشركة نفسها تمر", () => {
    expect(() => assertMemberOfCompany("c-1", "c-1")).not.toThrow();
  });

  it("شركة أخرى تُرفض بالخطأ الموحد 403", () => {
    try {
      assertMemberOfCompany("c-1", "c-2");
      expect.unreachable();
    } catch (e) {
      expect((e as { statusCode: number }).statusCode).toBe(403);
      expect((e as { body: { error: { code: string } } }).body.error.code).toBe(ERROR_CODES.FORBIDDEN);
    }
  });
});
