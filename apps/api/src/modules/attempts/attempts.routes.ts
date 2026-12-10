/** مسارات دخول المتقدم — عامة بلا جلسة (US-R1): التعريف، التعرف، البدء، حالة المحاولة، وإشارات الجلسة (US-R7). */
import type { FastifyPluginAsync } from "fastify";
import type { ApplyIdentity, ApplyIdentityRequest, ApplyIntro, AttemptEventResponse, AttemptEventTypeName, AttemptState, StartAttemptRequest } from "@qiyas/contracts";
import { applyIdentitySchema, attemptEventSchema, startAttemptSchema } from "./attempts.schemas.js";
import { applyIdentity, applyIntro, attemptState, recordEvent, startAttempt } from "./attempts.service.js";

export const attemptRoutes: FastifyPluginAsync = async (app) => {
  const token = (request: { params?: unknown }) => (request.params as { token: string }).token;

  // صفحة التعريف: فتح الرابط كافٍ للوصول إليها (لا تسجيل ولا كلمة مرور)
  app.get("/apply/:token", async (request): Promise<ApplyIntro> => applyIntro(app.pgPool!, token(request)));

  // خطوة التعرف لمن دخل من رابط عام
  app.post("/apply/:token/identity", { schema: applyIdentitySchema }, async (request): Promise<ApplyIdentity> =>
    applyIdentity(app.pgPool!, token(request), request.body as ApplyIdentityRequest),
  );

  // 201 لمحاولة جديدة، و200 لاستكمال محاولة جارة
  app.post("/attempts/start", { schema: startAttemptSchema }, async (request, reply) => {
    const result = await startAttempt(app.pgPool!, request.body as StartAttemptRequest);
    reply.status(result.statusCode);
    return result.body;
  });

  app.get("/attempts/:token", async (request): Promise<AttemptState> => attemptState(app.pgPool!, token(request)));

  // إشارات الجلسة كثيرة بطبيعتها: حد أوسع من حد المنصة العام لهذا المسار وحده
  app.post("/attempts/:token/events", { schema: attemptEventSchema, config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    reply.status(201);
    return recordEvent(app.pgPool!, token(request), (request.body as { type: AttemptEventTypeName }).type) as Promise<AttemptEventResponse>;
  });
};
