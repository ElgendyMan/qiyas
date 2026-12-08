import http from "k6/http";
import { check } from "k6";

/** خط الأساس للمعلم صفر على نقطتَي الصحة والجاهزية.
 * سيناريو محاولة المتقدم بمئة تزامن يُكتب في المعلم الرابع مع مسارات المحاولة الفعلية (خطة 7.3). */
export const options = {
  vus: 100,
  duration: "30s",
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<400"],
  },
};

const BASE = __ENV.BASE_URL || "http://localhost:8080";

export default function () {
  check(http.get(`${BASE}/healthz`), { "health 200": (r) => r.status === 200 });
  check(http.get(`${BASE}/readyz`), { "ready 200": (r) => r.status === 200 });
}
