import { ERROR_CODES } from "@qiyas/contracts";
import type { FastifyPluginAsync } from "fastify";
import { SESSION_COOKIE, SESSION_IDLE_SEC } from "../../app/plugins/auth.js";
import { DomainError } from "../../shared/domain-error.js";
import { acceptInviteSchema, forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "./auth.schemas.js";
import { acceptInvite, forgotPassword, login, me, register, resetPassword } from "./auth.service.js";

export interface AuthRoutesOptions {
  webBaseUrl: string;
  cookieSecure: boolean;
}

/** مسارات الهوية العامة (المواصفات 6): كل الخطأ يعود بالصيغة الموحدة. */
import type { FastifyRequest } from "fastify";

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, options) => {
  const deps = () => ({ pool: app.pgPool!, webBaseUrl: options.webBaseUrl });

  // (المرحلة 3-ب) حدود صارمة منفصلة عن الحد العام لمسارات الهوية الحساسة:
  // الدخول والاستعادة والتسجيل أضيق من العام (15/5د مقابل العام) فلا تُستنزف بالبريدات
  // حتى مع الحد العام؛ والمفتاح للبريد المُعطى عند توفره فالتقييد لا يعاقب الشبكة كلها.
  const STRICT_AUTH_LIMIT = { max: 15, timeWindow: 5 * 60_000 };
  // مفتاح التقييد بالبريد المُعطى: هجوم بريدٍ واحد يُحدّ بذاته دون تعطيل بقية المستخدمين
  // في الاختبار الحي (بلا بريد) يبقى المفتاح العام آمنًا.
  const keyGenerator = (request: FastifyRequest) => {
    const body = request.body as { email?: unknown } | undefined;
    const email = typeof body?.email === "string" && body.email.includes("@") ? body.email.toLowerCase() : "";
    return email || request.ip; // بلا بريد: المفتاح الافتراضي (IP)
  };
  app.post("/register", { schema: registerSchema, config: { rateLimit: { ...STRICT_AUTH_LIMIT, keyGenerator } } }, async (request, reply) => {
    const result = await register(deps(), request.body as never);
    reply.status(201);
    return result;
  });

  app.post("/login", { schema: loginSchema, config: { rateLimit: { ...STRICT_AUTH_LIMIT, keyGenerator } } }, async (request, reply) => {
    const result = await login(deps(), request.body as never);
    reply.setCookie(SESSION_COOKIE, app.jwt.sign(result.session), {
      httpOnly: true,
      sameSite: "lax",
      secure: options.cookieSecure,
      path: "/",
      maxAge: SESSION_IDLE_SEC,
    });
    return { user_id: result.user_id, email: result.email, name: result.name, role: result.role, company: result.company };
  });

  app.post("/logout", { preHandler: app.authenticate }, async (request, reply) => {
    // (المرحلة 3) الخروج يبطل الجلسة على الخادم: رفع session_version يُسقط أي كوكي مسروق أو منسوخ
    await app.pgPool!.query("UPDATE staff_users SET session_version = session_version + 1, updated_at = now() WHERE company_id = $1 AND id = $2", [
      request.authUser!.companyId,
      request.authUser!.userId,
    ]);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { status: "ok" };
  });

  app.get("/me", { preHandler: app.authenticate }, async (request) => me(deps(), request.authUser!));

  app.post("/forgot-password", { schema: forgotPasswordSchema, config: { rateLimit: { ...STRICT_AUTH_LIMIT, keyGenerator } } }, async (request) => forgotPassword(deps(), request.body as never));

  app.post("/reset-password", { schema: resetPasswordSchema, config: { rateLimit: { ...STRICT_AUTH_LIMIT, keyGenerator } } }, async (request) => {
    const body = request.body as { token: string; new_password: string };
    if (body.new_password.length < 8) throw new DomainError(ERROR_CODES.VALIDATION, { fields: ["new_password"] });
    return resetPassword(deps(), body);
  });

  app.post("/accept-invite", { schema: acceptInviteSchema }, async (request, reply) => {
    const result = await acceptInvite(deps(), request.body as never);
    reply.status(200);
    return result;
  });
};
