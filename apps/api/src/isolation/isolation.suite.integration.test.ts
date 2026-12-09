import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { tmpdir } from "node:os";
import { createApp } from "../app/createApp.js";
import { activateCompany } from "../modules/companies/company.service.js";
import { jar } from "../testing/jar.js";

/** مجموعة اختبار العزل (الخطة 2.3 و9.6): قراءة وكتابة ببيانات شركة من حساب شركة أخرى تُرفض كلها.
 *  الطبقات: الجلسة تُحمل الشركة من الخدمة لا من العميل، وكل استعلام يحمل company_id من السياق،
 *  والمفاتيح المركبة في القاعدة ترفض الإدراج العابر ولو أخطأ الاستعلام. */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

describe.skipIf(!url)("مجموعة اختبار العزل عبر المستأجرين", () => {
  let app: FastifyInstance;
  const jarA = jar();
  const jarB = jar();
  const emailA = `iso-a-${stamp}@iso.test`;
  const emailB = `iso-b-${stamp}@iso.test`;
  const nameA = `شركة ألف ${stamp}`;
  const nameB = `شركة باء ${stamp}`;
  const password = "password-12345";
  let companyAId = "";
  let companyBId = "";
  let ownerAId = "";
  let ownerBId = "";
  let memberBId = "";

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-iso-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    for (const [name, email] of [[nameA, emailA], [nameB, emailB]] as const) {
      const res = await app.inject({ method: "POST", url: "/api/auth/register", payload: { company_name: name, email, password } });
      expect(res.statusCode).toBe(201);
    }
    const pool = app.pgPool!;
    for (const email of [emailA, emailB]) {
      const slug = (await pool.query("SELECT c.slug FROM companies c JOIN staff_users su ON su.company_id = c.id WHERE su.email = $1", [email])).rows[0].slug;
      expect(await activateCompany(pool, slug)).not.toBeNull();
    }
    const ownerA = (await pool.query("SELECT id, company_id FROM staff_users WHERE email = $1", [emailA])).rows[0];
    const ownerB = (await pool.query("SELECT id, company_id FROM staff_users WHERE email = $1", [emailB])).rows[0];
    ownerAId = ownerA.id;
    companyAId = ownerA.company_id;
    ownerBId = ownerB.id;
    companyBId = ownerB.company_id;

    const loginA = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: emailA, password } });
    const loginB = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: emailB, password } });
    jarA.store(loginA);
    jarB.store(loginB);

    const invite = await app.inject({ method: "POST", url: "/api/companies/me/users", headers: jarB.header(), payload: { email: `iso-hr-${stamp}@iso.test`, name: "عضو باء" } });
    memberBId = invite.json().member_id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it("مالك A لا يرى عضو شركة B عند محاولة تعطيله (404) والعضو يبقى نشطًا", async () => {
    const res = await app.inject({ method: "PATCH", url: `/api/users/${memberBId}`, headers: jarA.header(), payload: { status: "disabled" } });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
    const status = (await app.pgPool!.query("SELECT status FROM staff_users WHERE id = $1", [memberBId])).rows[0].status;
    expect(status).toBe("invited");
  });

  it("بيانات الشركة «me» هي دائمًا بيانات المتصل لا غير", async () => {
    const a = await app.inject({ method: "GET", url: "/api/companies/me", headers: jarA.header() });
    const b = await app.inject({ method: "GET", url: "/api/companies/me", headers: jarB.header() });
    expect(a.json().name).toBe(nameA);
    expect(b.json().name).toBe(nameB);
  });

  it("قائمة الفريق تُظهر أعضاء الشركة نفسها فقط", async () => {
    const members = (await app.inject({ method: "GET", url: "/api/companies/me/users", headers: jarA.header() })).json() as Array<{ id: string }>;
    const ownIds = new Set((await app.pgPool!.query("SELECT id FROM staff_users WHERE company_id = $1", [companyAId])).rows.map((r) => r.id));
    expect(members.length).toBe(ownIds.size);
    for (const member of members) expect(ownIds.has(member.id)).toBe(true);
  });

  it("جلسة موقّعة تربط عضوًا بشركة ليست شركته تُرفض (مسار شركة بلا عضوية)", async () => {
    // رمز سليم التوقيع لكنه يزعم أن مالك A من شركة B — خطاف العضوية يجب أن يرفضه
    const forged = app.jwt.sign({ sub: ownerAId, cid: companyBId, sv: 1 });
    const res = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: `qiyas_session=${forged}` } });
    expect(res.statusCode).toBe(401);
  });

  it("تعديل إعدادات شركة الآخر غير ممكن أصلًا: كل مسار «me» يخدم شركة المتصل", async () => {
    const res = await app.inject({ method: "PATCH", url: "/api/companies/me", headers: jarA.header(), payload: { name: "اسم متسلل" } });
    expect(res.statusCode).toBe(200);
    const name = (await app.pgPool!.query("SELECT name FROM companies WHERE id = $1", [companyBId])).rows[0].name;
    expect(name).toBe(nameB);
  });

  it("القاعدة نفسها ترفض ملفًا لشركة برافع من شركة أخرى (المفاتيح المركبة)", async () => {
    await expect(
      app.pgPool!.query(
        "INSERT INTO files (company_id, uploaded_by, kind, storage_key, byte_size, mime) VALUES ($1, $2, 'logo', $3, 10, 'image/png')",
        [companyAId, ownerBId, `iso/${stamp}/x`],
      ),
    ).rejects.toThrow();
  });

  it("إخراج الخدمة يمر عبر عضوية الجلسة: بدون جلسة لا وصول إطلاقًا", async () => {
    const cases = [
      { method: "GET" as const, url: "/api/companies/me" },
      { method: "PATCH" as const, url: "/api/companies/me", payload: { name: "لا وصول" } },
      { method: "POST" as const, url: "/api/companies/me/users", payload: { email: `ghost-${stamp}@iso.test` } },
    ];
    for (const testCase of cases) {
      const res = await app.inject(testCase);
      expect(res.statusCode).toBe(401);
    }
  });
});
