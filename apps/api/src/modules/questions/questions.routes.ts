import type { QuestionListQuery } from "@qiyas/contracts";
import type { FastifyPluginAsync } from "fastify";
import { requireActiveCompany, requireRole } from "../../app/plugins/auth.js";
import { companyQuestionSchema, listQuestionsSchema } from "./question.schemas.js";
import { createCompanyQuestion, deleteCompanyQuestion, getCompanyQuestion, listQuestions, updateCompanyQuestion } from "./questions.service.js";

/** مسارات بنك الأسئلة والأسئلة الخاصة — للمالك ومسؤول الموارد في الشركة النشطة، والشركة دائمًا من الجلسة. */
export const questionRoutes: FastifyPluginAsync = async (app) => {
  // المصادقة قبل أي وصول إلى القاعدة؛ والمالك ومسؤول الموارد لهما المسارات نفسها
  const MEMBER = () => [app.authenticate, requireRole("owner", "hr"), requireActiveCompany];
  const actor = (request: { authUser?: { companyId: string; userId: string } }) => ({
    companyId: request.authUser!.companyId,
    actorId: request.authUser!.userId,
  });

  // US-C3: تصفح البنك بفلاتر وبحث نصي وترقيم صفحات
  app.get("/bank-questions", { preHandler: MEMBER(), schema: listQuestionsSchema }, async (request) =>
    listQuestions(app.pgPool!, { source: "bank", companyId: null, query: request.query as QuestionListQuery }),
  );

  // US-C4: أسئلة الشركة — قائمة وفرد — إنشاء وتعديل — حذف بقاعدة 4
  app.get("/company-questions", { preHandler: MEMBER(), schema: listQuestionsSchema }, async (request) =>
    listQuestions(app.pgPool!, {
      source: "company",
      companyId: request.authUser!.companyId,
      query: request.query as QuestionListQuery,
    }),
  );

  app.get("/company-questions/:id", { preHandler: MEMBER() }, async (request) =>
    getCompanyQuestion(app.pgPool!, actor(request), (request.params as { id: string }).id),
  );

  app.post("/company-questions", { preHandler: MEMBER(), schema: companyQuestionSchema }, async (request, reply) => {
    const question = await createCompanyQuestion(app.pgPool!, actor(request), request.body as never);
    reply.status(201);
    return question;
  });

  app.patch("/company-questions/:id", { preHandler: MEMBER(), schema: companyQuestionSchema }, async (request) =>
    updateCompanyQuestion(app.pgPool!, actor(request), (request.params as { id: string }).id, request.body as never),
  );

  app.delete("/company-questions/:id", { preHandler: MEMBER() }, async (request, reply) => {
    await deleteCompanyQuestion(app.pgPool!, actor(request), (request.params as { id: string }).id);
    reply.status(204).send();
  });
};
