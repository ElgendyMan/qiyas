import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createApp } from "./createApp.js";

describe("الصيغة الموحدة للخطأ", () => {
  it("مسار غير موجود يعيد 404 بكائن error بالعربية والإنجليزية", async () => {
    const app = await createApp();
    const res = await app.inject({ method: "GET", url: "/api/does-not-exist" });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.message_ar).toMatch(/غير موجود/);
    expect(body.error.message_en).toMatch(/not exist/i);
  });

  it("جسد JSON تالف يعيد 400 بكائن error موحد", async () => {
    const app = await createApp();
    const res = await app.inject({ method: "POST", url: "/healthz", headers: { "content-type": "application/json" }, payload: "{not-json" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION");
  });

  it("الجاهزية بلا قاعدة تعيد 503 وتحمل فحص القاعدة غير المتاح", async () => {
    const app = await createApp({ config: { databaseUrl: undefined } });
    const res = await app.inject({ method: "GET", url: "/readyz" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: "unavailable", checks: { database: "unavailable" } });
  });

  it("الصحة لا تلمس القاعدة وتعيد ok", async () => {
    const app: FastifyInstance = await createApp({ config: { databaseUrl: undefined } });
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("الترويسات الأمنية موجودة في كل رد", async () => {
    const app = await createApp();
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
    // (المرحلة 3) CSP مفعّلة لا معطلة: الافتراضي none وإطار الأسلاف none
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["content-security-policy"]).toContain("form-action 'none'");
  });
});
