/** كود تأكيد دخول المتقدم عبر الرابط العام (المرحلة 2 — نزاهة الاختبار):
 * كود 6 أرقام يُخزن بصمةً، صالح 10 دقائق، 5 محاولات إدخال، مهلة بين إعادة الإرسال،
 * وحدود لكل بريد ولكل IP — نجاحه يمنح تذكرة قصيرة العمر يشترطها start للبدء والاستكمال.
 * الدعوة الشخصية لا تحتاج شيئًا من هذا: رمزها غير قابل للتخمين أصلًا. */
import type { Pool, PoolClient } from "pg";
import { randomInt } from "node:crypto";
import { hashToken } from "@qiyas/core";
import { DomainError } from "../../shared/domain-error.js";
import { ERROR_CODES } from "@qiyas/contracts";

/** صلاحية الكود، تذكرة البدء، مهلة إعادة الإرسال، الحد الأدنى بين الأكواد. */
export const CONFIRM_CODE_TTL_MIN = 10;
export const CONFIRM_TICKET_TTL_SEC = 15 * 60;
export const CONFIRM_RESEND_COOLDOWN_SEC = 30;
/** حد إرسال الأكواد لكل بريد في نافذة ساعة، ولكل IP كذلك. */
export const CONFIRM_PER_EMAIL_HOURLY = 5;
export const CONFIRM_PER_IP_HOURLY = 20;
export const CONFIRM_MAX_INPUT_ATTEMPTS = 5;

export interface ConfirmDeps {
  pool: Pool;
  /** إرسال الكود بالبريد (طابور أو مزود مباشر) — يستدعيه المسار عند توليد كود جديد. */
  sendCode?: (email: string, code: string, companyName: string) => Promise<void>;
}

function fieldError(field: string, messageAr: string, messageEn: string): never {
  throw new DomainError(ERROR_CODES.VALIDATION, {
    fields: [field],
    field_errors: [{ field, message_ar: messageAr, message_en: messageEn }],
  });
}

/** 6 أرقام بصيغة نص (000000-999999) لا يبدأ بـ0 المُسقط. */
function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

const normalizeEmail = (value: string) => value.trim().toLowerCase();

/** توليد كود للبريد من رابط عام: يعاد الكود نفسه ضمن مهلة إعادة الإرسال (لا بريد جديد لكل ضغطة). */
export async function requestConfirmCode(
  deps: ConfirmDeps,
  input: { companyId: string; email: string; ip: string; companyName: string },
): Promise<{ status: "ok"; resent_after_sec?: number }> {
  const email = normalizeEmail(input.email);
  const row = (
    await deps.pool.query(
      `SELECT confirm_code_hash, confirm_sent_at, confirm_expires_at, confirm_attempts,
              (SELECT count(*)::int FROM candidates cc WHERE cc.company_id = $1 AND lower(cc.email) = $2 AND cc.confirm_sent_at > now() - interval '1 hour') AS email_hourly,
              (SELECT count(*)::int FROM candidates ci WHERE ci.company_id = $1 AND ci.confirm_ip = $3 AND ci.confirm_sent_at > now() - interval '1 hour') AS ip_hourly
         FROM candidates WHERE company_id = $1 AND lower(email) = $2`,
      [input.companyId, email, input.ip],
    )
  ).rows[0];
  if (!row) {
    // بريد لم يعرف بعد: يُنشأ صف متقدم (الاسم من البريد) ليسلم الكود — كما تفعل خطوة التعرف؛
    // الرسالة نفسها في الرد (لا كشف) والاختلاف الوحيد أن الكود فعلًا يرسل لصاحب البريد.
    await deps.pool.query(
      `INSERT INTO candidates (company_id, email, name) VALUES ($1, $2, $3)
       ON CONFLICT (company_id, lower(email)) DO NOTHING`,
      [input.companyId, email, email.split("@")[0] || "متقدم"],
    );
    return requestConfirmCode(deps, input);
  }
  if (Number(row.email_hourly) >= CONFIRM_PER_EMAIL_HOURLY) {
    fieldError("email", "طلبت أكوادًا كثيرة خلال الساعة؛ انتظر قبل طلب غيرها.", "Too many codes requested this hour; wait before requesting more.");
  }
  if (Number(row.ip_hourly) >= CONFIRM_PER_IP_HOURLY) {
    fieldError("email", "طلبت أكوادًا كثيرة من هذا الجهاز خلال الساعة؛ انتظر قبل طلب غيرها.", "Too many codes from this device this hour; wait before requesting more.");
  }
  // ضمن مهلة إعادة الإرسال: لا كود جديد (يفسد حصر المحاولات بإعادة التوليد)
  if (row.confirm_sent_at && Date.now() - new Date(row.confirm_sent_at).getTime() < CONFIRM_RESEND_COOLDOWN_SEC * 1000) {
    return { status: "ok", resent_after_sec: CONFIRM_RESEND_COOLDOWN_SEC };
  }
  const code = generateCode();
  await deps.pool.query(
    `UPDATE candidates
        SET confirm_code_hash = $3, confirm_expires_at = now() + make_interval(mins => $4::int),
            confirm_attempts = 0, confirm_sent_at = now(), confirm_ip = $5, updated_at = now()
      WHERE company_id = $1 AND lower(email) = $2`,
    [input.companyId, email, hashToken(code), CONFIRM_CODE_TTL_MIN, input.ip],
  );
  await deps.sendCode?.(email, code, input.companyName);
  return { status: "ok" };
}

/** التحقق من الكود: على النجاح تذكرة قصيرة العمر تشترطها startAttempt؛ وعلى الفشل تُحسب المحاولة. */
export async function verifyConfirmCode(
  deps: ConfirmDeps,
  input: { companyId: string; email: string; code: string },
): Promise<{ status: "ok"; ticket: string }> {
  const email = normalizeEmail(input.email);
  const row = (
    await deps.pool.query(
      `SELECT id, confirm_code_hash, confirm_expires_at, confirm_attempts FROM candidates
        WHERE company_id = $1 AND lower(email) = $2`,
      [input.companyId, email],
    )
  ).rows[0];
  const badCode = () =>
    fieldError("code", "الكود غير صحيح أو منتهي؛ اطلب كودًا جديدًا.", "The code is incorrect or expired; request a new one.");
  if (!row || !row.confirm_code_hash) badCode();
  if (new Date(row.confirm_expires_at).getTime() <= Date.now()) badCode();
  if (Number(row.confirm_attempts) >= CONFIRM_MAX_INPUT_ATTEMPTS) badCode();
  if (hashToken(input.code.trim()) !== row.confirm_code_hash) {
    await deps.pool.query(
      "UPDATE candidates SET confirm_attempts = confirm_attempts + 1, updated_at = now() WHERE company_id = $1 AND lower(email) = $2",
      [input.companyId, email],
    );
    badCode();
  }
  // نجاح: تذكرة قصيرة. الكود يبقى صالحًا حتى انتهائه الطبيعي (10 دقائق) فتذكرة
  // جديدة لمَن أعاد الدخول في الجلسة نفسها (الاستكمال بعد انقطاع) — التذكرة وحدها تُستهلك عند البدء.
  const ticket = `ctk_${randomInt(1, 2 ** 47).toString(36)}${randomInt(1, 2 ** 47).toString(36)}`;
  await deps.pool.query(
    `UPDATE candidates
        SET confirm_attempts = 0,
            confirm_ticket = $3, confirm_ticket_expires_at = now() + make_interval(secs => $4::int), updated_at = now()
      WHERE company_id = $1 AND lower(email) = $2`,
    [input.companyId, email, hashToken(ticket), CONFIRM_TICKET_TTL_SEC],
  );
  return { status: "ok", ticket };
}

/** تستهلكها startAttempt: صلاحية التذكرة لمرة واحدة (تُمسح فور القبول). */
export async function consumeTicket(pool: Pool | PoolClient, companyId: string, email: string, ticket: string | undefined | null): Promise<boolean> {
  if (!ticket) return false;
  const normalized = normalizeEmail(email);
  const row = (
    await pool.query(
      `SELECT confirm_ticket, confirm_ticket_expires_at FROM candidates
        WHERE company_id = $1 AND lower(email) = $2`,
      [companyId, normalized],
    )
  ).rows[0];
  if (!row || !row.confirm_ticket) return false;
  if (new Date(row.confirm_ticket_expires_at).getTime() <= Date.now()) return false;
  if (hashToken(ticket) !== row.confirm_ticket) return false;
  // تُستهلك فور البدء: لا تصلح لبدء ثانٍ
  await pool.query("UPDATE candidates SET confirm_ticket = NULL, confirm_ticket_expires_at = NULL WHERE company_id = $1 AND lower(email) = $2", [companyId, normalized]);
  return true;
}

/** بريد المتقدم في الدعوة الشخصية لا يمر هنا: رمز الدعوة سر غير قابل للتخمين. */
export const invitationNeedsNoCode = true;
