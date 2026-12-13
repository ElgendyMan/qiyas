/** إعداد التطبيق من متغيرات البيئة؛ كل قيمة لها افتراض واحد معروف حتى تعمل نسخة المطور بأقل إعداد. */
export interface AppConfig {
  host: string;
  port: number;
  /** رابط القاعدة؛ إن غاب يعمل الخادم في وضع بلا قاعدة (الجاهزية تعيد 503). */
  databaseUrl: string | undefined;
  logLevel: string;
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
  /** سر توقيع الجلسات — إلزامي في الإنتاج، وقيمة تطوير معروفة خارجه. */
  jwtSecret: string;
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
  if (env.NODE_ENV === "production" && !env.JWT_SECRET) {
    throw new Error("JWT_SECRET إلزامي في الإنتاج");
  }
  return {
    host: env.HOST ?? "0.0.0.0",
    port: int(env.PORT, 8080),
    databaseUrl: env.DATABASE_URL,
    logLevel: env.LOG_LEVEL ?? "info",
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
    jwtSecret: env.JWT_SECRET ?? "dev-insecure-secret-change-me",
    cookieSecure: env.NODE_ENV === "production" || env.COOKIE_SECURE === "true",
    storageDir: env.STORAGE_DIR ?? "./storage",
    webBaseUrl: env.WEB_BASE_URL ?? "http://localhost:5173",
    trustProxy: trustProxyOf(env.TRUST_PROXY),
  };
}
