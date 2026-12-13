/** تجزئة كلمات المرور بـ argon2id (المواصفات 9.2) عبر @noble/hashes — JS خالص بلا اعتمادات أصيلة.
 * معاملات OWASP: t=2، m=19456 كيلوبايت، p=1. الصيغة المخزنة تحمل المعاملات نفسها ليُتحقق منها لاحقًا.
 * (المرحلة 3-ب) التجزئة في خيط worker: النسخة المتزامنة (~600ms) تحجب حلقة الأحداث
 * أثناء كل تسجيل/دخول/استعادة فتجري خارج الخادم — الواجهة صارت async، والصيغة المخزنة نفسها
 * فكلمات المرور القديمة تظل صالحة بلا هجرة. */

import { randomBytes, timingSafeEqual } from "node:crypto";
import { Worker } from "node:worker_threads";
import { argon2id } from "@noble/hashes/argon2";

const PARAMS = { t: 2, m: 19_456, p: 1 };

const WORKER_URL = new URL("./password.worker.ts", import.meta.url);
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(WORKER_URL, { execArgv: [] });
    worker.unref?.();
    worker.on("message", (msg: { id: number; [k: string]: unknown }) => {
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      if (msg.error) job.reject(new Error(String(msg.error)));
      else job.resolve(msg);
    });
    worker.on("error", (err) => {
      // الخيط مات: أسقط المعلّق وأعد المحاولة بخيط جديد عند الطلب التالي
      for (const job of pending.values()) job.reject(err);
      pending.clear();
      worker = null;
    });
  }
  return worker;
}

function ask<T>(payload: { op: "hash" | "verify"; password: string; stored?: string }): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    try {
      getWorker().postMessage({ id, ...payload });
    } catch (err) {
      pending.delete(id);
      reject(err as Error);
    }
  });
}

export async function hashPassword(password: string): Promise<string> {
  const { stored } = await ask<{ stored: string }>({ op: "hash", password });
  return stored;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  try {
    const { ok } = await ask<{ ok: boolean }>({ op: "verify", password, stored });
    return Boolean(ok);
  } catch {
    return false;
  }
}

/** تجزئة وهمية متزامنة (زمن توحيد الاستجابة) — تُحسب مرة واحدة عند التحميل كما كانت. */
function syncHash(password: string): string {
  const salt = randomBytes(16);
  const hash = argon2id(password, salt, PARAMS);
  return `$argon2id$v=1$t=${PARAMS.t}$m=${PARAMS.m}$p=${PARAMS.p}$${salt.toString("base64")}$${Buffer.from(hash).toString("base64")}`;
}

export const DUMMY_HASH = syncHash("timing-equalizer-dummy-password");

/** تحقق متزامن للضرورات القصوى فقط (بلا خيط) — ليس للمسارات الساخنة. */
export function verifyPasswordSync(password: string, stored: string | null): boolean {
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
