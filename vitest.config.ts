import { defineConfig } from "vitest/config";

// اختبارات كل الحزم من جذر واحد: وحدات بلا قاعدة، وتكامل مع قاعدة حقيقية إن حُدِّد DATABASE_URL
export default defineConfig({
  test: {
    // واختبارات بوابة التحضير (process حقيقي مع مستمع مزيف للخدمة الخلفية)
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts", "apps/*/src/**/*.test.tsx", "infra/**/*.test.mjs"],
    environment: "node",
    hookTimeout: 20_000,
    testTimeout: 30_000,
    // ملفات التكامل تتشارك القاعدة الحقيقية؛ التتابع يمنع تداخل الدفعات والعدادات
    fileParallelism: false,
  },
});
