import { describe, expect, it } from "vitest";
import { deriveSignedLinkSecret, readConfig } from "./config.js";

/** سر روابط الملفات مشتق لا معار: يختلف عن سر الجلسات، محدد الدخل، ويتبع تدويره. */
describe("deriveSignedLinkSecret", () => {
  it("يعيد قيمة مختلفة عن سر الجلسات نفسه", () => {
    const secret = deriveSignedLinkSecret("a-long-jwt-secret-for-testing-only-0123456789");
    expect(secret).not.toBe("a-long-jwt-secret-for-testing-only-0123456789");
    expect(secret).toHaveLength(64);
  });

  it("محدد الدخل: السر نفسه يعيد الاشتقاق نفسه، ودخل مختلف يعيد قيمة مختلفة", () => {
    const a = "a-long-jwt-secret-for-testing-only-0123456789";
    expect(deriveSignedLinkSecret(a)).toBe(deriveSignedLinkSecret(a));
    expect(deriveSignedLinkSecret(a)).not.toBe(deriveSignedLinkSecret(`${a}-rotated`));
  });

  it("readConfig يشتقه من سر الجلسات المضبوط", () => {
    const config = readConfig({ APP_ENV: "development", JWT_SECRET: "a-long-jwt-secret-for-testing-only-0123456789" });
    expect(config.signedLinkSecret).toBe(deriveSignedLinkSecret("a-long-jwt-secret-for-testing-only-0123456789"));
  });
});

/** بوابة إقلاع الإنتاج (المرحلة 1): كل نقص أو ضعف في الإعداد قاتل — الإقلاع يرفض. */
describe("APP_ENV الصريح (P1-06): لا تحول صامت إلى development", () => {
  it("الغائب يعني التطوير (بيئة المطور بلا إعداد)، والقيم الثلاث الصريحة مقبولة كما هي", () => {
    expect(readConfig({}).appEnv).toBe("development");
    expect(readConfig({ APP_ENV: "development" }).appEnv).toBe("development");
    expect(readConfig({ APP_ENV: "staging" }).appEnv).toBe("staging");
    expect(readConfig({ APP_ENV: "production", EMAIL_PROVIDER: "smtp", SMTP_HOST: "smtp.example.com", JWT_SECRET: "x".repeat(48), WEB_BASE_URL: "https://qiyas.example.com" }).appEnv).toBe("production");
  });

  it.each(["prod", "", "Production", "test", "dev "])("يرفض APP_ENV=%j — خطأ إعداد يوقف الإقلاع بدل إعدادات تطوير صامتة", (value) => {
    expect(() => readConfig({ APP_ENV: value })).toThrow(/APP_ENV غير معروف/);
  });
});
describe("فحص إقلاع الإنتاج (APP_ENV=production)", () => {
  const base = {
    APP_ENV: "production",
    DATABASE_URL: "postgres://qiyas@db/qiyas",
    EMAIL_PROVIDER: "smtp",
    SMTP_HOST: "smtp.example.com",
    JWT_SECRET: "x".repeat(48),
    WEB_BASE_URL: "https://qiyas.example.com",
  } as Record<string, string>;

  const mustThrow = (overrides: Record<string, string | undefined>, why: string) => {
    const env: Record<string, string> = { ...base };
    for (const [k, v] of Object.entries(overrides)) if (v === undefined) delete env[k]; else env[k] = v;
    expect(() => readConfig(env), why).toThrow();
  };

  it("يرفض مزود console في الإنتاج", () => mustThrow({ EMAIL_PROVIDER: "console" }, "مزود تطوير في الإنتاج"));
  it("يرفض مزود file في الإنتاج", () => mustThrow({ EMAIL_PROVIDER: "file" }, "مزود فحص في الإنتاج"));
  it("يرفض smtp بلا SMTP_HOST", () => mustThrow({ SMTP_HOST: undefined }, "بلا خادم بريد"));
  it("يرفض JWT_SECRET غائبًا", () => mustThrow({ JWT_SECRET: undefined }, "بلا سر"));
  it("يرفض JWT_SECRET قصيرًا", () => mustThrow({ JWT_SECRET: "short-secret-1234" }, "سر أقصر من 32"));
  it("يرفض JWT_SECRET معروفًا/افتراضيًا", () => {
    mustThrow({ JWT_SECRET: "qiyas-dev-secret-change-me" }, "الاحتياطي المعروف");
    mustThrow({ JWT_SECRET: "dev-insecure-secret-change-me" }, "الافتراضي القديم");
  });
  it("يرفض WEB_BASE_URL=localhost", () => mustThrow({ WEB_BASE_URL: "http://localhost:5173" }, "رابط محلي في الإنتاج"));
  it("يرفض WEB_BASE_URL غائبًا", () => mustThrow({ WEB_BASE_URL: undefined }, "بلا أساس روابط"));

  it("يقبل الإعداد السليم ويضبط appEnv وcookieSecure", () => {
    const config = readConfig(base);
    expect(config.appEnv).toBe("production");
    expect(config.cookieSecure).toBe(true);
  });

  it("APP_ENV=development يبقي الافتراضيات المتراخية (بيئة المطور)", () => {
    const config = readConfig({ APP_ENV: "development" });
    expect(config.appEnv).toBe("development");
    expect(config.cookieSecure).toBe(false);
    // مزود console مسموح في التطوير
    expect(config.emailProvider).toBe("console");
  });

  it("staging يشد التشفير في الكوكي بلا فحص الإقلاع الإنتاجي", () => {
    const config = readConfig({ APP_ENV: "staging", EMAIL_PROVIDER: "file" });
    expect(config.appEnv).toBe("staging");
    expect(config.cookieSecure).toBe(true);
  });
});
