import AjvCompiler, { type Options as AjvOptions, type RouteDefinition, type ValidatorFactory } from "@fastify/ajv-compiler";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { type ApiErrorBody, ERROR_CODES, type ErrorCode, errorBody } from "@qiyas/contracts";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import type pino from "pino";
import { attemptRoutes } from "../modules/attempts/attempts.routes.js";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { candidateRoutes } from "../modules/candidates/candidates.routes.js";
import { companyRoutes } from "../modules/companies/company.routes.js";
import { fileRoutes } from "../modules/files/files.routes.js";
import { invitationRoutes } from "../modules/invitations/invitations.routes.js";
import { linkRoutes } from "../modules/links/links.routes.js";
import { questionRoutes } from "../modules/questions/questions.routes.js";
import { resultRoutes } from "../modules/results/results.routes.js";
import { testRoutes } from "../modules/tests/tests.routes.js";
import { DomainError } from "../shared/domain-error.js";
import { type AppConfig, readConfig } from "./config.js";
import { buildLogger, redactPath } from "./logger.js";
import { authPlugin, SESSION_BUCKET_PREFIX, sessionBucketOf } from "./plugins/auth.js";
import { dbPlugin } from "./plugins/db.js";
import { healthRoutes } from "./routes/health.js";

/** حد الجلسة الموثقة في الدقيقة: أوسع من حد العنوان العام — الموظف يتنقل بين الصفحات ويراجع التقارير
 *  المتتابعة وكل تنقل بنداءات (وكل تحديث جلسة بنداء)، فحد المنصة 30/د عليه ضيق. الحد العام إن كان أوسع فهو المعتمد. */
const SESSION_RATE_LIMIT_MAX = 240;

export interface AppOptions {
  /** يتجاوز قيم البيئة (للاختبارات). */
  config?: Partial<AppConfig>;
  logger?: pino.Logger;
}

/** خطأ تجاوز حد المعدل: يحمل الحالة والجسد الموحد ويُرمى فيصل إلى معالج الأخطاء نفسه. */
class RateLimitedError extends Error {
  readonly body: ApiErrorBody;

  constructor(body: ApiErrorBody) {
    super(body.error.code);
    this.name = "RateLimitedError";
    this.body = body;
  }
}

/** مسار مثيل JSON إلى اسم حقل بنقاط، بصيغة أسماء أخطاء الحقول الدلالية: /questions/0/points → questions.0.points */
function fieldPath(instancePath: string | undefined): string {
  if (!instancePath) return "";
  return instancePath
    .split("/")
    .slice(1)
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .join(".");
}

/**
 * مترجم التحقق: أجزاء HTTP النصية (query/params) على سلوك Fastify الافتراضي بتحويل القيم إلى الأنواع،
 * أما جسد JSON فيُفحص كما أُرسل بلا تحويل — فالقيمة المنطقية false لا تتحول إلى النص "false" داخل اتحاد
 * (نص|منطقي) كما يفعل خيار coerceTypes الافتراضي (US-C4)، وكل قيمة بنوع خاطئ خطأ صريح لا قيمة مُحوَّلة بصمت.
 */
const validatorCompiler: ValidatorFactory = (externalSchemas, options) => {
  const pool = AjvCompiler();
  const coercing = pool(externalSchemas, options);
  // الجسد بخيارات الخادم نفسها (القيم الافتراضية وغيرها) بلا تحويل الأنواع؛ ولا يُستخدم نمط JTD في هذا المشروع
  const strictOptions = { customOptions: { ...(options?.customOptions as AjvOptions | undefined), coerceTypes: false } };
  const strict = pool(externalSchemas, strictOptions);
  return (route: RouteDefinition) => (route.httpPart === "body" ? strict : coercing)(route);
};

/** رمز الخطأ الموحد من حالة HTTP: كل مسار يعيد الصيغة نفسها بالعربية والإنجليزية (المواصفات 6.1). */
function codeFor(statusCode: number): ErrorCode {
  switch (statusCode) {
    case 400:
    case 413:
    case 415:
      return ERROR_CODES.VALIDATION;
    case 401:
      return ERROR_CODES.UNAUTHORIZED;
    case 403:
      return ERROR_CODES.FORBIDDEN;
    case 429:
      return ERROR_CODES.RATE_LIMITED;
    case 503:
      return ERROR_CODES.SERVICE_UNAVAILABLE;
    default:
      return ERROR_CODES.INTERNAL;
  }
}

/** مصنع الخادم: يُستخدم في الدخول وفي الاختبارات على حد سواء. */
export async function createApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const config: AppConfig = { ...readConfig(), ...options.config };
  const logger = options.logger ?? buildLogger(config.logLevel, undefined, config.logFile);
  // واجهتا pino وFastifyBaseLogger تختلفان في التفاصيل بين الإصدارات فيُمرَّر logger بوصفه واجهة fastify
  const app = Fastify({
    loggerInstance: logger as unknown as FastifyBaseLogger,
    bodyLimit: 1024 * 256,
    schemaController: { compilersFactory: { buildValidator: validatorCompiler } },
    // خلف وكيل موثوق يُقرأ عنوان الطالب من X-Forwarded-For فيبقى حد المعدل لكل متقدم وحده؛ وإلا فمقبس الاتصال عنوانه
    trustProxy: config.trustProxy,
  });

  // (المرحلة 3) CSP مفعّل بلا تعطيل: الـAPI JSON (الافتراضي none يصدّ كل التحميلات)،
  // ويُسمح للشعار وملفات الـCV بما يناسب كائنات JSON من الخادم نفسه — لا برمجيات خارجية.
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        // واجهة React من أصل آخر عبر nginx؛ الـAPI نفسه لا يقدم HTML
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        // ملفات PNG/PDF تُقدَّم من هذا الأصل بمساراتها المباشرة
        imgSrc: ["'self'"],
        objectSrc: ["'self'"],
      },
    },
    // لا صفحة من الـAPI تُضمَّن داخل إطار أي موقع (روابط الدعوة تُفتح مباشرة)
    frameguard: { action: "deny" },
  });

  await app.register(rateLimit, {
    global: true,
    // الحد ديناميكي على مفتاح الطلب: الجلسة الموثقة حدّها الأوسع وما عداها الحد العام
    // (المسارات ذات حد خاص — الهوية والحفظ والإشارات — تستعيد رقمها من إعدادها فلا تمرّ هنا)
    max: (_request, key) => (key.startsWith(SESSION_BUCKET_PREFIX) ? Math.max(SESSION_RATE_LIMIT_MAX, config.rateLimit.max) : config.rateLimit.max),
    timeWindow: config.rateLimit.timeWindowMs,
    // (كشفه e2e) keyGenerator بمستوى المسار يُتجاهل مع global:true — فالمولّد العالمي هو الهدف:
    // 1) مسارات الهوية ببريد الطلب (حدّها الصارم لكل بريد)؛ خطافها preValidation بعد قراءة الجسد،
    //    أما خطاف المنصة العام فعلي onRequest حيث لا جسد بعد (س6: كان فرع البريد لا يعمل فكانت الهوية تُقيد بالعنوان).
    // 2) الموظف ذو الجلسة موثقة التوقيع بجلسته لا بعنوانه (س6، كشفه e2e: 32 من نداءات دورة الموظف في
    //    الحلقة الحية كانت تُحسب على العنوان مع نداءات دخول المتقدم فكان النداء 31 يُرفض)
    //    — وفريق خلف شبكة واحدة لا يشارك حدًا واحدًا.
    // 3) ما عدا ذلك بالعنوان (خلف وكيل موثوق: عنوان الطالب).
    keyGenerator: (request) => {
      const body = request.body as { email?: unknown } | undefined;
      const email = typeof body?.email === "string" && body.email.includes("@") ? body.email.toLowerCase() : "";
      return email || sessionBucketOf(app, request) || request.ip;
    },
    // الإضافة ترمي ما يعيده الباني؛ فيُعاد خطأ بالحالة والجسد الموحدين (المواصفات 6.1)
    errorResponseBuilder: (_request, context) =>
      new RateLimitedError(errorBody(ERROR_CODES.RATE_LIMITED, { retryAfterSec: Math.ceil(Number(context.ttl) / 1000) })),
  });

  // رفع الشعار بجسد خام (US-C18): PNG فقط (SVG مستند نشط — المرحلة 3)، وحد المسار ميجابايت.
  // ورفع سيرة المتقدم كذلك (US-C16): PDF أو DOCX حتى 5 ميغابايت.
  for (const mime of ["image/png", "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]) {
    app.addContentTypeParser(mime, { parseAs: "buffer" }, (_request, body, done) => done(null, body));
  }

  app.setErrorHandler((error: Error & { statusCode?: number; validation?: Array<{ instancePath?: string; params?: { missingProperty?: string } }> }, request, reply) => {
    if (error instanceof DomainError) {
      request.log.warn({ code: error.code, statusCode: error.statusCode }, "domain error");
      reply.status(error.statusCode).send(error.body);
      return;
    }
    if (error instanceof RateLimitedError) {
      request.log.warn({ statusCode: 429 }, "rate limit exceeded");
      reply.status(429).send(error.body);
      return;
    }
    const statusCode = typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    // أسماء الحقول بلا تكرار: اتحاد anyOf في المخطط يبلّغ عن الفرع نفسه أكثر من مرة
    const details = Array.isArray(error.validation)
      ? { fields: [...new Set(error.validation.map((v) => fieldPath(v.instancePath) || String(v.params?.missingProperty ?? "")))] }
      : undefined;
    // أخطاء العميل (مخطط أو جسد غير صالح) تحذير بلا أثر المكدس؛ أخطاء الخادم تُسجَّل كاملة مع المكدس.
    // السجل يقبل رسالة الخطأ كما هي؛ مسلّس pino (err) هو الذي يقنّع البريدات قبل الكتابة
    if (statusCode < 500) request.log.warn({ reason: error.message, statusCode }, "request rejected");
    else request.log.error({ err: error, statusCode }, "request failed");
    reply.status(statusCode).send(errorBody(codeFor(statusCode), details));
  });

  app.setNotFoundHandler((request, reply) => {
    // (P1-01 من مراجعة الإنتاج) الحقل المخصص url لا يمر عبر serializer الطلب (req) فكان يكتب الرابط الخام
    // برمز الرابط في السجل عند 404؛ يُقنَّع المسار صراحةً قبل التسجيل — لا رمز في أي سجل، معروف المسار أو 404
    request.log.warn({ url: redactPath(request.url) }, "not found");
    reply.status(404).send(errorBody(ERROR_CODES.NOT_FOUND));
  });

  await app.register(dbPlugin, { url: config.databaseUrl });
  await app.register(authPlugin, { jwtSecret: config.jwtSecret, cookieSecure: config.cookieSecure });
  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: "/api/auth", webBaseUrl: config.webBaseUrl, cookieSecure: config.cookieSecure });
  await app.register(companyRoutes, { prefix: "/api", storageDir: config.storageDir, webBaseUrl: config.webBaseUrl });
  // المعلم الثاني: بنك الأسئلة والاختبارات — مسارات /api/bank-questions و/api/company-questions و/api/job-templates و/api/tests
  await app.register(questionRoutes, { prefix: "/api" });
  await app.register(testRoutes, { prefix: "/api" });
  // المعلم الثالث: الدعوات والروابط ودخول المتقدم — /api/tests/{id}/invitations و/links، ثم /api/apply و/api/attempts (عامة بلا جلسة)
  await app.register(invitationRoutes, { prefix: "/api", webBaseUrl: config.webBaseUrl });
  await app.register(linkRoutes, { prefix: "/api", webBaseUrl: config.webBaseUrl });
  await app.register(attemptRoutes, { prefix: "/api", webBaseUrl: config.webBaseUrl });
  // المعلم الخامس: النتائج وخط القرار — المقارنة والتقرير وطابور المراجعة والكتم، ثم ملف المتقدم وسيرته، وتحميل الملفات برابط موقّع
  await app.register(resultRoutes, { prefix: "/api" });
  await app.register(candidateRoutes, { prefix: "/api", storageDir: config.storageDir, signedSecret: config.signedLinkSecret });
  await app.register(fileRoutes, { prefix: "/api", storageDir: config.storageDir, signedSecret: config.signedLinkSecret });

  return app;
}
