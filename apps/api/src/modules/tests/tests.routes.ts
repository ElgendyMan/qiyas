import type { FastifyPluginAsync } from "fastify";
import type { CreateTestRequest, TestListQuery, TestListResponse, UpdateTestRequest } from "@qiyas/contracts";
import { requireActiveCompany, requireRole } from "../../app/plugins/auth.js";
import { createTestSchema, listTestsSchema, updateTestSchema } from "./tests.schemas.js";
import {
  archiveTest,
  copyTest,
  createTest,
  deleteTest,
  getTest,
  listTemplates,
  listTests,
  publishTest,
  updateTest,
} from "./tests.service.js";

/** مسارات قوالب الوظائف والاختبارات — للمالك ومسؤول الموارد، والشركة من الجلسة. */
export const testRoutes: FastifyPluginAsync = async (app) => {
  // المصادقة قبل أي وصول إلى القاعدة؛ والمالك ومسؤول الموارد لهما المسارات نفسها
  const MEMBER = () => [app.authenticate, requireRole("owner", "hr"), requireActiveCompany];
  const actor = (request: { authUser?: { companyId: string; userId: string } }) => ({
    companyId: request.authUser!.companyId,
    actorId: request.authUser!.userId,
  });
  const id = (request: { params?: unknown }) => (request.params as { id: string }).id;

  // US-C5: قائمة القوالب
  app.get("/job-templates", { preHandler: MEMBER() }, async () => listTemplates());

  // US-C5: إنشاء اختبار (فارغًا أو من قالب) — US-C6/US-C7: قائمة الاختبارات
  app.post("/tests", { preHandler: MEMBER(), schema: createTestSchema }, async (request, reply) => {
    const test = await createTest(app.pgPool!, actor(request), request.body as never as CreateTestRequest);
    reply.status(201);
    return test;
  });

  app.get("/tests", { preHandler: MEMBER(), schema: listTestsSchema }, async (request): Promise<TestListResponse> =>
    listTests(app.pgPool!, request.authUser!.companyId, request.query as never as TestListQuery),
  );

  app.get("/tests/:id", { preHandler: MEMBER() }, async (request) => getTest(app.pgPool!, request.authUser!.companyId, id(request)));

  // US-C6: البناء اليدوي (بنية كاملة تحل محل الحالية) — US-C7: القواعد
  app.patch("/tests/:id", { preHandler: MEMBER(), schema: updateTestSchema }, async (request) =>
    updateTest(app.pgPool!, actor(request), id(request), request.body as never as UpdateTestRequest),
  );

  // US-C8: النشر بشاشة مراجعة ثم تجميد البنية
  app.post("/tests/:id/publish", { preHandler: MEMBER() }, async (request) => publishTest(app.pgPool!, actor(request), id(request)));

  // US-C8: الأرشفة توقف الروابط والدعوات وتحفظ النتائج
  app.post("/tests/:id/archive", { preHandler: MEMBER() }, async (request) => archiveTest(app.pgPool!, actor(request), id(request)));

  // نسخة جديدة: المسار المتاح لتعديل القواعد بعد أول محاولة (TEST_LOCKED)
  app.post("/tests/:id/copy", { preHandler: MEMBER() }, async (request, reply) => {
    const test = await copyTest(app.pgPool!, actor(request), id(request));
    reply.status(201);
    return test;
  });

  // الحذف النهائي لاختبار مؤرشف (المالك وحده — مصفوفة الصلاحيات و9.4)
  app.delete("/tests/:id", { preHandler: [app.authenticate, requireRole("owner"), requireActiveCompany] }, async (request) =>
    deleteTest(app.pgPool!, actor(request), id(request)),
  );
};
