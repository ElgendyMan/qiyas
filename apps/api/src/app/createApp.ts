import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import type pino from "pino";
import { ERROR_CODES, errorBody, type ApiErrorBody, type ErrorCode } from "@qiyas/contracts";
import { readConfig, type AppConfig } from "./config.js";
import { buildLogger } from "./logger.js";
import { dbPlugin } from "./plugins/db.js";
import { authPlugin } from "./plugins/auth.js";
import { healthRoutes } from "./routes/health.js";
import { DomainError } from "../shared/domain-error.js";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { companyRoutes } from "../modules/companies/company.routes.js";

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
  const logger = options.logger ?? buildLogger(config.logLevel);
  // واجهتا pino وFastifyBaseLogger تختلفان في التفاصيل بين الإصدارات فيُمرَّر logger بوصفه واجهة fastify
  const app = Fastify({ loggerInstance: logger as unknown as FastifyBaseLogger, bodyLimit: 1024 * 256 });

  await app.register(helmet, { contentSecurityPolicy: false });

  await app.register(rateLimit, {
    global: true,
    max: config.rateLimit.max,
    timeWindow: config.rateLimit.timeWindowMs,
    // الإضافة ترمي ما يعيده الباني؛ فيُعاد خطأ بالحالة والجسد الموحدين (المواصفات 6.1)
    errorResponseBuilder: (_request, context) =>
      new RateLimitedError(errorBody(ERROR_CODES.RATE_LIMITED, { retryAfterSec: Math.ceil(Number(context.ttl) / 1000) })),
  });

  // رفع الشعار بجسد خام (US-C18): png أو svg فقط، وحد المسار ميجابايت واحد
  for (const mime of ["image/png", "image/svg+xml"]) {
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
    const details = Array.isArray(error.validation)
      ? { fields: error.validation.map((v) => v.instancePath || String(v.params?.missingProperty ?? "")) }
      : undefined;
    // السجل يقبل رسالة الخطأ كما هي؛ مسلّس pino (err) هو الذي يقنّع البريدات قبل الكتابة
    request.log.error({ err: error, statusCode }, "request failed");
    reply.status(statusCode).send(errorBody(codeFor(statusCode), details));
  });

  app.setNotFoundHandler((request, reply) => {
    request.log.warn({ url: request.url }, "not found");
    reply.status(404).send(errorBody(ERROR_CODES.NOT_FOUND));
  });

  await app.register(dbPlugin, { url: config.databaseUrl });
  await app.register(authPlugin, { jwtSecret: config.jwtSecret, cookieSecure: config.cookieSecure });
  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: "/api/auth", webBaseUrl: config.webBaseUrl, cookieSecure: config.cookieSecure });
  await app.register(companyRoutes, { prefix: "/api", storageDir: config.storageDir, webBaseUrl: config.webBaseUrl });

  return app;
}
