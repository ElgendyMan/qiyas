import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPool } from "@qiyas/db";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { storeFile } from "./files.service.js";

const url = process.env.DATABASE_URL;

/** (المرحلة 4-هـ) الملف وقاعدة البيانات ليسا معاملة واحدة: فشل الإدراج يجب
 * أن يُتبع بمحو الملف المكتوب فلا يبقى يتيمًا بلا سجل على القرص. */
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
