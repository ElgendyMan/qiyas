import { ERROR_CODES } from "@qiyas/contracts";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { SESSION_COOKIE, SESSION_IDLE_SEC } from "../../app/plugins/auth.js";
import { DomainError } from "../../shared/domain-error.js";
import { acceptInviteSchema, forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "./auth.schemas.js";
import { acceptInvite, forgotPassword, login, me, register, resetPassword } from "./auth.service.js";

export interface AuthRoutesOptions {
  webBaseUrl: string;
  cookieSecure: boolean;
}

/** مسارات الهوية العامة (المواصفات 6): كل الخطأ يعود بالصيغة الموحدة. */
export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, options) => {
  const deps = () => ({ pool: app.pgPool!, webBaseUrl: options.webBaseUrl });

  // (المرحلة 3-ب) حدود صارمة منفصلة عن الحد العام لمسارات الهوية الحساسة:
  // الدخول والاستعادة والتسجيل أضيق من العام (15/5د مقابل العام) فلا تُستنزف بالبريدات
  // حتى مع الحد العام؛ والمفتاح للبريد المُعطى عند توفره فالتقييد لا يعاقب الشبكة كلها.
  // (e2e كشفت) الحد الصارم 15/5د لكل بريد؛ في التطوير تُكرَّر دورات دخول الآلي
  // من البريد نفسه فتستنزف الحد — التطوير يتسع (30) والإنتاج يبقى صارمًا (15).
  // (س6) الخطاف في preValidation لا onRequest: الجسد يُقرأ قبله فيرى مولّد المفتاح بريد الطلب فيصير الحد
  // لكل بريد فعلًا؛ في onRequest لا جسد بعد فكان المفتاح العنوان (16 بريدًا من عنوان واحد كان السادس عشرة يُرفض).
  const devRelaxed = process.env.APP_ENV === "development";
  const STRICT_AUTH_LIMIT = { max: devRelaxed ? 30 : 15, timeWindow: 5 * 60_000, hook: "preValidation" } as const;
  // حد ثانٍ لكل عنوان: الحد أعلاه مفتاحه البريد، فتبديل البريد مع كل طلب كان يتجاوزه (رش كلمات المرور وإغراق التسجيل)
  const checkIp = app.createRateLimit({ max: devRelaxed ? 200 : 100, timeWindow: 5 * 60_000, keyGenerator: (request) => request.ip });
  const limitByIp = async (request: FastifyRequest) => {
    const state = await checkIp(request);
    if (!state.isAllowed && state.isExceeded) {
      throw new DomainError(ERROR_CODES.RATE_LIMITED, { retryAfterSec: state.ttlInSeconds });
    }
  };

  app.post("/register", { onRequest: limitByIp, schema: registerSchema, config: { rateLimit: STRICT_AUTH_LIMIT } }, async (request, reply) => {
    const result = await register(deps(), request.body as never);
    reply.status(201);
    return result;
  });

  app.post("/login", { onRequest: limitByIp, schema: loginSchema, config: { rateLimit: STRICT_AUTH_LIMIT } }, async (request, reply) => {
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

  app.post("/forgot-password", { onRequest: limitByIp, schema: forgotPasswordSchema, config: { rateLimit: STRICT_AUTH_LIMIT } }, async (request) => forgotPassword(deps(), request.body as never));

  app.post("/reset-password", { onRequest: limitByIp, schema: resetPasswordSchema, config: { rateLimit: STRICT_AUTH_LIMIT } }, async (request) => {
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
