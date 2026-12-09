/** معرفات ثابتة (UUIDv5) لبذر البنك: إعادة البذر لا تغيّر المعرف، والقوالب تشير إليه مباشرة. */
import { createHash } from "node:crypto";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** UUIDv5 وفق RFC 9542 (البند 5.5): SHA-1(بايتات النطاق الستة عشر + الاسم) ثم ضبط بتّي النسخة والمتغير. */
export function stableUuid(namespace: string, name: string): string {
  if (!isUuid(namespace)) throw new Error("نطاق UUIDv5 يجب أن يكون UUID صحيحًا.");
  const bytes = createHash("sha1")
    .update(Buffer.from(namespace.replaceAll("-", ""), "hex"))
    .update(name, "utf8")
    .digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = bytes.subarray(0, 16).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** نطاق أسماء بنك «قياس»: UUIDv5 مشتق من نطاق DNS المعياري للاسم qiyas.bank.v1 (إصدار البنك الأول). */
export const BANK_ID_NAMESPACE = stableUuid("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "qiyas.bank.v1");

/** مفتاح سؤال البنك (speciality:key) → معرف ثابت. */
export function bankQuestionId(key: string): string {
  const [speciality, ...rest] = key.split(":");
  return stableUuid(BANK_ID_NAMESPACE, `${speciality}/${rest.join(":")}`);
}
