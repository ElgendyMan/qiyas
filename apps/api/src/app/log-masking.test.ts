import { describe, expect, it } from "vitest";
import { createApp } from "./createApp.js";
import { buildLogger } from "./logger.js";

/** اختبار آلي لمعيار الخروج: السجل الذي يحوي بريدًا يظهر مقنَّعًا. */
describe("تقنيع السجلات", () => {
  it("خطأ يحوي بريدًا يُسجَّل مقنَّعًا ولا يظهر البريد في أي سطر", async () => {
    const lines: unknown[] = [];
    const stream = { write: (line: string) => lines.push(JSON.parse(line)) };
    const logger = buildLogger("error", stream as never);
    const app = await createApp({ config: { databaseUrl: undefined }, logger });
    app.get("/boom", async () => {
      throw new Error("failed to invite a.smith@company.com via smtp");
    });
    const res = await app.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe("INTERNAL");

    const logged = JSON.stringify(lines);
    expect(logged).not.toContain("a.smith@company.com");
    expect(logged).not.toContain("smith");
    const errLine = lines.find((l) => (l as { err?: unknown }).err) as { err: { message: string } };
    expect(errLine.err.message).toMatch(/a\*+h@c\*+y\.com/);
  });
});
