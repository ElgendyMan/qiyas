/** أداة المشغّل: المراقبة والتنبيهات (خطة 7.3) — سبعة مؤشرات، كل مؤشر فاشل يطلق تنبيهًا ويرمي رمز خروج 1.
 * الاستخدام: DATABASE_URL=... pnpm --filter @qiyas/api cli:monitor
 * اختياري بالإعدادات: MONITOR_BASE_URL (جاهزية الخدمة، الافتراضي http://localhost:8080)،
 * MONITOR_LOG_FILE (سجل الخدمة: أخطاء 5xx وزمن الحفظ)، MONITOR_WORKER_LOG (نبضة العامل)،
 * MONITOR_BACKUP_DIR (نسخة اليوم)، MONITOR_STORAGE_DIR (استهلاك التخزين)، MONITOR_CAPACITY_MB (السعة).
 * المؤشرات التي بلا إعدادها تُقفز بذكر ذلك — فلا تنبيهات كاذبة في بيئات بلا سجلات. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createPool } from "@qiyas/db";
import { dirSizeMb, hasBackupOfToday, type LogLine, lastHeartbeatAge, parseLogLine, percentile95, trafficInWindow } from "./monitor-lib.js";

const env = process.env;
const BASE_URL = env.MONITOR_BASE_URL ?? "http://localhost:8080";
const LOG_FILE = env.MONITOR_LOG_FILE;
const WORKER_LOG = env.MONITOR_WORKER_LOG;
const BACKUP_DIR = env.MONITOR_BACKUP_DIR;
const STORAGE_DIR = env.MONITOR_STORAGE_DIR;
const CAPACITY_MB = Number(env.MONITOR_CAPACITY_MB ?? 4096);
const WINDOW_MS = 5 * 60_000;
const SAVE_P95_LIMIT_MS = 400;
const WORKER_HEARTBEAT_LIMIT_MS = 10 * 60_000;
const QUEUE_AGE_LIMIT_MIN = 5;
const USAGE_ALERT_RATIO = 0.8;

const alerts: string[] = [];
const notes: string[] = [];
const say = (ok: boolean, name: string, detail: string) => {
  if (ok) console.log(`[OK] ${name} — ${detail}`);
  else {
    console.log(`[ALERT] ${name} — ${detail}`);
    alerts.push(name);
  }
};

function linesOf(file: string | undefined): LogLine[] {
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map(parseLogLine).filter((line): line is LogLine => line !== null);
}

// 1) جاهزية الخدمة: نقطة الجاهزية تفحص القاعدة (والتخزين في بيئة السحابة)
try {
  const res = await fetch(`${BASE_URL}/readyz`);
  const body = (await res.json().catch(() => null)) as { status?: string } | null;
  say(res.status === 200 && body?.status === "ok", "جاهزية الخدمة", `HTTP ${res.status} — ${body?.status ?? "بلا جسد"}`);
} catch (error) {
  say(false, "جاهزية الخدمة", `الخدمة لا تجيب على ${BASE_URL}/readyz: ${(error as Error).message}`);
}

// 2) أخطاء الخادم 5xx و3) زمن حفظ الإجابة — من سجل الخدمة في نافذة خمس دقائق
const apiLines = linesOf(LOG_FILE);
if (apiLines.length === 0) notes.push("بلا سجل خدمة (MONITOR_LOG_FILE) فقُفز مؤشرا 5xx وزمن الحفظ");
else {
  const traffic = trafficInWindow(apiLines, Date.now(), WINDOW_MS);
  const ratio = traffic.requests > 0 ? traffic.serverErrors / traffic.requests : 0;
  say(traffic.serverErrors === 0 || ratio <= 0.01, "أخطاء الخادم (5xx)", `${traffic.serverErrors} من ${traffic.requests} طلبًا في خمس دقائق (${(ratio * 100).toFixed(2)}%؛ الحد 1%)`);
  const p95 = percentile95(traffic.saveTimes);
  if (p95 === null) notes.push("لا حفظ إجابات في النافذة فلا عينة للمئين 95");
  else say(p95 < SAVE_P95_LIMIT_MS, "زمن حفظ الإجابة (المئين 95)", `${p95} مللي من ${traffic.saveTimes.length} حفظًا (الحد ${SAVE_P95_LIMIT_MS} مللي)`);
}

// 4) طابور البريد: أقدم رسالة منتظرة وأي رسالة فاشلة
const pool = createPool(env.DATABASE_URL ?? "");
const queue = (
  await pool.query(
    `SELECT (SELECT count(*)::int FROM email_log WHERE status = 'queued') AS queued,
            (SELECT count(*)::int FROM email_log WHERE status = 'failed') AS failed,
            (SELECT EXTRACT(EPOCH FROM (now() - MIN(created_at))) FROM email_log WHERE status = 'queued') AS oldest_sec`,
  )
).rows[0];
const oldestMinutes = Number(queue.oldest_sec ?? 0) / 60;
say(
  Number(queue.queued ?? 0) === 0 || oldestMinutes <= QUEUE_AGE_LIMIT_MIN,
  "طابور البريد",
  `${queue.queued} منتظرة (أقدمها ${oldestMinutes.toFixed(1)} دقيقة؛ الحد ${QUEUE_AGE_LIMIT_MIN}) و${queue.failed} فاشلة`,
);

// 5) نبضة العامل الخلفي
if (!WORKER_LOG) notes.push("بلا سجل عامل (MONITOR_WORKER_LOG) فقُفز مؤشر النبضة");
else {
  const age = lastHeartbeatAge(linesOf(WORKER_LOG), Date.now());
  say(age <= WORKER_HEARTBEAT_LIMIT_MS, "العامل الخلفي", age === Number.POSITIVE_INFINITY ? "لا نبضة في السجل" : `أحدث نبضة قبل ${(age / 60_000).toFixed(1)} دقيقة (الحد 10)`);
}

// 6) نسخة اليوم
if (!BACKUP_DIR) notes.push("بلا مجلد نسخ (MONITOR_BACKUP_DIR) فقُفز مؤشر النسخ الاحتياطي");
else {
  const files = existsSync(BACKUP_DIR) ? readdirSync(BACKUP_DIR) : [];
  say(hasBackupOfToday(files, new Date()), "النسخ الاحتياطي", files.length ? `أحدث ملفات النسخ: ${files.slice(-3).join("، ") || "مجلد فارغ"}` : "المجلد فارغ");
}

// 7) مساحة القاعدة والتخزين مقابل السعة
const dbSizeMb = Number((await pool.query("SELECT pg_database_size(current_database()) / (1024 * 1024) AS mb")).rows[0].mb);
const storageMb = STORAGE_DIR ? dirSizeMb(STORAGE_DIR) : 0;
const usedMb = Math.round((dbSizeMb + storageMb) * 10) / 10;
say(usedMb <= CAPACITY_MB * USAGE_ALERT_RATIO, "مساحة القاعدة والتخزين", `${usedMb} من ${CAPACITY_MB} ميغابايت (قاعدة ${dbSizeMb}${STORAGE_DIR ? ` + تخزين ${storageMb}` : ""}؛ التنبيه فوق 80%)`);
await pool.end();

for (const note of notes) console.log(`[SKIP] ${note}`);
if (alerts.length > 0) {
  console.log(`\nنتيجة المراقبة: ${alerts.length} تنبيهًا — ${alerts.join("؛ ")}`);
  // Slack reads "text", Discord reads "content".
  if (env.ALERT_WEBHOOK_URL) {
    const message = `Qiyas alert: ${alerts.join(" | ")}`;
    await fetch(env.ALERT_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: message, content: message }) })
      .catch((error: Error) => console.log(`alert webhook failed: ${error.message}`));
  }
  process.exit(1);
}
console.log("\nنتيجة المراقبة: كل المؤشرات سليمة");
