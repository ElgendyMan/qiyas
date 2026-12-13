import type { FastifyInstance } from "fastify";
import { expect } from "vitest";
import { activateCompany } from "../modules/companies/company.service.js";
import { jar } from "./jar.js";
import { hashParam } from "./links.js";

export interface TestCompany {
  companyId: string;
  ownerId: string;
  ownerEmail: string;
  hrEmail: string;
  /** جلسة المالك — الشركة نشطة. */
  ownerJar: ReturnType<typeof jar>;
  /** جلسة مسؤول الموارد قبل دعوته — الشركة نشطة. */
  hrJar: ReturnType<typeof jar>;
}

const password = "password-12345";
const hrPassword = "hr-password-123";

/** شركة نشطة بمالك مسجَّل ومسؤول موارد قبل دعوته، وجلساتهما جاهزة — مدخل اختبارات المعلم الثاني وما بعده. */
export async function setupCompany(app: FastifyInstance, stamp: number, label: string): Promise<TestCompany> {
  const ownerEmail = `${label}-owner-${stamp}@qiyas.test`;
  const hrEmail = `${label}-hr-${stamp}@qiyas.test`;
  const ownerJar = jar();
  const hrJar = jar();

  const register = await app.inject({ method: "POST", url: "/api/auth/register", payload: { company_name: `شركة ${label} ${stamp}`, email: ownerEmail, password } });
  expect(register.statusCode).toBe(201);

  const pool = app.pgPool!;
  const slug = (await pool.query("SELECT c.slug FROM companies c JOIN staff_users su ON su.company_id = c.id WHERE su.email = $1", [ownerEmail])).rows[0].slug;
  expect(await activateCompany(pool, slug)).not.toBeNull();
  const owner = (await pool.query("SELECT id, company_id FROM staff_users WHERE email = $1", [ownerEmail])).rows[0];

  const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: ownerEmail, password } });
  expect(login.statusCode).toBe(200);
  ownerJar.store(login);

  const invite = await app.inject({ method: "POST", url: "/api/companies/me/users", headers: ownerJar.header(), payload: { email: hrEmail, name: "مسؤول موارد" } });
  expect(invite.statusCode).toBe(201);
  const link = (await pool.query("SELECT payload->>'link' AS link FROM email_log WHERE template = 'staff-invite' ORDER BY created_at DESC LIMIT 1")).rows[0].link;
  const accept = await app.inject({ method: "POST", url: "/api/auth/accept-invite", payload: { token: hashParam(link, "token")!, password: hrPassword, name: "مسؤول موارد" } });
  expect(accept.statusCode).toBe(200);
  const hrLogin = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: hrPassword } });
  expect(hrLogin.statusCode).toBe(200);
  hrJar.store(hrLogin);

  return { companyId: owner.company_id, ownerId: owner.id, ownerEmail, hrEmail, ownerJar, hrJar };
}

/** شركة قيد التفعيل بمالك لديه جلسة — لاختبار حجب المسارات قبل التفعيل. */
export async function setupPendingCompany(app: FastifyInstance, stamp: number, label: string): Promise<ReturnType<typeof jar>> {
  const email = `${label}-pending-${stamp}@qiyas.test`;
  const pendingJar = jar();
  const register = await app.inject({ method: "POST", url: "/api/auth/register", payload: { company_name: `شركة قيد التفعيل ${stamp}`, email, password } });
  expect(register.statusCode).toBe(201);
  const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email, password } });
  expect(login.statusCode).toBe(200);
  pendingJar.store(login);
  return pendingJar;
}
