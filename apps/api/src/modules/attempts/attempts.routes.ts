/** مسارات دخول المتقدم — عامة بلا جلسة (US-R1): التعريف، التعرف، البدء، حالة المحاولة، حفظ الإجابات والتسليم (US-R4 إلى R8)، وإشارات الجلسة (US-R7). */

import type {
  ApplyIdentity,
  ApplyIdentityRequest,
  ApplyIntro,
  AttemptEventResponse,
  AttemptEventTypeName,
  AttemptState,
  ConfirmCodeResponse,
  SaveAnswerRequest,
  SaveAnswerResponse,
  StartAttemptRequest,
  SubmitAttemptResponse,
  VerifyConfirmCodeResponse,
} from "@qiyas/contracts";
import type { FastifyPluginAsync } from "fastify";
import { applyIdentitySchema, attemptEventSchema, saveAnswerSchema, startAttemptSchema, submitAttemptSchema } from "./attempts.schemas.js";
import { applyIdentity, applyIntro, attemptState, loadEntryPublic, recordEvent, saveAnswer, startAttempt, submitAttempt } from "./attempts.service.js";
import { requestConfirmCode, verifyConfirmCode } from "./confirm-code.js";

export interface AttemptRoutesOptions {
  /** أساس رابط الواجهة: به يُبنى رابط لوحة النتائج في بريد إشعار التسليم (US-C11). */
  webBaseUrl: string;
}

/** نداءات المحاولة بالرمز كثيرة بطبيعتها: حفظ لكل اختيار، وقراءة حالة عند فتح المحاولة وكل 30 ثانية، وتسليم —
 *  حد أوسع لها لكل عنوان من حد المنصة (30/د)؛ (س6، كشفه e2e) القراءة والتسليم كانا في حد المنصة،
 *  وكل متقدم يقرأ الحالة مرتين في الدقيقة فكل من خلف شبكة واحدة يُغلقون على بعضهم. */
const WIDE_ATTEMPT_LIMIT = { max: 240, timeWindow: "1 minute" };

/** Candidate entry: a whole office or campus can share one IP, so wider than the 30/min anonymous limit. */
const ENTRY_LIMIT = { max: 120, timeWindow: "1 minute" };

export const attemptRoutes: FastifyPluginAsync<AttemptRoutesOptions> = async (app, options) => {
  const token = (request: { params?: unknown }) => (request.params as { token: string }).token;

  // صفحة التعريف: فتح الرابط كافٍ للوصول إليها (لا تسجيل ولا كلمة مرور)
  app.get("/apply/:token", { config: { rateLimit: ENTRY_LIMIT } }, async (request): Promise<ApplyIntro> => applyIntro(app.pgPool!, token(request)));

  // خطوة التعرف لمن دخل من رابط عام
  app.post("/apply/:token/identity", { schema: applyIdentitySchema, config: { rateLimit: ENTRY_LIMIT } }, async (request): Promise<ApplyIdentity> =>
    applyIdentity(app.pgPool!, token(request), request.body as ApplyIdentityRequest),
  );

  // (المرحلة 2) كود تأكيد بريد الرابط العام: الطلب والتحقق — حدود صارمة لكل منهما
  app.post("/apply/:token/confirm-code", { config: { rateLimit: { max: 120, timeWindow: "1 hour" } } }, async (request): Promise<ConfirmCodeResponse> => {
    const body = (request.body ?? {}) as { candidate_email?: string };
    const entry = await loadEntryPublic(app.pgPool!, token(request), String((request.body as { candidate_email?: string } | null)?.candidate_email ?? ""));
    return requestConfirmCode(
      {
        pool: app.pgPool!,
        // الكود يسير عبر طابور البريد: حمولته {code} وتُمسح بعد الإرسال (المرحلة 1)
        sendCode: async (toEmail: string, code: string, companyName: string) => {
          await app.pgPool!.query(
            "INSERT INTO email_log (company_id, to_email, template, payload) VALUES ($1, $2, 'confirm-code', $3::jsonb)",
            [entry.companyId, toEmail, JSON.stringify({ code, company_name: companyName })],
          );
        },
      },
      {
        companyId: entry.companyId,
        email: String(body.candidate_email ?? ""),
        ip: request.ip,
        companyName: entry.company.name,
      },
    );
  });

  app.post("/apply/:token/verify-code", { config: { rateLimit: { max: 240, timeWindow: "1 hour" } } }, async (request): Promise<VerifyConfirmCodeResponse> => {
    const body = (request.body ?? {}) as { candidate_email?: string; code?: string };
    const entry = await loadEntryPublic(app.pgPool!, token(request), String((request.body as { candidate_email?: string } | null)?.candidate_email ?? ""));
    return verifyConfirmCode({ pool: app.pgPool! }, {
      companyId: entry.companyId,
      email: String(body.candidate_email ?? ""),
      code: String(body.code ?? ""),
    });
  });

  // 201 لمحاولة جديدة، و200 لاستكمال محاولة جارة
  app.post("/attempts/start", { schema: startAttemptSchema, config: { rateLimit: ENTRY_LIMIT } }, async (request, reply) => {
    const result = await startAttempt(app.pgPool!, request.body as StartAttemptRequest);
    reply.status(result.statusCode);
    return result.body;
  });

  // قراءة حالة المحاولة الجارية/المسلَّمة (US-R5): الحد الأوسع للمسارات كثيرة النداء
  app.get("/attempts/:token", { config: { rateLimit: WIDE_ATTEMPT_LIMIT } }, async (request): Promise<AttemptState> =>
    attemptState(app.pgPool!, token(request), options.webBaseUrl),
  );

  // حفظ إجابة (US-R6): متكرر الأثر بأمان، ولكل اختيار نداء — الحد الأوسع نفسه
  app.put("/attempts/:token/answers/:questionId", { schema: saveAnswerSchema, config: { rateLimit: WIDE_ATTEMPT_LIMIT } }, async (request): Promise<SaveAnswerResponse> =>
    saveAnswer(app.pgPool!, token(request), (request.params as { questionId: string }).questionId, request.body as SaveAnswerRequest, options.webBaseUrl),
  );

  // التسليم النهائي (US-R8): مصحح لاختبار موضوعي، وإلا بانتظار مراجعة المقالات (القاعدة 6) —
  // مرة لكل محاولة، وغرفة متقدمين قد تسلّم في الدقيقة نفسها من عنوان واحد: الحد الأوسع نفسه
  app.post("/attempts/:token/submit", { schema: submitAttemptSchema, config: { rateLimit: WIDE_ATTEMPT_LIMIT } }, async (request): Promise<SubmitAttemptResponse> =>
    submitAttempt(app.pgPool!, token(request), options.webBaseUrl),
  );

  // إشارات الجلسة كثيرة بطبيعتها: حد أوسع من حد المنصة العام لهذا المسار وحده
  app.post("/attempts/:token/events", { schema: attemptEventSchema, config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    reply.status(201);
    return recordEvent(app.pgPool!, token(request), (request.body as { type: AttemptEventTypeName }).type, options.webBaseUrl) as Promise<AttemptEventResponse>;
  });
};
