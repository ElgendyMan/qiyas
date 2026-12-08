/** الهجرة الأولى: مخطط قياس كاملًا من ملف SQL واحد هو مصدر الحقيقة نفسه
 * (packages/db/schema/0001_init.sql) الذي اجتاز 64 فحصًا على PostgreSQL 16.2
 * وخُطَّط له في القسم 3 من وثيقة الخطة. حِمل SQL خارج مجلد migrations حتى لا يعده
 * node-pg-migrate هجرة مستقلة. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const schemaDir = join(dirname(fileURLToPath(import.meta.url)), "..", "schema");

export const up = (pgm) => {
  pgm.sql(readFileSync(join(schemaDir, "0001_init.sql"), "utf8"));
};

export const down = (pgm) => {
  pgm.sql(readFileSync(join(schemaDir, "0001_init.down.sql"), "utf8"));
};
