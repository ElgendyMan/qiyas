/** نقطة دخول الخدمة: تُنشئ التطبيق وتستمع، وتغلق أصلًا عند إشارة الإيقاف. */

import { readConfig } from "./app/config.js";
import { createApp } from "./app/createApp.js";

const config = readConfig();
const app = await createApp({ config });

await app.listen({ port: config.port, host: config.host });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    app.log.info({ signal }, "shutting down");
    await app.close();
    process.exit(0);
  });
}
