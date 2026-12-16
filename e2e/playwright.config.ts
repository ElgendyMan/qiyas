import { defineConfig } from "@playwright/test";
import { API_PORT, API_URL, DB_URL, OUTBOX_DIR, STORAGE_DIR, WEB_PORT, WEB_URL } from "./env.js";

/** بيئة العمليات: ما ترثه من البيئة (PATH وJWT_SECRET وفي CI قاعدة الخدمة) مع قيم الحزمة فوقه. */
const childEnv = (values: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(process.env)
      .filter((pair): pair is [string, string] => pair[1] !== undefined)
      .concat(Object.entries(values)),
  );

export default defineConfig({
  testDir: ".",
  globalSetup: "./global-setup.ts",
  use: { baseURL: WEB_URL },
  // الحزمة تُشغّل بيئتها بنفسها بالترتيب: الـAPI (حتى readyz)، فالعامل بمزود file، فواجهة vite
  // التي توصل /api إلى هذا الخادم وحده. reuseExistingServer:false: خادم سابق لا يُعاد استخدامه —
  // عدّادات حد المعدل في ذاكرة الخادم، فالخادم الباقي من تشغيلة قبلها يحمل عدّاداتها.
  // (س6، كشفه ثلاث تشغيلات متتالية: التشغيل الأول نجا والتاليان رُفضا في صفحة المحاولة.)
  webServer: [
    {
      command: "pnpm --filter @qiyas/api start",
      url: `${API_URL}/readyz`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: childEnv({ DATABASE_URL: DB_URL, PORT: API_PORT, WEB_BASE_URL: WEB_URL, STORAGE_DIR }),
    },
    {
      // العامل لا يفتح منفذًا: يُشغَّل بعد جاهزية الـAPI، ويُقرأ أثره (ملف الرسالة في الصندوق) بالاستطلاع من الاختبار.
      // سجله قليل الحجم (صفوف فشلت ودورات عالجت ونبضة كل دقيقة) ويذهب إلى stdout الذي تتجاهله Playwright افتراضيًا:
      // يُوصَّل حتى يظهر فشل الإرسال في مخرج التشغيلة بدل البحث عنه في email_log
      command: "pnpm --filter @qiyas/api start:worker",
      reuseExistingServer: false,
      stdout: "pipe",
      env: childEnv({
        DATABASE_URL: DB_URL,
        EMAIL_PROVIDER: "file",
        EMAIL_OUTBOX_DIR: OUTBOX_DIR,
        WORKER_INTERVAL_MS: "2000",
        WEB_BASE_URL: WEB_URL,
      }),
    },
    {
      command: `pnpm --filter @qiyas/web dev --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 120_000,
      env: childEnv({ API_PROXY_TARGET: API_URL }),
    },
  ],
});
