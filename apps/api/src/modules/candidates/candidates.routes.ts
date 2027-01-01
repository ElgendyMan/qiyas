import type { FastifyPluginAsync } from "fastify";
import { requireActiveCompany, requireRole } from "../../app/plugins/auth.js";
import { fieldError } from "../../shared/field-error.js";
import { stageChangeSchema } from "./candidates.schemas.js";
import { candidateProfile, changeStage, cvDownloadUrl, deleteCandidate, uploadCv } from "./candidates.service.js";

export interface CandidateRoutesOptions {
  storageDir: string;
  /** سر توقيع روابط التحميل (US-C16): مشتق من سر الجلسات بـHKDF (config.ts) فلا يُستخدم سر واحد لغرضين. */
  signedSecret: string;
}

const CV_MIMES = new Set(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]);
/** توقيع المحتوى الحقيقي لكل نوع مقبول: PDF يبدأ `%PDF-` وDOCX حاوية ZIP تبدأ `PK\x03\x04`.
 * ترويسة content-type من العميل قابلة للتزوير (الشعار يُفحص بتوقيع PNG الحقيقي على مثالها). */
const CV_SIGNATURES: Record<string, (bytes: Buffer) => boolean> = {
  "application/pdf": (bytes) => bytes.subarray(0, 5).toString("latin1") === "%PDF-",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (bytes) => bytes.subarray(0, 4).toString("latin1") === "PK\x03\x04",
};
const id = (request: { params?: unknown }) => (request.params as { id: string }).id;

/** ملف المتقدم وخط القرار (US-C15 وUS-C16) — للمالك ومسؤول الموارد؛ الحذف النهائي للمالك وحده. */
export const candidateRoutes: FastifyPluginAsync<CandidateRoutesOptions> = async (app, options) => {
  const MEMBER = () => [app.authenticate, requireRole("owner", "hr"), requireActiveCompany];
  const OWNER = () => [app.authenticate, requireRole("owner"), requireActiveCompany];

  app.get("/candidates/:id", { preHandler: MEMBER() }, async (request) => candidateProfile(app.pgPool!, request.authUser!.companyId, id(request)));

  app.patch("/candidates/:id/stage", { preHandler: MEMBER(), schema: stageChangeSchema }, async (request) =>
    changeStage(app.pgPool!, {
      companyId: request.authUser!.companyId,
      actorId: request.authUser!.userId,
      actorName: request.authUser!.name,
      candidateId: id(request),
      toStage: (request.body as { to_stage: never }).to_stage,
      note: (request.body as { note?: string | null }).note,
    }),
  );

  app.post("/candidates/:id/cv", { preHandler: MEMBER(), bodyLimit: 5 * 1024 * 1024 }, async (request, reply) => {
    const mime = (request.headers["content-type"] ?? "").split(";")[0].trim();
    const bytes = request.body as Buffer;
    if (!CV_MIMES.has(mime) || !CV_SIGNATURES[mime]?.(bytes)) {
      throw fieldError([{ field: "cv", message_ar: "السيرة بصيغة PDF أو DOCX فقط.", message_en: "The CV must be a PDF or DOCX file." }]);
    }
    reply.status(201);
    return uploadCv(app.pgPool!, options.storageDir, {
      companyId: request.authUser!.companyId,
      uploaderId: request.authUser!.userId,
      candidateId: id(request),
      bytes: request.body as Buffer,
      mime,
      filename: (request.query as { filename?: string }).filename,
    });
  });

  app.get("/candidates/:id/cv-url", { preHandler: MEMBER() }, async (request) =>
    cvDownloadUrl(app.pgPool!, options.signedSecret, { companyId: request.authUser!.companyId, candidateId: id(request) }),
  );

  app.delete("/candidates/:id", { preHandler: OWNER() }, async (request) =>
    deleteCandidate(app.pgPool!, options.storageDir, {
      companyId: request.authUser!.companyId,
      actorId: request.authUser!.userId,
      candidateId: id(request),
    }),
  );
};
