/** منطق المراقبة (خطة 7.3) منفصل عن نقطة الدخول: دوال خالصة تُختبر وحدها وتستعملها أداة cli/monitor. */
import * as fs from "node:fs";
import { statSync } from "node:fs";

/** سطر سجل pino كما يُكتب: {time, level, pid, msg, res?, req?}. */
export interface LogLine {
  time: number;
  level: number;
  msg: string;
  statusCode?: number;
  url?: string;
  responseTime?: number;
}

export function parseLogLine(text: string): LogLine | null {
  if (!text.startsWith("{")) return null;
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    if (typeof value.time !== "number" || typeof value.msg !== "string") return null;
    return {
      time: value.time,
      level: Number(value.level ?? 0),
      msg: value.msg,
      statusCode: value.res && typeof value.res === "object" ? Number((value.res as Record<string, unknown>).statusCode ?? 0) : undefined,
      url: value.req && typeof value.req === "object" ? String((value.req as Record<string, unknown>).url ?? "") : undefined,
      responseTime: typeof value.responseTime === "number" ? value.responseTime : undefined,
    };
  } catch {
    return null;
  }
}

export interface TrafficWindow {
  requests: number;
  serverErrors: number;
  saveTimes: number[];
}

/** حركة آخر نافذة (دقائق) من أسطر السجل: عدد الطلبات، وأخطاء الخادم 5xx، وأزمنة حفظ إجابات المتقدم. */
export function trafficInWindow(lines: readonly LogLine[], now: number, windowMs: number): TrafficWindow {
  const from = now - windowMs;
  const result: TrafficWindow = { requests: 0, serverErrors: 0, saveTimes: [] };
  for (const line of lines) {
    if (line.time < from) continue;
    if (line.msg === "incoming request") result.requests += 1;
    if (line.msg === "request failed" && (line.statusCode ?? 500) >= 500) result.serverErrors += 1;
    if (line.msg === "request completed" && /\/answers\/[^/]+$/.test(line.url ?? "") && typeof line.responseTime === "number") {
      result.saveTimes.push(line.responseTime);
    }
  }
  return result;
}

/** المئين 95 (خطة 9.1: حفظ الإجابة أقل من 400 مللي)؛ القائمة الفارغة ليس لها مئين. */
export function percentile95(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[index] * 100) / 100;
}

/** أحدث نبضة للعامل: عمرها بالمللي منذ آخر سطر نبضة، أو لانهاية إن لم تُوجد. */
export function lastHeartbeatAge(lines: readonly LogLine[], now: number): number {
  const beats = lines.filter((line) => line.msg === "worker heartbeat");
  const last = beats.at(-1);
  return last ? now - last.time : Number.POSITIVE_INFINITY;
}

/** نسخة اليوم موجودة؟ اسم ملف النسخ qiyas-YYYYMMDD-HHMMSS.sql.gz (infra/deploy/backup.sh). */
export function hasBackupOfToday(filenames: readonly string[], now: Date): boolean {
  const today = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;
  return filenames.some((name) => name.startsWith(`qiyas-${today}-`) && name.endsWith(".sql.gz"));
}

/** حجم مجلد بالميغابايت (للاستهلاك مقابل السعة). */
export function dirSizeMb(path: string): number {
  try {
    let total = 0;
    const walk = (item: string) => {
      const info = statSync(item);
      if (info.isDirectory()) for (const child of fs.readdirSync(item)) walk(`${item}/${child}`);
      else total += info.size;
    };
    walk(path);
    return Math.round((total / (1024 * 1024)) * 10) / 10;
  } catch {
    return 0;
  }
}
