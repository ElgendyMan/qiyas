import type { HealthzResponse, ReadyzResponse } from "@qiyas/contracts";
import type { FastifyInstance } from "fastify";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  /** الصحة: هل العملية حية؟ لا تلمس القاعدة ولا أي تبعية. */
  app.get("/healthz", async (): Promise<HealthzResponse> => ({ status: "ok" }));

  /** الجاهزية: هل الخدمة قادرة على الخدمة؟ تلمس القاعدة، وتعيد 503 إذا غابت أو رفضت. */
  app.get("/readyz", async (_request, reply): Promise<ReadyzResponse> => {
    if (!app.pgPool) {
      reply.status(503);
      return { status: "unavailable", checks: { database: "unavailable" } };
    }
    try {
      await app.pgPool.query("SELECT 1");
      return { status: "ok", checks: { database: "ok" } };
    } catch {
      reply.status(503);
      return { status: "unavailable", checks: { database: "unavailable" } };
    }
  });
}
