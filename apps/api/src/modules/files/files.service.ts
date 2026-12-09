import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

/** تخزين محلي للتطوير (الخطة 1.3: الإنتاج تخزين كائنات متوافق مع S3).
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

export async function storeFile(pool: Pool, input: StoreFileInput): Promise<StoredFile> {
  const id = randomUUID();
  const storageKey = `${input.kind}/${input.companyId}/${id}`;
  const fullPath = join(input.storageDir, storageKey);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, input.bytes);
  const row = (await pool.query(
    `INSERT INTO files (id, company_id, kind, storage_key, byte_size, mime, original_filename, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, storage_key, mime, byte_size`,
    [id, input.companyId, input.kind, storageKey, input.bytes.length, input.mime, input.originalFilename ?? null, input.uploadedBy],
  )).rows[0];
  return row;
}

export async function readFileBytes(pool: Pool, storageDir: string, fileId: string): Promise<{ bytes: Buffer; mime: string } | null> {
  const row = (await pool.query("SELECT storage_key, mime FROM files WHERE id = $1 AND deleted_at IS NULL", [fileId])).rows[0];
  if (!row) return null;
  return { bytes: await readFile(join(storageDir, row.storage_key)), mime: row.mime };
}
