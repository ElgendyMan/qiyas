/** نقطة دخول العامل الخلفي: دورة مسح مستمرة بفاصل قابل للضبط، وإيقاف أصل عند الإشارة. */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildLogger } from "../app/logger.js";
import { readConfig } from "../app/config.js";
import { createPool } from "@qiyas/db";
import { maskEmail } from "@qiyas/core";
import { renderEmail } from "../shared/email-templates.js";
import { closeExpiredAttempts, closeExpiredInvitations, processEmailQueue, type SendEmail } from "./sweepers.js";

const config = readConfig();
if (!config.databaseUrl) {
  console.error("العامل الخلفي يحتاج DATABASE_URL");
  process.exit(1);
}

const logger = buildLogger(config.logLevel);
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

/** مزود البريد من الإعداد: console يسجل مقنَّعًا، وfile يكتب الرسالة كاملة (فحص تسليم الدعوات في بيئة الفحص). */
const senderFor = (): SendEmail => {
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

async function tick(): Promise<void> {
  const invitations = await closeExpiredInvitations(pool);
  const attempts = await closeExpiredAttempts(pool, config.webBaseUrl);
  if (invitations || attempts) logger.info({ invitations, attempts }, "sweep closed expired");
  if (config.emailProvider !== "none") {
    const result = await processEmailQueue(pool, send);
    if (result.processed) logger.info({ ...result }, "email queue processed");
  }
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
