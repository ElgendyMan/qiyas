import {
  type CompanySettings,
  companyStatusName,
  ERROR_CODES,
  type InviteMemberRequest,
  type InviteMemberResponse,
  type TeamMember,
  type UpdateCompanyRequest,
  type UpdateMemberRequest,
} from "@qiyas/contracts";
import { webUrl } from "@qiyas/core";
import type { Pool } from "pg";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { type AuthDeps, createInviteToken } from "../auth/auth.service.js";

/** إعدادات الشركة (US-C18): الاسم واللغة الافتراضية ووعد الرد والشعار. */
export async function getCompanySettings(pool: Pool, companyId: string): Promise<CompanySettings> {
  const row = (await pool.query(
    `SELECT c.id, c.name, c.slug, c.status, c.default_locale, c.reply_promise_days, c.logo_file_id,
            c.show_score_to_candidate, c.public_links_disabled,
            f.id AS live_logo_id
       FROM companies c
       LEFT JOIN files f ON f.id = c.logo_file_id AND f.deleted_at IS NULL
      WHERE c.id = $1`,
    [companyId],
  )).rows[0];
  if (!row) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: companyStatusName(row.status),
    default_locale: row.default_locale,
    reply_promise_days: Number(row.reply_promise_days),
    show_score_to_candidate: Boolean(row.show_score_to_candidate),
    public_links_disabled: Boolean(row.public_links_disabled),
    logo_url: row.live_logo_id ? `/api/companies/${row.slug}/logo` : null,
  };
}

export async function updateCompany(pool: Pool, input: { companyId: string; actorId: string; patch: UpdateCompanyRequest }): Promise<CompanySettings> {
  const patch = input.patch;
  if (patch.name !== undefined && (patch.name.trim().length < 1 || patch.name.trim().length > 120)) {
    throw new DomainError(ERROR_CODES.VALIDATION, { fields: ["name"] });
  }
  if (patch.reply_promise_days !== undefined && (!Number.isInteger(patch.reply_promise_days) || patch.reply_promise_days < 1 || patch.reply_promise_days > 30)) {
    throw new DomainError(ERROR_CODES.VALIDATION, { fields: ["reply_promise_days"] });
  }
  if (patch.default_locale !== undefined && patch.default_locale !== "ar" && patch.default_locale !== "en") {
    throw new DomainError(ERROR_CODES.VALIDATION, { fields: ["default_locale"] });
  }
  const assignments: string[] = ["updated_at = now()"];
  const values: unknown[] = [input.companyId];
  if (patch.name !== undefined) {
    values.push(patch.name.trim());
    assignments.push(`name = $${values.length}`);
  }
  if (patch.default_locale !== undefined) {
    values.push(patch.default_locale);
    assignments.push(`default_locale = $${values.length}`);
  }
  if (patch.reply_promise_days !== undefined) {
    values.push(patch.reply_promise_days);
    assignments.push(`reply_promise_days = $${values.length}`);
  }
  if (patch.show_score_to_candidate !== undefined) {
    values.push(patch.show_score_to_candidate);
    assignments.push(`show_score_to_candidate = $${values.length}`);
  }
  if (patch.public_links_disabled !== undefined) {
    values.push(patch.public_links_disabled);
    assignments.push(`public_links_disabled = $${values.length}`);
  }
  await pool.query(`UPDATE companies SET ${assignments.join(", ")} WHERE id = $1`, values);
  await audit(pool, {
    companyId: input.companyId,
    actorType: "staff",
    actorId: input.actorId,
    action: "company.update",
    entity: "companies",
    entityId: input.companyId,
    meta: { fields: Object.keys(patch) },
  });
  return getCompanySettings(pool, input.companyId);
}

export async function listMembers(pool: Pool, companyId: string): Promise<TeamMember[]> {
  const rows = (await pool.query(
    `SELECT id, email, name, role, status, last_login_at FROM staff_users WHERE company_id = $1 ORDER BY created_at`,
    [companyId],
  )).rows;
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    last_login_at: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
  }));
}

/** دعوة عضو برابط لمرة واحدة صالح 7 أيام (US-C17). */
export async function inviteMember(deps: AuthDeps, input: { companyId: string; actorId: string; body: InviteMemberRequest }): Promise<InviteMemberResponse> {
  const email = input.body.email.trim().toLowerCase();
  const company = (await deps.pool.query("SELECT name FROM companies WHERE id = $1", [input.companyId])).rows[0];
  const invite = await createInviteToken(deps, input.companyId, email, input.body.name);
  // توجيه الواجهة بالهاش: الصفحة والرمز في جزء الرابط (webUrl) وإلا فتح الرابط صفحة الدخول بلا رمز
  await deps.pool.query(
    "INSERT INTO email_log (company_id, to_email, template, payload) VALUES ($1, $2, 'staff-invite', $3)",
    [input.companyId, email, JSON.stringify({ company_name: company?.name ?? "", link: webUrl(deps.webBaseUrl, `/accept?token=${invite.token}`) })],
  );
  await audit(deps.pool, { companyId: input.companyId, actorType: "staff", actorId: input.actorId, action: "member.invite", entity: "staff_users", entityId: invite.memberId, meta: { role: "hr" } });
  return { member_id: invite.memberId, expires_at: invite.expiresAt.toISOString() };
}

/** تعطيل عضو أو إعادة تفعيله: العضو المعطل يُرفض في طلبه التالي (US-C17).
 * الوصول لعضو من شركة أخرى يعود 404 — لا نكشف وجوده. */
export async function updateMemberStatus(deps: AuthDeps, input: { companyId: string; actorId: string; memberId: string; body: UpdateMemberRequest }): Promise<TeamMember> {
  const member = (await deps.pool.query("SELECT id FROM staff_users WHERE id = $1 AND company_id = $2", [input.memberId, input.companyId])).rows[0];
  if (!member) throw new DomainError(ERROR_CODES.NOT_FOUND);
  if (member.id === input.actorId) throw new DomainError(ERROR_CODES.FORBIDDEN, { reason: "self_update" });
  const row = (await deps.pool.query(
    `UPDATE staff_users SET status = $2, session_version = session_version + 1, updated_at = now()
      WHERE id = $1 AND company_id = $3 RETURNING id, email, name, role, status, last_login_at`,
    [input.memberId, input.body.status, input.companyId],
  )).rows[0];
  await audit(deps.pool, {
    companyId: input.companyId,
    actorType: "staff",
    actorId: input.actorId,
    action: input.body.status === "disabled" ? "member.disable" : "member.enable",
    entity: "staff_users",
    entityId: input.memberId,
  });
  return { id: row.id, email: row.email, name: row.name, role: row.role, status: row.status, last_login_at: row.last_login_at ? new Date(row.last_login_at).toISOString() : null };
}

/** تفعيل الشركة بأمر المشغّل مع سطر تدقيق بفاعل operator (خطة M1). */
/** (المرحلة 4-ب) إيقاف شركة: يغلق دخول موظفيها ومسارات متقدميها كافةً
 * (الدعوات والروابط العامة)، ومن له محاولة جارية يستكملها. */
export async function suspendCompany(pool: Pool, slug: string): Promise<{ id: string; name: string } | null> {
  const row = (await pool.query(
    `UPDATE companies SET status = 'suspended', updated_at = now() WHERE slug = $1 AND status = 'active' RETURNING id, name`,
    [slug],
  )).rows[0];
  if (!row) return null;
  await audit(pool, { companyId: row.id, actorType: "operator", action: "company.suspend", entity: "companies", entityId: row.id });
  return row;
}

export async function activateCompany(pool: Pool, slug: string): Promise<{ id: string; name: string } | null> {
  const row = (await pool.query(
    `UPDATE companies SET status = 'active', updated_at = now() WHERE slug = $1 AND status = 'pending' RETURNING id, name`,
    [slug],
  )).rows[0];
  if (!row) return null;
  await audit(pool, { companyId: row.id, actorType: "operator", action: "company.activate", entity: "companies", entityId: row.id });
  return row;
}
