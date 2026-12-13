import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// الاتصال بالواجهة الخلفية في التطوير عبر الوكيل؛ في الإنتاج يخدم nginx الواجهة ويمرر /api
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": "http://localhost:8080",
    },
  },
});
