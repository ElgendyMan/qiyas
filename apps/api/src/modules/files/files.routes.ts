import { ERROR_CODES } from "@qiyas/contracts";
import { verifyFileLink } from "@qiyas/core";
import type { FastifyPluginAsync } from "fastify";
import { DomainError } from "../../shared/domain-error.js";
import { readFileBytes } from "./files.service.js";

export interface FileRoutesOptions {
  storageDir: string;
  signedSecret: string;
}

/**
 * تحميل ملف برابط موقّع (US-C16 و9.2): بلا جلسة — التوقيع نفسه هو التصريح،
 * وينتهي بعد 15 دقيقة من إصداره فلا يعمل الرابط بعدها. المنتهي أو المعبث به 410 موحد.
 */
export const fileRoutes: FastifyPluginAsync<FileRoutesOptions> = async (app, options) => {
  app.get("/files/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const { exp, sig } = request.query as { exp?: string; sig?: string };
    if (!verifyFileLink(options.signedSecret, id, exp, sig)) throw new DomainError(ERROR_CODES.LINK_EXPIRED);
    const stored = await readFileBytes(app.pgPool!, options.storageDir, id);
    if (!stored) throw new DomainError(ERROR_CODES.NOT_FOUND);
    reply.header("content-type", stored.mime);
    reply.header("cache-control", "private, no-store");
    if (stored.filename) reply.header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(stored.filename)}`);
    return stored.bytes;
  });
};
