/**
 * روابط تحميل مؤقتة موقعة (US-C16 و9.2): توقيع HMAC-SHA256 على معرف الملف ووقت الانتهاء،
 * فتُقدَّم السيرة الذاتية بلا جلسة إلى أن ينتهي الرابط بعد 15 دقيقة من إصداره.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** صلاحية رابط التحميل الموقّع (US-C16): 15 دقيقة. */
export const SIGNED_URL_TTL_MS = 15 * 60_000;

const signature = (secret: string, fileId: string, exp: number): string =>
  createHmac("sha256", secret).update(`${fileId}.${exp}`).digest("hex");

/** يوقّع ملفًا حتى لحظة انتهاء بعينها: يُعاد الاثنان في الاستعلام `?exp=…&sig=…`. */
export function signFileLink(secret: string, fileId: string, ttlMs = SIGNED_URL_TTL_MS, now = Date.now()): { exp: number; sig: string } {
  const exp = now + ttlMs;
  return { exp, sig: signature(secret, fileId, exp) };
}

/** رابط التحميل كاملًا كما يُرسَل للشركة. */
export function fileLinkUrl(secret: string, fileId: string, ttlMs = SIGNED_URL_TTL_MS, now = Date.now()): { url: string; exp: number } {
  const { exp, sig } = signFileLink(secret, fileId, ttlMs, now);
  return { url: `/api/files/${encodeURIComponent(fileId)}?exp=${exp}&sig=${sig}`, exp };
}

/** يفحص توقيع رابط وانتهاءه؛ أي عبث بأحد المركبين يُرفض. */
export function verifyFileLink(secret: string, fileId: string, exp: unknown, sig: unknown, now = Date.now()): boolean {
  const expNumber = Number(exp);
  if (!Number.isFinite(expNumber) || expNumber < now) return false;
  // الطول بالبايتات لا بالمحارف: توقيع فيه محارف متعددة البايتات يرمي timingSafeEqual خطأ داخليًا بدل أن يُرفض
  const given = Buffer.from(typeof sig === "string" ? sig : "", "utf8");
  const expected = Buffer.from(signature(secret, fileId, expNumber), "utf8");
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}
