import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Pool, PoolClient } from "pg";

/** تخزين محلي على القرص (مجلد STORAGE_DIR — دائم ومشترك في الإنتاج)؛ واجهة S3 غير منفَّذة، والانتقال إليها يبدأ من هنا.
 * الصورة نفسها: مفتاح تخزين فريد وسجل في جدول files بملكية الشركة. */
export interface StoreFileInput {
  companyId: string;
  uploadedBy: string;
  kind: "logo" | "cv";
  bytes: Buffer;
  mime: string;
  originalFilename?: string;
  storageDir: string;
}

export interface StoredFile {
  id: string;
  storage_key: string;
  mime: string;
  byte_size: number;
}

/** يقبل اتصالًا مستقلًا أو معاملة جارية: الرفع داخل معاملة صاحب الطلب (سيرة المتقدم US-C16). */
type Db = Pool | PoolClient;

export async function storeFile(db: Db, input: StoreFileInput): Promise<StoredFile> {
  const id = randomUUID();
  const storageKey = `${input.kind}/${input.companyId}/${id}`;
  const fullPath = join(input.storageDir, storageKey);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, input.bytes);
  try {
    const row = (await db.query(
      `INSERT INTO files (id, company_id, kind, storage_key, byte_size, mime, original_filename, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, storage_key, mime, byte_size`,
      [id, input.companyId, input.kind, storageKey, input.bytes.length, input.mime, input.originalFilename ?? null, input.uploadedBy],
    )).rows[0];
    return row;
  } catch (error) {
    // (المرحلة 4-هـ) الملف وقاعدة البيانات ليسا معاملة واحدة: فشل الإدراج يُتبع
    // بمحو الملف المكتوب فلا يبقى يتيم بلا سجل (الآلة الأخرى — DELETE بجانب السجل — تمسحه)
    await rm(fullPath, { force: true }).catch(() => {});
    throw error;
  }
}

export async function readFileBytes(db: Db, storageDir: string, fileId: string): Promise<{ bytes: Buffer; mime: string; filename: string | null } | null> {
  const row = (await db.query("SELECT storage_key, mime, original_filename FROM files WHERE id = $1 AND deleted_at IS NULL", [fileId])).rows[0];
  if (!row) return null;
  return { bytes: await readFile(join(storageDir, row.storage_key)), mime: row.mime, filename: row.original_filename ?? null };
}

/** حذف ناعم داخل المعاملة (P1-05): يُعلَّم السجل فلا يُقرأ بعدها، ويُعاد مفتاح التخزين
 * لتمحى بايتاته بعد نجاح COMMIT (لا داخلها) — تراجع المعاملة يترك الملف سليمًا كما كان. */
export async function softDeleteFile(db: Db, fileId: string): Promise<string | null> {
  const row = (await db.query("UPDATE files SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING storage_key", [fileId])).rows[0];
  return row?.storage_key ?? null;
}

/** محو بايتات ملف من التخزين — عمل القرص الوحيد هنا: يُستدعى بعد اعتماد المعاملة فقط. */
export async function deleteFileBytes(storageDir: string, storageKey: string): Promise<void> {
  await rm(join(storageDir, storageKey), { force: true });
}

/** يحذف ملفًا حذفًا ناعمًا (اتصال مستقل بلا معاملة): تعليم السجل ثم محو البايتات. */
export async function deleteFile(db: Db, storageDir: string, fileId: string): Promise<void> {
  const storageKey = await softDeleteFile(db, fileId);
  if (storageKey) await deleteFileBytes(storageDir, storageKey);
}
