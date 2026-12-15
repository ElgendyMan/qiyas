import { randomBytes } from "node:crypto";
import {
  type AcceptInviteRequest,
  type AcceptInviteResponse,
  companyStatusName,
  ERROR_CODES,
  type ForgotPasswordRequest,
  type LoginRequest,
  type LoginResponse,
  type RegisterRequest,
  type RegisterResponse,
} from "@qiyas/contracts";
import { generateToken, hashToken, webUrl } from "@qiyas/core";
import type { Pool } from "pg";
import type { AuthUser, SessionPayload } from "../../app/plugins/auth.js";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { activeFailures, MAX_FAILED_BEFORE_DELAY, retryAfterSec } from "./lockout.js";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./password.js";

export interface AuthDeps {
  pool: Pool;
  webBaseUrl: string;
}

/** دقيقة صلاحية لرابط الاستعادة (US-C2) وسبعة أيام لرابط دعوة الفريق (US-C17). */
export const RESET_TTL_MIN = 60;
export const INVITE_TTL_DAYS = 7;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

/** تسجيل شركة جديدة مع أول مالك (US-C1): الشركة تولد «قيد التفعيل» والتفعيل يدوي بأمر المشغّل. */
export async function register(deps: AuthDeps, input: RegisterRequest): Promise<RegisterResponse> {
  const email = input.email.trim().toLowerCase();
  const companyName = input.company_name.trim();
  const passwordHash = await hashPassword(input.password);
  const client = await deps.pool.connect();
  try {
    await client.query("BEGIN");
    let companyId = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const row = (await client.query("INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id", [companyName, `co-${randomBytes(4).toString("hex")}`])).rows[0];
        companyId = row.id;
        break;
      } catch (error) {
        if (isUniqueViolation(error)) continue;
        throw error;
      }
    }
    // (المرحلة 3-ج) نفدت محاولات الـslug؟ slug طويل عشوائي إضافي بدل الفشل:
    // احتمال تصادمه معدوم فيكتمل التسجيل بدل 500.
    if (!companyId) {
      const row = (await client.query("INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id", [companyName, `company-${randomBytes(8).toString("hex")}`])).rows[0];
      companyId = row.id;
    }
    const owner = (await client.query(
      `INSERT INTO staff_users (company_id, email, name, role, status, password_hash)
       VALUES ($1, $2, $3, 'owner', 'active', $4) RETURNING id`,
      [companyId, email, companyName, passwordHash],
    )).rows[0];
    await client.query(
      `INSERT INTO email_log (company_id, to_email, template, payload) VALUES ($1, $2, 'verify-email', $3)`,
      [companyId, email, JSON.stringify({ company_name: companyName, link: webUrl(deps.webBaseUrl, "/login") })],
    );
    await audit(client, { companyId, actorType: "staff", actorId: owner.id, action: "company.register", entity: "companies", entityId: companyId, meta: {} });
    await client.query("COMMIT");
    return { company_id: companyId, status: "pending_activation" };
  } catch (error) {
    await client.query("ROLLBACK");
    if (isUniqueViolation(error)) throw new DomainError(ERROR_CODES.EMAIL_TAKEN);
    throw error;
  } finally {
    client.release();
  }
}

export interface LoginOutcome extends LoginResponse {
  session: SessionPayload;
}

/** الدخول (US-C2): رسالة عامة واحدة، وتأخير تصاعدي بعد خمس محاولات فاشلة في 15 دقيقة. */
export async function login(deps: AuthDeps, input: LoginRequest, now: Date = new Date()): Promise<LoginOutcome> {
  const email = input.email.trim().toLowerCase();
  const found = await deps.pool.query(
    `SELECT su.id, su.email, su.name, su.role, su.status, su.password_hash, su.session_version,
            su.failed_login_count, su.failed_login_window_started_at, su.company_id,
            c.name AS company_name, c.status AS company_status
       FROM staff_users su JOIN companies c ON c.id = su.company_id
      WHERE lower(su.email) = $1`,
    [email],
  );
  const user = found.rows[0];
  if (!user) {
    await verifyPassword(input.password, DUMMY_HASH);
    throw new DomainError(ERROR_CODES.INVALID_CREDENTIALS);
  }
  const windowStartedAt = user.failed_login_window_started_at ? new Date(user.failed_login_window_started_at) : null;
  const failures = activeFailures(Number(user.failed_login_count), windowStartedAt, now);
  if (failures >= MAX_FAILED_BEFORE_DELAY) {
    const wait = retryAfterSec(failures, windowStartedAt!, now);
    if (wait > 0) throw new DomainError(ERROR_CODES.LOGIN_DELAYED, { retryAfterSec: wait });
  }
  const passwordOk = await verifyPassword(input.password, user.password_hash);
  if (!passwordOk || user.status === "invited") {
    await deps.pool.query("UPDATE staff_users SET failed_login_count = $2, failed_login_window_started_at = $3 WHERE id = $1", [user.id, failures + 1, now]);
    throw new DomainError(ERROR_CODES.INVALID_CREDENTIALS);
  }
  if (user.status === "disabled") throw new DomainError(ERROR_CODES.ACCOUNT_DISABLED);
  await deps.pool.query("UPDATE staff_users SET failed_login_count = 0, failed_login_window_started_at = NULL, last_login_at = now() WHERE id = $1", [user.id]);
  return {
    user_id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    company: { id: user.company_id, name: user.company_name, status: companyStatusName(user.company_status) },
    session: { sub: user.id, cid: user.company_id, sv: Number(user.session_version) },
  };
}

/** بيانات الجلسة الحالية من العضو الموثق. */
export async function me(deps: AuthDeps, user: AuthUser): Promise<LoginResponse> {
  const company = (await deps.pool.query("SELECT name, status FROM companies WHERE id = $1", [user.companyId])).rows[0];
  return {
    user_id: user.userId,
    email: user.email,
    name: user.name,
    role: user.role,
    company: { id: user.companyId, name: company.name, status: companyStatusName(company.status) },
  };
}

/** «نسيت كلمة المرور»: الرد واحد وجود المستخدم وعدمه؛ الرابط لمرة واحدة صالح 60 دقيقة. */
export async function forgotPassword(deps: AuthDeps, input: ForgotPasswordRequest): Promise<{ status: "ok" }> {
  const email = input.email.trim().toLowerCase();
  const user = (await deps.pool.query("SELECT id, company_id FROM staff_users WHERE lower(email) = $1 AND status = 'active'", [email])).rows[0];
  if (user) {
    const token = generateToken();
    await deps.pool.query(
      "UPDATE staff_users SET reset_token_hash = $2, reset_expires_at = now() + make_interval(mins => $3::int) WHERE id = $1",
      [user.id, hashToken(token), RESET_TTL_MIN],
    );
    await deps.pool.query(
      "INSERT INTO email_log (company_id, to_email, template, payload) VALUES ($1, $2, 'password-reset', $3)",
      // (المرحلة 3/6) الرمز في fragment مستقل داخل الهاش (#/reset#token=…): أدوات تتبع الروابط تفصل الـquery فلا يُسجَّل الرمزط صفحة الدخول بلا رمز
      [user.company_id, email, JSON.stringify({ link: webUrl(deps.webBaseUrl, `/reset#token=${token}`) })],
    );
  }
  return { status: "ok" };
}

/** تعيين كلمة مرور جديدة من الرابط: الرابط لمرة واحدة ويُبطل فور استخدامه (US-C2). */
export async function resetPassword(deps: AuthDeps, input: { token: string; new_password: string }): Promise<{ status: "ok" }> {
  const user = (await deps.pool.query("SELECT id, company_id FROM staff_users WHERE reset_token_hash = $1 AND status = 'active'", [hashToken(input.token)])).rows[0];
  if (!user) throw new DomainError(ERROR_CODES.LINK_EXPIRED);
  const updated = await deps.pool.query(
    `UPDATE staff_users
        SET password_hash = $2, reset_token_hash = NULL, reset_expires_at = NULL,
            session_version = session_version + 1, updated_at = now()
      WHERE id = $1 AND reset_expires_at > now() RETURNING id`,
    [user.id, await hashPassword(input.new_password)],
  );
  if (!updated.rows[0]) throw new DomainError(ERROR_CODES.LINK_EXPIRED);
  await audit(deps.pool, { companyId: user.company_id, actorType: "staff", actorId: user.id, action: "password.reset", entity: "staff_users", entityId: user.id });
  return { status: "ok" };
}

/** قبول دعوة الفريق (US-C17): الرابط لمرة واحدة وينتهي بعد 7 أيام. */
export async function acceptInvite(deps: AuthDeps, input: AcceptInviteRequest): Promise<AcceptInviteResponse> {
  const user = (await deps.pool.query("SELECT id, company_id, email FROM staff_users WHERE invite_token_hash = $1 AND status = 'invited'", [hashToken(input.token)])).rows[0];
  if (!user) throw new DomainError(ERROR_CODES.LINK_EXPIRED);
  const displayName = input.name?.trim() || user.email.split("@")[0];
  const updated = await deps.pool.query(
    `UPDATE staff_users
        SET password_hash = $2, name = $3, status = 'active', invite_token_hash = NULL, invite_expires_at = NULL, updated_at = now()
      WHERE id = $1 AND invite_expires_at > now() RETURNING id`,
    [user.id, await hashPassword(input.password), displayName],
  );
  if (!updated.rows[0]) throw new DomainError(ERROR_CODES.LINK_EXPIRED);
  await audit(deps.pool, { companyId: user.company_id, actorType: "staff", actorId: user.id, action: "member.invite_accept", entity: "staff_users", entityId: user.id });
  return { user_id: user.id, company_id: user.company_id };
}

/** دعوة عضو فريق (US-C17) — تُستدعى من وحدة الشركة. */
export async function createInviteToken(deps: AuthDeps, companyId: string, email: string, name: string | undefined): Promise<{ memberId: string; expiresAt: Date; token: string }> {
  const token = generateToken();
  const member = await deps.pool.query(
    `INSERT INTO staff_users (company_id, email, name, role, status, invite_token_hash, invite_expires_at)
     VALUES ($1, $2, $3, 'hr', 'invited', $4, now() + make_interval(days => $5::int)) RETURNING id, invite_expires_at`,
    [companyId, email, name?.trim() || email.split("@")[0], hashToken(token), INVITE_TTL_DAYS],
  ).catch((error: unknown) => {
    if (isUniqueViolation(error)) throw new DomainError(ERROR_CODES.EMAIL_TAKEN);
    throw error;
  });
  return { memberId: member.rows[0].id, expiresAt: new Date(member.rows[0].invite_expires_at), token };
}
