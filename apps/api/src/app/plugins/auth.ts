import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import { ERROR_CODES } from "@qiyas/contracts";
import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { DomainError } from "../../shared/domain-error.js";

export const SESSION_COOKIE = "qiyas_session";
/** الجلسة تنتهي بعد 24 ساعة خمول (US-C2): كل طلب موثق يجدد الكوكي بنافذة جديدة. */
export const SESSION_IDLE_SEC = 24 * 60 * 60;
/** بادئة مفتاح حد المعدل لجلسة موثقة التوقيع — يميزها createApp لتطبّق عليها حدّها الأوسع. */
export const SESSION_BUCKET_PREFIX = "session:";

export interface SessionPayload {
  /** معرف العضو. */
  sub: string;
  /** معرف الشركة — من الجلسة لا من العميل أبدًا (الخطة 2.3). */
  cid: string;
  /** إصدار الجلسة: يُرفع عند تعطيل العضو أو تغيير كلمته فتبطل جلساته السابقة. */
  sv: number;
}

export interface AuthUser {
  userId: string;
  companyId: string;
  email: string;
  name: string;
  role: "owner" | "hr";
  companyStatus: "pending" | "active" | "suspended";
}

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export interface AuthPluginOptions {
  jwtSecret: string;
  cookieSecure: boolean;
}

/** طبقة الوصول (الخطة 2.3): كوكي الجلسة + التحقق من العضوية وحيوية العضو وإصدار جلسته. */
export const authPlugin: FastifyPluginAsync<AuthPluginOptions> = fp(async (app: FastifyInstance, options: AuthPluginOptions) => {
  await app.register(cookie);
  await app.register(jwt, { secret: options.jwtSecret, sign: { expiresIn: SESSION_IDLE_SEC } });

  app.decorate("authenticate", async (request: FastifyRequest, reply: FastifyReply) => {
    const token = request.cookies[SESSION_COOKIE];
    let payload: SessionPayload;
    try {
      if (!token) throw new Error("no session cookie");
      payload = app.jwt.verify<SessionPayload>(token);
    } catch {
      throw new DomainError(ERROR_CODES.UNAUTHORIZED);
    }
    const result = await app.pgPool!.query(
      `SELECT su.id, su.email, su.name, su.role, su.status, su.session_version, c.status AS company_status
         FROM staff_users su JOIN companies c ON c.id = su.company_id
        WHERE su.id = $1 AND su.company_id = $2`,
      [payload.sub, payload.cid],
    );
    const row = result.rows[0];
    // لا عضوية أو عضو معطل أو إصدار جلسة قديم أو شركة موقوفة → الجلسة مرفوضة في طلبه التالي
    if (!row?.status || row.status !== "active" || Number(row.session_version) !== payload.sv || row.company_status === "suspended") {
      throw new DomainError(ERROR_CODES.UNAUTHORIZED);
    }
    request.authUser = {
      userId: row.id,
      companyId: payload.cid,
      email: row.email,
      name: row.name,
      role: row.role,
      companyStatus: row.company_status,
    };
    // جلسة منزلقة: تجديد الكوكي مع كل طلب موثق فيبقى الخمول وحده هو ما يُنهيها
    reply.setCookie(SESSION_COOKIE, app.jwt.sign({ sub: payload.sub, cid: payload.cid, sv: payload.sv }), {
      httpOnly: true,
      sameSite: "lax",
      secure: options.cookieSecure,
      path: "/",
      maxAge: SESSION_IDLE_SEC,
    });
  });
}, { name: "qiyas-auth" });

/** صلاحية الدور — تستخدم بعد authenticate. تُعطى أدوار مسموحة واحدًا أو أكثر (المعلم الثاني: المالك أو مسؤول الموارد). */
export function requireRole(...roles: Array<"owner" | "hr">) {
  return async (request: FastifyRequest) => {
    if (!request.authUser || !roles.includes(request.authUser.role)) throw new DomainError(ERROR_CODES.FORBIDDEN);
  };
}

/**
 * مفتاح حد المعدل لجلسة موثقة التوقيع: معرف العضو إن كان توقيع الكوكي صحيحًا وغير منتهٍ، وإلا null فيبقى الطلب في حد عنوانه.
 * خطاف الحد يسبق المصادقة فيقرأ التوقيع وحده بلا قاعدة؛ العضوية وإصدار الجلسة يُفحصان بعد ذلك في authenticate كما هما.
 * كوكي مزوَّر بلا سر يقع في حد العنوان، فلا يفتح مَن يغيّر الكوكي حدًا جديدًا لنفسه.
 */
export function sessionBucketOf(app: FastifyInstance, request: FastifyRequest): string | null {
  const token = request.cookies?.[SESSION_COOKIE];
  if (!token || !app.hasDecorator("jwt")) return null;
  try {
    return `${SESSION_BUCKET_PREFIX}${app.jwt.verify<SessionPayload>(token).sub}`;
  } catch {
    return null;
  }
}

/** الشركة قيد التفعيل ترى شاشة الانتظار: كل تعديل يُحجب حتى التفعيل (US-C1). */
export async function requireActiveCompany(request: FastifyRequest): Promise<void> {
  if (request.authUser?.companyStatus !== "active") {
    throw new DomainError(ERROR_CODES.FORBIDDEN, { reason: "company_pending" });
  }
}
