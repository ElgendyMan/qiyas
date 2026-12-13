import type { FastifyPluginAsync } from "fastify";
import { ERROR_CODES } from "@qiyas/contracts";
import { requireActiveCompany, requireRole } from "../../app/plugins/auth.js";
import { DomainError } from "../../shared/domain-error.js";
import { getCompanySettings, inviteMember, listMembers, updateCompany, updateMemberStatus } from "./company.service.js";
import { inviteMemberSchema, updateCompanySchema, updateMemberSchema } from "./company.schemas.js";
import { readFileBytes, storeFile } from "../files/files.service.js";

export interface CompanyRoutesOptions {
  storageDir: string;
  webBaseUrl: string;
}

const OWNER = () => [requireRole("owner"), requireActiveCompany];

/** مسارات الشركة والفريق — الشركة دائمًا «me» من الجلسة، ومعرفات الأعضاء تُفحص عضويتها فتعود 404 عبر المستأجرين. */
export const companyRoutes: FastifyPluginAsync<CompanyRoutesOptions> = async (app, options) => {
  const deps = () => ({ pool: app.pgPool!, webBaseUrl: options.webBaseUrl });

  app.get("/companies/me", { preHandler: [app.authenticate, requireRole("owner")] }, async (request) => getCompanySettings(app.pgPool!, request.authUser!.companyId));

  app.patch("/companies/me", { preHandler: [app.authenticate, ...OWNER()], schema: updateCompanySchema }, async (request) =>
    updateCompany(app.pgPool!, { companyId: request.authUser!.companyId, actorId: request.authUser!.userId, patch: request.body as never }),
  );

  app.post("/companies/me/logo", { preHandler: [app.authenticate, ...OWNER()], bodyLimit: 1024 * 1024 }, async (request, reply) => {
    const mime = (request.headers["content-type"] ?? "").split(";")[0].trim();
    // (المرحلة 3) الشعار PNG فقط: SVG مستند نشط يفتح باب XSS بمعرّف ومحتوى مضمّن
    if (mime !== "image/png") {
      throw new DomainError(ERROR_CODES.VALIDATION, { fields: ["logo"] });
    }
    // توقيع PNG الحقيقي: بلا تزوير امتداد أو ترويسة
    if (!(request.body as Buffer).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      throw new DomainError(ERROR_CODES.VALIDATION, { fields: ["logo"] });
    }
    const settings = await getCompanySettings(app.pgPool!, request.authUser!.companyId);
    const file = await storeFile(app.pgPool!, {
      companyId: request.authUser!.companyId,
      uploadedBy: request.authUser!.userId,
      kind: "logo",
      bytes: request.body as Buffer,
      mime,
      storageDir: options.storageDir,
    });
    await app.pgPool!.query("UPDATE companies SET logo_file_id = $2, updated_at = now() WHERE id = $1", [request.authUser!.companyId, file.id]);
    reply.status(201);
    return { logo_url: `/api/companies/${settings.slug}/logo` };
  });

  // عام: الشعار يظهر لصفحة تعريف المتقدم (US-R1، المعلم الثالث) وللمعاينة في الإعدادات
  app.get("/companies/:slug/logo", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const company = (await app.pgPool!.query("SELECT logo_file_id FROM companies WHERE slug = $1", [slug])).rows[0];
    if (!company?.logo_file_id) throw new DomainError(ERROR_CODES.NOT_FOUND);
    const stored = await readFileBytes(app.pgPool!, options.storageDir, company.logo_file_id);
    if (!stored) throw new DomainError(ERROR_CODES.NOT_FOUND);
    reply.header("content-type", stored.mime);
    reply.header("cache-control", "private, max-age=300");
    return stored.bytes;
  });

  app.get("/companies/me/users", { preHandler: [app.authenticate, requireRole("owner")] }, async (request) => listMembers(app.pgPool!, request.authUser!.companyId));

  app.post("/companies/me/users", { preHandler: [app.authenticate, ...OWNER()], schema: inviteMemberSchema }, async (request, reply) => {
    const result = await inviteMember(deps(), { companyId: request.authUser!.companyId, actorId: request.authUser!.userId, body: request.body as never });
    reply.status(201);
    return result;
  });

  app.patch("/users/:id", { preHandler: [app.authenticate, ...OWNER()], schema: updateMemberSchema }, async (request) =>
    updateMemberStatus(deps(), { companyId: request.authUser!.companyId, actorId: request.authUser!.userId, memberId: (request.params as { id: string }).id, body: request.body as never }),
  );
};
