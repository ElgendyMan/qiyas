/** تجزئة كلمات المرور بـ argon2id (المواصفات 9.2) عبر @noble/hashes — JS خالص بلا اعتمادات أصيلة.
 * معاملات OWASP: t=2، m=19456 كيلوبايت، p=1. الصيغة المخزنة تحمل المعاملات نفسها ليُتحقق منها لاحقًا. */
import { argon2id } from "@noble/hashes/argon2";
import { randomBytes, timingSafeEqual } from "node:crypto";

const PARAMS = { t: 2, m: 19_456, p: 1 };

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = argon2id(password, salt, PARAMS);
  return `$argon2id$v=1$t=${PARAMS.t}$m=${PARAMS.m}$p=${PARAMS.p}$${salt.toString("base64")}$${Buffer.from(hash).toString("base64")}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  try {
    const parts = stored.split("$");
    if (parts.length !== 8 || parts[1] !== "argon2id") return false;
    const params = { t: Number(parts[3].slice(2)), m: Number(parts[4].slice(2)), p: Number(parts[5].slice(2)) };
    const salt = Uint8Array.from(Buffer.from(parts[6], "base64"));
    const expected = Uint8Array.from(Buffer.from(parts[7], "base64"));
    const actual = argon2id(password, salt, params);
    const a = Buffer.from(actual);
    const b = Buffer.from(expected);
    return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** تجزئة وهمية لتوحيد زمن الاستجابة حين لا يوجد مستخدم أصلًا (ألا يتسرب الوجود من التوقيت). */
export const DUMMY_HASH = hashPassword("timing-equalizer-dummy-password");
