import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPool } from "@qiyas/db";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uploadCv } from "../candidates/candidates.service.js";
import { storeFile } from "./files.service.js";

const url = process.env.DATABASE_URL;

/** (المرحلة 4-هـ) الملف وقاعدة البيانات ليسا معاملة واحدة: فشل الإدراج يجب
 * أن يُتبع بمحو الملف المكتوب فلا يبقى يتيمًا بلا سجل على القرص.
 * (P1-05 من تدقيق الإنتاج) وفشل المعاملة أو اعتمادها لا يمس بايتات موجودة:
 * محو بايتات السيرة القديمة بعد COMMIT حصرًا، ومحو الجديدة اليتيمة عند التراجع. */
describe.skipIf(!url)("ملفات: محو تعويضي عند فشل الإدراج", () => {
  it("بايتات فارغة تفشل CHECK(byte_size>0) فيُمحى الملف المكتوب ولا يبقى يتيم", async () => {
    const pool: Pool = createPool(url!);
    const storageDir = await mkdtemp(join(tmpdir(), "qiyas-files-tx-"));
    try {
      // الشركة موجودة أصلًا (أول شركة) — المهم: إدراج يفشل بعد كتابة الملف
      const companyId = (await pool.query("SELECT id FROM companies LIMIT 1")).rows[0].id as string;
      const uploadedBy = (await pool.query("SELECT id FROM staff_users WHERE company_id = $1 LIMIT 1", [companyId])).rows[0].id as string;
      await expect(
        storeFile(pool, {
          companyId,
          kind: "cv",
          bytes: Buffer.alloc(0), // CHECK byte_size > 0 يفشل
          mime: "application/pdf",
          originalFilename: "empty.pdf",
          uploadedBy,
          storageDir,
        }),
      ).rejects.toThrow();
      // لا ملف يتيم: القرص نظيف بعد الفشل
      const cvDir = join(storageDir, "cv", companyId);
      expect((await readdir(cvDir)).length).toBe(0);
    } finally {
      await pool.end();
    }
  });
});

/** تجميعة أعطال محقونة (P1-05): غلاف Pool يفجّر الاستعلام الذي يحوي العلامة،
 * فتُحاكى فشوص ما بعد كتابة الملف — تحديث المرشح، والتدقيق، واعتماد COMMIT نفسه. */
const poolFailingOn = (pool: Pool, marker: string): Pool =>
  new Proxy(pool, {
    get(target, prop, receiver) {
      if (prop === "connect") {
        return async () => {
          const client: PoolClient = await target.connect();
          return new Proxy(client, {
            get(cTarget, cProp, cReceiver) {
              if (cProp === "query") {
                return async (text: unknown, values?: unknown[]) => {
                  if (typeof text === "string" && text.includes(marker)) throw new Error(`fault injected at: ${marker}`);
                  return cTarget.query(text as string, values);
                };
              }
              const value = Reflect.get(cTarget, cProp, cReceiver);
              return typeof value === "function" ? value.bind(cTarget) : value;
            },
          });
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as unknown as Pool;

describe.skipIf(!url)("سيرة المتقدم: الأعطال بين الملف والقاعدة لا تفقد ملفًا (P1-05)", () => {
  let pool: Pool;
  let companyId: string;
  let uploaderId: string;
  let candidateId: string;
  let storageDir: string;
  const PDF = Buffer.from("%PDF-1.4\n% Qiyas CV fixture\n");

  /** مفتاح ملف السيرة الحالي للمرشح، ووجود بايتاته على القرص. */
  const cvOnDisk = async (): Promise<{ key: string | null; exists: boolean }> => {
    const row = (await pool.query("SELECT cv_file_id FROM candidates WHERE id = $1", [candidateId])).rows[0];
    if (!row?.cv_file_id) return { key: null, exists: false };
    const file = (await pool.query("SELECT storage_key FROM files WHERE id = $1", [row.cv_file_id])).rows[0];
    if (!file) return { key: null, exists: false };
    try {
      await readFile(join(storageDir, file.storage_key));
      return { key: file.storage_key, exists: true };
    } catch {
      return { key: file.storage_key, exists: false };
    }
  };

  beforeAll(async () => {
    pool = createPool(url!);
    storageDir = await mkdtemp(join(tmpdir(), "qiyas-cv-tx-"));
    const slug = `cv-faults-${Date.now()}`;
    companyId = (await pool.query("INSERT INTO companies (name, slug) VALUES ('شركة أعطال السيرة', $1) RETURNING id", [slug])).rows[0].id;
    const role = (await pool.query("SELECT unnest(enum_range(NULL::staff_role)) AS role LIMIT 1")).rows[0].role;
    uploaderId = (await pool.query("INSERT INTO staff_users (company_id, email, name, role) VALUES ($1, $2, 'مالك', $3) RETURNING id", [companyId, `owner-${slug}@cv.test`, role])).rows[0].id;
    candidateId = (await pool.query("INSERT INTO candidates (company_id, email, name) VALUES ($1, $2, 'متقدم السيرة') RETURNING id", [companyId, `cand-${slug}@cv.test`])).rows[0].id;
  });
  afterAll(async () => {
    await pool.end();
  });

  it("رفع أول سيرة ينجح: بايتات على القرص وسجل مرتبط (الأساس الذي تُبنى عليه الأعطال)", async () => {
    const result = await uploadCv(pool, storageDir, { companyId, uploaderId, candidateId, bytes: PDF, mime: "application/pdf", filename: "first.pdf" });
    expect(result.cv.byte_size).toBe(PDF.length);
    const onDisk = await cvOnDisk();
    expect(typeof onDisk.key).toBe("string");
    expect(onDisk.exists).toBe(true);
  });

  it("فشل COMMIT بعد تعليم القديم: القديم باقٍ على القرص (لا يُفقد)، والجديد لا يتيم، والمرشح ما يزال على القديم", async () => {
    const before = await cvOnDisk();
    expect(before.exists).toBe(true);
    await expect(
      uploadCv(poolFailingOn(pool, "COMMIT"), storageDir, { companyId, uploaderId, candidateId, bytes: Buffer.concat([PDF, Buffer.from(" second")]), mime: "application/pdf", filename: "second.pdf" }),
    ).rejects.toThrow("fault injected");
    // القديم لم يُمسح: تراجع المعاملة أعاد السجلات وبقي الملف (هذا جوهر P1-05)
    const after = await cvOnDisk();
    expect(after.key).toBe(before.key);
    expect(after.exists).toBe(true);
    // والجديد ليس يتيمًا على القرص: ملف واحد فقط في مجلد السيرة
    const cvDir = join(storageDir, "cv", companyId);
    expect((await readdir(cvDir)).length).toBe(1);
  });

  it("فشل تحديث المرشح بعد كتابة الجديد: الجديد يُمحى (لا يتيم) والقديم سليم", async () => {
    const before = await cvOnDisk();
    expect(before.exists).toBe(true);
    await expect(
      uploadCv(poolFailingOn(pool, "UPDATE candidates SET cv_file_id"), storageDir, { companyId, uploaderId, candidateId, bytes: Buffer.concat([PDF, Buffer.from(" third")]), mime: "application/pdf", filename: "third.pdf" }),
    ).rejects.toThrow("fault injected");
    const after = await cvOnDisk();
    expect(after.key).toBe(before.key);
    expect(after.exists).toBe(true);
    const cvDir = join(storageDir, "cv", companyId);
    expect((await readdir(cvDir)).length).toBe(1);
  });

  it("استبدال ناجح: بايتات القديم تُمحى بعد الاعتماد والجديد هو المرجع", async () => {
    const before = await cvOnDisk();
    const result = await uploadCv(pool, storageDir, { companyId, uploaderId, candidateId, bytes: Buffer.concat([PDF, Buffer.from(" fourth")]), mime: "application/pdf", filename: "fourth.pdf" });
    expect(result.cv.byte_size).toBeGreaterThan(PDF.length);
    const after = await cvOnDisk();
    expect(after.key).not.toBe(before.key);
    expect(after.exists).toBe(true);
    // القديم مُحذف ناعمًا في السجل وبايتاته مُحيت بعد الاعتماد
    expect((await pool.query("SELECT deleted_at IS NOT NULL AS gone FROM files WHERE storage_key = $1", [before.key])).rows[0].gone).toBe(true);
    const cvDir = join(storageDir, "cv", companyId);
    expect((await readdir(cvDir)).length).toBe(1);
  });
});
