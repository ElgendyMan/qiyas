import type { FastifyPluginAsync } from "fastify";
import { ERROR_CODES } from "@qiyas/contracts";
import { SESSION_COOKIE, SESSION_IDLE_SEC } from "../../app/plugins/auth.js";
import { DomainError } from "../../shared/domain-error.js";
import { acceptInvite, forgotPassword, login, me, register, resetPassword } from "./auth.service.js";
import { acceptInviteSchema, forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "./auth.schemas.js";

export interface AuthRoutesOptions {
  webBaseUrl: string;
  cookieSecure: boolean;
}

/** مسارات الهوية العامة (المواصفات 6): كل الخطأ يعود بالصيغة الموحدة. */
export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, options) => {
  const deps = () => ({ pool: app.pgPool!, webBaseUrl: options.webBaseUrl });

  app.post("/register", { schema: registerSchema }, async (request, reply) => {
    const result = await register(deps(), request.body as never);
    reply.status(201);
    return result;
  });

  app.post("/login", { schema: loginSchema }, async (request, reply) => {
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

  app.post("/logout", async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { status: "ok" };
  });

  app.get("/me", { preHandler: app.authenticate }, async (request) => me(deps(), request.authUser!));

  app.post("/forgot-password", { schema: forgotPasswordSchema }, async (request) => forgotPassword(deps(), request.body as never));

  app.post("/reset-password", { schema: resetPasswordSchema }, async (request) => {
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
