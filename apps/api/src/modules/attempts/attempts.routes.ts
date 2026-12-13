/** مسارات دخول المتقدم — عامة بلا جلسة (US-R1): التعريف، التعرف، البدء، حالة المحاولة، حفظ الإجابات والتسليم (US-R4 إلى R8)، وإشارات الجلسة (US-R7). */
import type { FastifyPluginAsync } from "fastify";
import type {
  ApplyIdentity,
  ApplyIdentityRequest,
  ApplyIntro,
  AttemptEventResponse,
  AttemptEventTypeName,
  AttemptState,
  SaveAnswerRequest,
  SaveAnswerResponse,
  StartAttemptRequest,
  SubmitAttemptResponse,
} from "@qiyas/contracts";
import { applyIdentitySchema, attemptEventSchema, saveAnswerSchema, startAttemptSchema, submitAttemptSchema } from "./attempts.schemas.js";
import { applyIdentity, applyIntro, attemptState, recordEvent, saveAnswer, startAttempt, submitAttempt } from "./attempts.service.js";

export interface AttemptRoutesOptions {
  /** أساس رابط الواجهة: به يُبنى رابط لوحة النتائج في بريد إشعار التسليم (US-C11). */
  webBaseUrl: string;
}

export const attemptRoutes: FastifyPluginAsync<AttemptRoutesOptions> = async (app, options) => {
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

  app.get("/attempts/:token", async (request): Promise<AttemptState> => attemptState(app.pgPool!, token(request), options.webBaseUrl));

  // حفظ إجابة (US-R6): متكرر الأثر بأمان، ولكل اختيار نداء — حد أوسع له وحده
  app.put("/attempts/:token/answers/:questionId", { schema: saveAnswerSchema, config: { rateLimit: { max: 240, timeWindow: "1 minute" } } }, async (request): Promise<SaveAnswerResponse> =>
    saveAnswer(app.pgPool!, token(request), (request.params as { questionId: string }).questionId, request.body as SaveAnswerRequest, options.webBaseUrl),
  );

  // التسليم النهائي (US-R8): مصحح لاختبار موضوعي، وإلا بانتظار مراجعة المقالات (القاعدة 6)
  app.post("/attempts/:token/submit", { schema: submitAttemptSchema }, async (request): Promise<SubmitAttemptResponse> =>
    submitAttempt(app.pgPool!, token(request), options.webBaseUrl),
  );

  // إشارات الجلسة كثيرة بطبيعتها: حد أوسع من حد المنصة العام لهذا المسار وحده
  app.post("/attempts/:token/events", { schema: attemptEventSchema, config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    reply.status(201);
    return recordEvent(app.pgPool!, token(request), (request.body as { type: AttemptEventTypeName }).type, options.webBaseUrl) as Promise<AttemptEventResponse>;
  });
};
