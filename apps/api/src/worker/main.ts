/** نقطة دخول العامل الخلفي: دورة مسح مستمرة بفاصل قابل للضبط، وإيقاف أصل عند الإشارة. */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { maskEmail } from "@qiyas/core";
import { createPool } from "@qiyas/db";
import { readConfig } from "../app/config.js";
import { buildLogger } from "../app/logger.js";
import { renderEmail } from "../shared/email-templates.js";
import { sendSmtpMail } from "../shared/smtp.js";
import { closeExpiredAttempts, closeExpiredInvitations, processEmailQueue, purgeOldConfirmEvents, purgeUnconfirmedCandidates, reclaimStuckSending, type SendEmail, scrubSentPayloads } from "./sweepers.js";

const config = readConfig();
if (!config.databaseUrl) {
  console.error("العامل الخلفي يحتاج DATABASE_URL");
  process.exit(1);
}

const logger = buildLogger(config.logLevel, undefined, config.logFile);
const pool = createPool(config.databaseUrl);
// اتصال خمول ينكسر عند اضطراب القاعدة؛ بلا مستمع يسقط العامل بجملة unhandled error
pool.on("error", (err) => {
  logger.error({ err }, "idle database client error");
});
let running = true;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    running = false;
  });
}

/** مزود البريد من الإعداد: smtp يرسل بخادم حقيقي (التحضير والإنتاج)، وfile يكتب الرسالة كاملة (فحص تسليم آلي)، وconsole يسجل مقنَّعًا. */
const senderFor = (): SendEmail => {
  if (config.emailProvider === "smtp") {
    // تجاوزات التطوير صريحة ورفضها فحص الإقلاع في الإنتاج (config.ts)
    const devBypass = config.appEnv === "development";
    return async (row) => {
      const mail = renderEmail(row.template, row.payload);
      await sendSmtpMail({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure,
        user: config.smtpUser,
        pass: config.smtpPass,
        from: config.smtpFrom,
        to: row.to_email,
        subject: mail.subject,
        body: mail.body,
        // معرف الرسالة ثابت لكل صف: كل محاولات الصف تحمل Message-ID نفسه فلا تُعد رسالة جديدة
        messageId: `${row.id}@${config.smtpEhloName}`,
        ehloName: config.smtpEhloName,
        allowInsecureTls: devBypass,
        allowInsecureAuth: devBypass,
      });
      logger.info({ to: maskEmail(row.to_email), template: row.template }, "email sent (smtp provider)");
    };
  }
  if (config.emailProvider === "file") {
    mkdirSync(config.emailOutboxDir, { recursive: true });
    let sequence = 0;
    return async (row) => {
      const mail = renderEmail(row.template, row.payload);
      const sentAt = new Date();
      const name = `${sentAt.toISOString()}-${String((sequence += 1)).padStart(4, "0")}-${row.id}-${row.template}.json`;
      const target = join(config.emailOutboxDir, name);
      // الكتابة باسم مؤقت ثم إعادة تسمية: فلا يُقرأ ملف نصف مكتوب
      writeFileSync(`${target}.tmp`, JSON.stringify({ to: row.to_email, template: row.template, ...mail, payload: row.payload, sent_at: sentAt.toISOString() }, null, 2));
      renameSync(`${target}.tmp`, target);
    };
  }
  return async (row) => {
    logger.info({ to: maskEmail(row.to_email), template: row.template, subject: renderEmail(row.template, row.payload).subject }, "email sent (console provider)");
  };
};

const send: SendEmail = senderFor();

let ticks = 0;
async function tick(): Promise<void> {
  ticks += 1;
  const invitations = await closeExpiredInvitations(pool);
  const attempts = await closeExpiredAttempts(pool, config.webBaseUrl);
  const stuck = await reclaimStuckSending(pool);
  if (invitations || attempts || stuck) logger.info({ invitations, attempts, stuck }, "sweep closed expired");
  if (config.emailProvider !== "none") {
    const result = await processEmailQueue(pool, send, (row, error, fatal) => {
      // الصف المعطوب يُنبَّه عليه ولا يوقف بقية الطابور (المرحلة 1: عزل أخطاء المحاولات)
      logger.error({ id: row.id, to: maskEmail(row.to_email), template: row.template, fatal, err: String((error as Error)?.message).slice(0, 300) }, "email row failed");
    });
    if (result.processed) logger.info({ ...result }, "email queue processed");
    // بعد الحالة النهائية: تمسح الروابط والرموز من الحمولات (لا تظل روابط حية في سجل البريد)
    const scrubbed = await scrubSentPayloads(pool);
    if (scrubbed) logger.info({ scrubbed }, "sent payloads scrubbed");
  }
  // (P1-06 وP1-07) مرة كل ساعة تقريبًا (كل ٧٢٠ دورة من ٥ ث): محو المتقدمين غير المكتملين بعد ٢٤ ساعة
  // وأحداث إرسال الأكواد خارج نافذة الحدود — بيانات شخصية بلا غرض قائم لا تبقى
  if (ticks % 720 === 0) {
    const purgedCandidates = await purgeUnconfirmedCandidates(pool);
    const purgedEvents = await purgeOldConfirmEvents(pool);
    if (purgedCandidates || purgedEvents) logger.info({ purgedCandidates, purgedEvents }, "privacy purge removed stale candidate rows and old confirm events");
  }
  // نبضة أولى عند الإقلاع ثم كل ستين دورة (المراقبة 7.3): غيابها عشر دقائق يعني أن العامل توقف عن العمل؛
  // النبضة الأولى فورية فتُثبت «العملية حية وتنجز دوراتها» من الإقلاع لا بعد خمس دقائق
  if (ticks === 1 || ticks % 60 === 0) logger.info({ tick: ticks, pid: process.pid }, "worker heartbeat");
}

while (running) {
  try {
    await tick();
  } catch (error) {
    logger.error({ err: error }, "worker tick failed");
  }
  await new Promise((resolve) => setTimeout(resolve, config.workerIntervalMs));
}

logger.info("worker stopped");
await pool.end();
