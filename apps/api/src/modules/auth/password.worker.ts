/** عامل خيط worker لتجزئة كلمات المرور argon2id خارج الحلقة الرئيسية (المرحلة 3-ب):
 * التجزئة المتزامنة (~600ms بمعاملات OWASP) تُطفئ الخادم أثناء كل تسجيل/دخول/استعادة،
 * فتجري هنا في خيط منفصل ويبقى الخادم يستقبل الطلبات.
 * يعمل عبر tsx (كما يُشغَّل التطبيق كله) — الملف يُستورد بمعناه كوحدة ESM. */

import { randomBytes } from "node:crypto";
import { parentPort } from "node:worker_threads";
import { argon2id } from "@noble/hashes/argon2";

const port = parentPort;
if (!port) throw new Error("password.worker requires worker_threads");

port.on("message", (job: { id: number; op: "hash" | "verify"; password: string; stored?: string }) => {
  const reply = (payload: Record<string, unknown>) => port.postMessage({ id: job.id, ...payload });
  try {
    if (job.op === "hash") {
      const salt = randomBytes(16);
      const hash = Buffer.from(argon2id(job.password, salt, { t: 2, m: 19_456, p: 1 })).toString("base64");
      reply({ stored: `$argon2id$v=1$t=2$m=19456$p=1$${salt.toString("base64")}$${hash}` });
      return;
    }
    const parts = String(job.stored ?? "").split("$");
    if (parts.length !== 8 || parts[1] !== "argon2id") {
      reply({ ok: false });
      return;
    }
    const params = { t: Number(parts[3].slice(2)), m: Number(parts[4].slice(2)), p: Number(parts[5].slice(2)) };
    const salt = Uint8Array.from(Buffer.from(parts[6], "base64"));
    const expected = Uint8Array.from(Buffer.from(parts[7], "base64"));
    const actual = argon2id(job.password, salt, params);
    const a = Buffer.from(actual);
    const b = Buffer.from(expected);
    reply({ ok: a.length === b.length && a.length > 0 && a.equals(b) });
  } catch {
    reply({ error: "hash-failed" });
  }
});
