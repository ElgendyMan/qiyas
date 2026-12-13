/** مسارات الروابط العامة (US-C10): إنشاء بسقف وانتهاء إلزاميين، قائمة، وإيقاف/استئناف — للمالك ومسؤول الموارد. */

import type { CreatedLink, CreateLinkRequest, LinkSummary, UpdateLinkRequest } from "@qiyas/contracts";
import type { FastifyPluginAsync } from "fastify";
import { requireActiveCompany, requireRole } from "../../app/plugins/auth.js";
import type { Actor } from "../tests/tests.service.js";
import { createLinkSchema, updateLinkSchema } from "./links.schemas.js";
import { createLink, listLinks, updateLink } from "./links.service.js";

export interface LinkPluginOptions {
  webBaseUrl: string;
}

export const linkRoutes: FastifyPluginAsync<LinkPluginOptions> = async (app, options) => {
  // المصادقة قبل أي وصول إلى القاعدة؛ والمالك ومسؤول الموارد لهما المسارات نفسها
  const MEMBER = () => [app.authenticate, requireRole("owner", "hr"), requireActiveCompany];
  const actor = (request: { authUser?: { companyId: string; userId: string } }): Actor => ({
    companyId: request.authUser!.companyId,
    actorId: request.authUser!.userId,
  });
  const id = (request: { params?: unknown }) => (request.params as { id: string }).id;

  // رابط جديد: عنوانه يُعاد هنا مرة واحدة فقط
  app.post("/tests/:id/links", { preHandler: MEMBER(), schema: createLinkSchema }, async (request, reply) => {
    const link = await createLink(app.pgPool!, actor(request), id(request), request.body as CreateLinkRequest, options.webBaseUrl);
    reply.status(201);
    return link as CreatedLink;
  });

  app.get("/tests/:id/links", { preHandler: MEMBER() }, async (request): Promise<LinkSummary[]> => listLinks(app.pgPool!, request.authUser!.companyId, id(request)));

  // إيقاف فوري واستئناف
  app.patch("/links/:id", { preHandler: MEMBER(), schema: updateLinkSchema }, async (request) =>
    updateLink(app.pgPool!, actor(request), id(request), request.body as UpdateLinkRequest),
  );
};
