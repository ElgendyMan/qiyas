/** نقطة دخول العامل الخلفي: دورة مسح مستمرة بفاصل قابل للضبط، وإيقاف أصل عند الإشارة. */
import { buildLogger } from "../app/logger.js";
import { readConfig } from "../app/config.js";
import { createPool } from "@qiyas/db";
import { maskEmail } from "@qiyas/core";
import { closeExpiredAttempts, closeExpiredInvitations, processEmailQueue } from "./sweepers.js";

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

/** إرسال وهمي لبيئة التطوير: يسجل الرسالة مقنَّعة ويعدها مرسلة. */
const consoleSender = async (row: { to_email: string; template: string }) => {
  logger.info({ to: maskEmail(row.to_email), template: row.template }, "email sent (console provider)");
};

async function tick(): Promise<void> {
  const invitations = await closeExpiredInvitations(pool);
  const attempts = await closeExpiredAttempts(pool);
  if (invitations || attempts) logger.info({ invitations, attempts }, "sweep closed expired");
  if (config.emailProvider === "console") {
    const result = await processEmailQueue(pool, consoleSender);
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
