import { hkdfSync } from "node:crypto";

/**
 * سر مستقل لتوقيع روابط تحميل الملفات: مشتق من سر الجلسات بـHKDF-SHA256 بمعلومة نطاق خاصة،
 * فلا يعاد استخدام سر واحد لغرضين (توقيع JWT وتوقيع HMAC لروابط الملفات). تدوير JWT_SECRET
 * يبطل روابط الملفات القائمة مع الجلسات — عمر الرابط 15 دقيقة فالأثر لحظي.
 */
export function deriveSignedLinkSecret(jwtSecret: string): string {
  return Buffer.from(hkdfSync("sha256", jwtSecret, "", "qiyas:signed-links:v1", 32)).toString("hex");
}

/** إعداد التطبيق من متغيرات البيئة؛ كل قيمة لها افتراض واحد معروف حتى تعمل نسخة المطور بأقل إعداد. */
export interface AppConfig {
  /** بيئة التطبيق: development | staging | production — من APP_ENV لا NODE_ENV (ملف Docker يضبط NODE_ENV حتى في وضع المطور). */
  appEnv: "development" | "staging" | "production";
  host: string;
  port: number;
  /** رابط القاعدة؛ إن غاب يعمل الخادم في وضع بلا قاعدة (الجاهزية تعيد 503). */
  databaseUrl: string | undefined;
  /** مستوى السجل. */
  logLevel: string;
  /** ملف اختياري يُنسخ إليه السجل مع stdout (LOG_FILE): في compose يقرؤه المراقب لمؤشرات 5xx وزمن الحفظ والنبضة. */
  logFile: string | undefined;
  rateLimit: { max: number; timeWindowMs: number };
  workerIntervalMs: number;
  /** console: يسجل الرسالة مقنَّعة ويحسبها مرسلة (بيئة التطوير). file: يكتب كل رسالة ملف JSON كامل النص (لفحص التسليم آليًا).
   * smtp: يرسل بخادم بريد حقيقي عبر ESMTP (بيئة التحضير والإنتاج). none: لا يعالج الطابور. */
  emailProvider: "console" | "file" | "smtp" | "none";
  /** مجلد رسائل مزود file — ملف JSON واحد لكل رسالة (المستلم والموضوع والنص ووقت الإرسال). */
  emailOutboxDir: string;
  /** مزود smtp: الخادم والمنفذ وSTARTTLS، ومصادقة اختيارية، وصندوق المرسل. */
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string | undefined;
  smtpPass: string | undefined;
  smtpFrom: string;
  /** اسم EHLO في مصافحة SMTP (المعرف في الرحلة) — من البيئة؛ الافتراضي اسم مضيف عام. */
  smtpEhloName: string;
  /** سر توقيع الجلسات — إلزامي في الإنتاج، وقيمة تطوير معروفة خارجه. */
  jwtSecret: string;
  /** سر توقيع روابط تحميل الملفات — مشتق من سر الجلسات بـHKDF فلا يُستخدم سر واحد لغرضين. */
  signedLinkSecret: string;
  /** كوكي الجلسة Secure في الإنتاج فقط (خلف HTTPS). */
  cookieSecure: boolean;
  /** مجلد التخزين المحلي للملفات؛ في الإنتاج مجلد دائم مشترك بين نسخ الخدمة (واجهة S3 غير منفَّذة). */
  storageDir: string;
  /** الأساس الذي تُبنى عليه روابط البريد (الدعوات والاستعادة). */
  webBaseUrl: string;
  /** الوكيل الموثوق أمام الخدمة (nginx ونحوه): عنوان الطالب يُقرأ من X-Forwarded-For فيبقى حد المعدل لكل متقدم وحده.
   *  false = لا وكيل فمقبس الاتصال هو عنوان الطالب؛ وإلا فقائمة عناوين الوكلاء أو نطاقاتهم (مفصولة بفواصل). */
  trustProxy: boolean | string;
}

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** TRUST_PROXY: غائب أو false/0 = لا وكيل؛ true = يوثق بكل قفزة (لا يُستخدم إلا خلف وكيل يكتب الترويسة بنفسه)؛ غير ذلك = عناوين الوكلاء. */
function trustProxyOf(value: string | undefined): boolean | string {
  const raw = value?.trim();
  if (!raw || raw === "false" || raw === "0") return false;
  if (raw === "true") return true;
  return raw;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // (P1-06 من مراجعة الإنتاج) APP_ENV الصريح فقط: قيمة مجهولة أو فارغة (مثل prod أو "") خطأ إعداد يوقف الإقلاع —
  // التحول الصامت إلى development كان يشغّل إعدادات تطوير بلا فحوص الإنتاج بلا إنذار. الغائب فقط يعني التطوير
  // (بيئة المطور بلا إعداد)، وفي الإنتاج يضبطه compose/Dockerfile صراحة
  const rawEnv = env.APP_ENV;
  if (rawEnv !== undefined && rawEnv !== "development" && rawEnv !== "staging" && rawEnv !== "production") {
    throw new Error(`APP_ENV غير معروف (${JSON.stringify(rawEnv)}): القيم المقبوبة development | staging | production`);
  }
  const appEnv = rawEnv === "production" ? "production" : rawEnv === "staging" ? "staging" : "development";
  const isProduction = appEnv === "production";
  // فحص إقلاع الإنتاج: كل ما يلي قاتل — لا يعمل الخادم بإعداد ناقص أو غير آمن
  if (isProduction) {
    if (env.EMAIL_PROVIDER === "smtp") {
      if (!env.SMTP_HOST) throw new Error("APP_ENV=production وEMAIL_PROVIDER=smtp: SMTP_HOST إلزامي");
    } else {
      // مزودا التطوير لا يرسلان بريدًا حقيقيًا — غير مقبولين في الإنتاج
      throw new Error("APP_ENV=production يستلزم EMAIL_PROVIDER=smtp (providers المسموحة في الإنتاج)");
    }
    const jwt = env.JWT_SECRET ?? "";
    if (!jwt || jwt.length < 32 || /^(dev|qiyas|test|change|insecure|placeholder)/i.test(jwt) || jwt.includes("change-me") || jwt === "live-site-secret") {
      throw new Error("APP_ENV=production: JWT_SECRET ضعيف أو افتراضي أو معروف — ضبط سرًا فريدًا طويلًا");
    }
    if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?/i.test((env.WEB_BASE_URL ?? "").trim()) || !env.WEB_BASE_URL) {
      throw new Error("APP_ENV=production: WEB_BASE_URL إلزامي ولا يقبل localhost");
    }
  }
  return {
    appEnv,
    host: env.HOST ?? "0.0.0.0",
    port: int(env.PORT, 8080),
    databaseUrl: env.DATABASE_URL,
    logLevel: env.LOG_LEVEL ?? "info",
    logFile: env.LOG_FILE || undefined,
    rateLimit: { max: int(env.RATE_LIMIT_MAX, 30), timeWindowMs: int(env.RATE_LIMIT_WINDOW_MS, 60_000) },
    workerIntervalMs: int(env.WORKER_INTERVAL_MS, 5_000),
    emailProvider: env.EMAIL_PROVIDER === "none" ? "none" : env.EMAIL_PROVIDER === "file" ? "file" : env.EMAIL_PROVIDER === "smtp" ? "smtp" : "console",
    emailOutboxDir: env.EMAIL_OUTBOX_DIR ?? "./outbox",
    smtpHost: env.SMTP_HOST ?? "",
    smtpPort: int(env.SMTP_PORT, 587),
    smtpSecure: env.SMTP_SECURE === "true",
    smtpUser: env.SMTP_USER || undefined,
    smtpPass: env.SMTP_PASS || undefined,
    smtpFrom: env.SMTP_FROM ?? "قياس <no-reply@qiyas.app>",
    smtpEhloName: env.SMTP_EHLO_NAME ?? "qiyas.local",
    jwtSecret: env.JWT_SECRET ?? "dev-insecure-secret-change-me",
    signedLinkSecret: deriveSignedLinkSecret(env.JWT_SECRET ?? "dev-insecure-secret-change-me"),
    cookieSecure: isProduction || appEnv === "staging" || env.COOKIE_SECURE === "true",
    storageDir: env.STORAGE_DIR ?? "./storage",
    webBaseUrl: env.WEB_BASE_URL ?? "http://localhost:5173",
    trustProxy: trustProxyOf(env.TRUST_PROXY),
  };
}
