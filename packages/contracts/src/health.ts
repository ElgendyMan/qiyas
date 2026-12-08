/** عقود نقطتَي الصحة والجاهزية (خطة التنفيذ 7.3). */
export interface HealthzResponse {
  status: "ok";
}

export interface ReadyzResponse {
  status: "ok" | "unavailable";
  checks: {
    database: "ok" | "unavailable";
  };
}
