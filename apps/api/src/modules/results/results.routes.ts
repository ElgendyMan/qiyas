import type { FastifyPluginAsync } from "fastify";
import type { NotificationMuteRequest, ReviewGradeRequest } from "@qiyas/contracts";
import { requireActiveCompany, requireRole } from "../../app/plugins/auth.js";
import { attemptReport, editReviewGrade, gradeReview, listComparison, reviewQueue, setNotificationMute } from "./results.service.js";
import { notificationMuteSchema, reviewGradeSchema } from "./results.schemas.js";

const id = (request: { params?: unknown }) => (request.params as { id: string }).id;

/** النتائج والمراجعة (US-C11 إلى US-C14) — للمالك ومسؤول الموارد في الشركة المفعّلة. */
export const resultRoutes: FastifyPluginAsync = async (app) => {
  const MEMBER = () => [app.authenticate, requireRole("owner", "hr"), requireActiveCompany];

  // جدول المقارنة (US-C14): وقت الخادم في ترويسة يقارن به العميل ساعته فيحسب الوقت المتبقي تقديريًا (US-C11)،
  // وحالة كتم إشعارات هذا الاختبار للعضو الحالي
  app.get("/tests/:id/attempts", { preHandler: MEMBER() }, async (request, reply) => {
    reply.header("x-server-time", new Date().toISOString());
    const muted = (
      await app.pgPool!.query("SELECT 1 FROM test_notification_mutes WHERE company_id = $1 AND test_id = $2 AND user_id = $3", [
        request.authUser!.companyId,
        id(request),
        request.authUser!.userId,
      ])
    ).rows[0];
    reply.header("x-notification-muted", muted ? "1" : "0");
    return listComparison(app.pgPool!, request.authUser!.companyId, id(request));
  });

  app.get("/attempts/:id/report", { preHandler: MEMBER() }, async (request) =>
    attemptReport(app.pgPool!, request.authUser!.companyId, id(request)),
  );

  app.get("/reviews/queue", { preHandler: MEMBER() }, async (request) => reviewQueue(app.pgPool!, request.authUser!.companyId));

  app.patch("/answers/:id/review", { preHandler: MEMBER(), schema: reviewGradeSchema }, async (request) =>
    gradeReview(app.pgPool!, {
      companyId: request.authUser!.companyId,
      reviewerId: request.authUser!.userId,
      answerId: id(request),
      pointsEarned: (request.body as ReviewGradeRequest).points_earned,
    }),
  );

  // (المرحلة 4-د) تعديل درجة مقالي بعد حفظها: للمالك فقط (تدقيق مستقل answer.review-edit بإعادة حساب)
  app.patch("/answers/:id/review-edit", { preHandler: [app.authenticate, requireRole("owner"), requireActiveCompany], schema: reviewGradeSchema }, async (request) =>
    editReviewGrade(app.pgPool!, {
      companyId: request.authUser!.companyId,
      reviewerId: request.authUser!.userId,
      answerId: id(request),
      pointsEarned: (request.body as ReviewGradeRequest).points_earned,
    }),
  );

  app.patch("/tests/:id/notification-mute", { preHandler: MEMBER(), schema: notificationMuteSchema }, async (request) =>
    setNotificationMute(app.pgPool!, {
      companyId: request.authUser!.companyId,
      userId: request.authUser!.userId,
      testId: id(request),
      muted: (request.body as NotificationMuteRequest).muted,
    }),
  );
};
