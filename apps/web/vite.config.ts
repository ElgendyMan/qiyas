import process from "node:process";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// هدف الوكيل: خادم التطوير 8080، أو ما تحدده البيئة — حزمة e2e تشغّل خادمها على منفذ مستقل
const apiTarget = process.env.API_PROXY_TARGET ?? "http://localhost:8080";

// الاتصال بالواجهة الخلفية في التطوير عبر الوكيل؛ في الإنتاج يخدم nginx الواجهة ويمرر /api
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": apiTarget,
    },
  },
});
