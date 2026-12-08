import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";
import type { Pool } from "pg";
import { createPool } from "@qiyas/db";

export interface DbPluginOptions {
  /** إن غاب الرابط لا يُنشأ تجمع، وتظل نقطتا الصحة تعملان (الجاهزية تعيد 503). */
  url?: string;
}

declare module "fastify" {
  interface FastifyInstance {
    pgPool: Pool | undefined;
  }
}

/** fastify-plugin يكسر التغليف حتى يرى المسارات pgPool من الجذر — بدونه يبقى التجمع محبوسًا في نطاق البلجن (اكتشفه التشغيل الحي للمعلم صفر). */
export const dbPlugin: FastifyPluginAsync<DbPluginOptions> = fp(async (app: FastifyInstance, options: DbPluginOptions) => {
  if (!options.url) {
    app.decorate("pgPool", undefined);
    return;
  }
  const pool = createPool(options.url);
  // اتصال الخمول ينكسر عند موت القاعدة؛ بلا مستمع للحدث يسقط حدث error العملية كلها
  // (اكتشفه التشغيل الحي: إيقاف القاعدة كان يُسقط الخدمة بدل أن تعيد الجاهزية 503)
  pool.on("error", (err) => {
    app.log.error({ err }, "idle database client error");
  });
  app.decorate("pgPool", pool);
  app.addHook("onClose", async () => {
    await pool.end();
  });
}, { name: "qiyas-db" });
