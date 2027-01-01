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

/** نسخة حديثة مكتملة موجودة؟ اسم ملف النسخ qiyas-YYYYMMDD-HHMMSS.sql.gz (infra/deploy/backup.sh).
 * نافذة 26 ساعة متداولة من طابع الملف لا يوم تقويم: نسخة كل 6 ساعات (BACKUP_INTERVAL_SEC) تعبر
 * منتصف الليل فلا يعلن المراقب فشلًا كاذبًا بين آخر نسخة والتالية، والساعتان الزائدتان فوق
 * دورة النسخ هامش أمان لتأخر النسخة أو تعطل لحظي — نسخة عمرها 25 ساعة تعني تعطلًا حقيقيًا
 * لا إزعاجًا كل خمس دقائق (P2 من تدقيق المراجعة).
 * (P1-04 من مراجعة الإنتاج) تُعد النسخة فقط بعلامة اكتمالها qiyas-<الطابع>.complete التي يكتبها
 * backup.sh آخر خطوة بعد القاعدة والملفات والجرد: ملف القاعدة وحده قد يبقى بعد فشل أرشفة الملفات
 * فلا يُعلن نجاح أخضر لنسخة ناقصة. */
export function hasRecentBackup(filenames: readonly string[], now: Date, windowMs = 26 * 60 * 60_000): boolean {
  return filenames.some((name) => {
    const stamp = /^qiyas-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.sql\.gz$/.exec(name);
    if (!stamp) return false;
    if (!filenames.includes(name.replace(/\.sql\.gz$/, ".complete"))) return false;
    const [, y, mo, d, h, mi, s] = stamp;
    const at = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
    return now.getTime() - at >= 0 && now.getTime() - at <= windowMs;
  });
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

/** هل يُرسل هذا التنبيه الآن؟ منع تكرار التنبيه نفسه كل خمس دقائق (P4 من تدقيق المراجعة):
 * المراقب يعمل كل خمس دقائق، وعطل مستمر (خدمة ساقطة مثلًا) كان سيصبّ نفس الرسالة على القناة
 * كل خمس دقائق. بصمة التنبيهات تُحفظ في ملف حالة (ALERT_STATE_FILE): البصمة نفسها داخل نافذة
 * الكتم لا تُرسل، وتغيّرها أو انقضاء النافذة يرسل من جديد — فالعطل المستمر يُذكَّر كل نافذة
 * لا يُنسى. بلا ملف حالة أو بلا قدرة على الكتابة يُرسل دائمًا (الفشل يفتح لا يُسكت).
 * الوقت المحفوظ وقت أول إرسال للبصمة لا كل فحص: وإلا ما انتهت النافذة أبدًا. */
export function shouldSendAlert(signature: string, now: Date, stateFile: string | undefined, muteMs = 6 * 60 * 60_000): boolean {
  if (!stateFile) return true;
  let previous: { signature?: string; at?: number } = {};
  try {
    previous = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { signature?: string; at?: number };
  } catch {
    // بلا حالة سابقة (أول تشغيل أو ملف تالف): أرسل
  }
  const same = previous.signature === signature && typeof previous.at === "number" && now.getTime() - previous.at < muteMs;
  const at = same && typeof previous.at === "number" ? previous.at : now.getTime();
  try {
    fs.writeFileSync(stateFile, JSON.stringify({ signature, at }));
  } catch {
    return true;
  }
  return !same;
}
