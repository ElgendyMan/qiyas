/** مسارات الدعوات (US-C9): دفعة للصق أو CSV، قائمة مع العدادات، معاينة النص، وإعادة إرسال فردي — للمالك ومسؤول الموارد. */
import type { FastifyPluginAsync } from "fastify";
import type {
  InvitationListQuery,
  InvitationListResponse,
  InvitationPreview,
  ResendInvitationRequest,
  ResendInvitationResponse,
  SendInvitationsRequest,
  SendInvitationsResponse,
} from "@qiyas/contracts";
import { requireActiveCompany, requireRole } from "../../app/plugins/auth.js";
import { fieldError } from "../../shared/field-error.js";
import type { Actor } from "../tests/tests.service.js";
import { invitationPreviewSchema, listInvitationsSchema, sendInvitationsSchema } from "./invitations.schemas.js";
import { invitationPreview, listInvitations, resendInvitation, sendInvitations } from "./invitations.service.js";

export interface SharingPluginOptions {
  webBaseUrl: string;
}

export const invitationRoutes: FastifyPluginAsync<SharingPluginOptions> = async (app, options) => {
  // المصادقة قبل أي وصول إلى القاعدة؛ والمالك ومسؤول الموارد لهما المسارات نفسها
  const MEMBER = () => [app.authenticate, requireRole("owner", "hr"), requireActiveCompany];
  const actor = (request: { authUser?: { companyId: string; userId: string } }): Actor => ({
    companyId: request.authUser!.companyId,
    actorId: request.authUser!.userId,
  });
  const id = (request: { params?: unknown }) => (request.params as { id: string }).id;

  app.post("/tests/:id/invitations", { preHandler: MEMBER(), schema: sendInvitationsSchema }, async (request, reply) => {
    const result = await sendInvitations(app.pgPool!, actor(request), id(request), request.body as SendInvitationsRequest, options.webBaseUrl);
    reply.status(201);
    return result as SendInvitationsResponse;
  });

  // قائمة الدعوات مع عدادات الحالات الخمس
  app.get("/tests/:id/invitations", { preHandler: MEMBER(), schema: listInvitationsSchema }, async (request): Promise<InvitationListResponse> =>
    listInvitations(app.pgPool!, request.authUser!.companyId, id(request), request.query as InvitationListQuery),
  );

  // معاينة نص الرسالة قبل الإرسال — النص نفسه الذي سيصل (US-C9)
  app.get("/tests/:id/invitations/preview", { preHandler: MEMBER(), schema: invitationPreviewSchema }, async (request): Promise<InvitationPreview> =>
    invitationPreview(app.pgPool!, request.authUser!.companyId, id(request), (request.query as { locale?: "ar" | "en" }).locale, options.webBaseUrl),
  );

  // إعادة الإرسال الفردي: الجسم كله اختياري (لغة الرسالة المعادة)، فيُفحص يدًا ليقبل طلبًا بلا جسم
  app.post("/invitations/:id/resend", { preHandler: MEMBER() }, async (request) => {
    const raw = request.body as unknown;
    if (raw !== undefined && (typeof raw !== "object" || raw === null || Array.isArray(raw))) {
      throw fieldError([{ field: "locale", message_ar: "اختر لغة الرسالة: العربية أو الإنجليزية.", message_en: "Choose the email language: Arabic or English." }]);
    }
    const locale = (raw as ResendInvitationRequest | undefined)?.locale;
    if (locale !== undefined && locale !== "ar" && locale !== "en") {
      throw fieldError([{ field: "locale", message_ar: "اختر لغة الرسالة: العربية أو الإنجليزية.", message_en: "Choose the email language: Arabic or English." }]);
    }
    return resendInvitation(app.pgPool!, actor(request), id(request), locale, options.webBaseUrl);
  });
};
