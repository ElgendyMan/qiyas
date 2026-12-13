/**
 * الروابط العامة (US-C10 والقاعدة 8):
 * - تُنشأ للاختبار المنشور فقط، بسقف استخدامات من 1 إلى 500 وتاريخ انتهاء إلزامي في المستقبل.
 * - الرابط يُعرض مرة واحدة عند الإنشاء ثم يُحفظ تجزئة رمزه (قرار خطة 9.2).
 * - الإيقاف فوري: يغلق صفحة التعريف وبدء المحاولات؛ والاستئناف يعيد الباب لمن لم يبدأ.
 * - الحالة يحكمها الخادم: إيقاف، أو انتهاء تاريخ، أو استنفاد السقف، وإلا مفتوح.
 */

import { type CreatedLink, type CreateLinkRequest, ERROR_CODES, type LinkStateName, type LinkSummary, type UpdateLinkRequest } from "@qiyas/contracts";
import { generateToken, hashToken, isUuid, webUrl } from "@qiyas/core";
import type { Pool, QueryResultRow } from "pg";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { fieldError } from "../../shared/field-error.js";
import { inTransaction } from "../../shared/transaction.js";
import { lockOwnedTest, requirePublished } from "../sharing/access.js";
import type { Actor } from "../tests/tests.service.js";

const LINK_COLUMNS = "id, max_uses, uses_count, expires_at, is_paused, created_at";

/** حالة الرابط كما يرىها المتقدم الآن (القاعدة 8): الإيقاف أولًا ثم الانتهاء ثم الاستنفاد. */
export function linkStateOf(link: { is_paused: boolean; expires_at: Date | string; max_uses: number | string; uses_count: number | string }): LinkStateName {
  if (link.is_paused) return "paused";
  if (new Date(link.expires_at).getTime() <= Date.now()) return "expired";
  if (Number(link.uses_count) >= Number(link.max_uses)) return "exhausted";
  return "active";
}

function toSummary(row: QueryResultRow): LinkSummary {
  const maxUses = Number(row.max_uses);
  const usesCount = Number(row.uses_count);
  const isPaused = Boolean(row.is_paused);
  return {
    id: row.id,
    max_uses: maxUses,
    uses_count: usesCount,
    remaining_uses: Math.max(maxUses - usesCount, 0),
    expires_at: new Date(row.expires_at).toISOString(),
    is_paused: isPaused,
    state: linkStateOf({ is_paused: isPaused, expires_at: row.expires_at, max_uses: maxUses, uses_count: usesCount }),
    created_at: new Date(row.created_at).toISOString(),
  };
}

/** تاريخ الانتهاء: ISO 8601 بمنطقة زمنية (وقت مطلق) وفي المستقبل — إلزامي (US-C10). */
function parseExpiry(value: string): Date {
  const time = Date.parse(value);
  const zoned = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value.trim());
  if (!Number.isFinite(time) || !zoned || time <= Date.now()) {
    throw fieldError([
      { field: "expires_at", message_ar: "حدد تاريخ انتهاء صالحًا في المستقبل.", message_en: "Choose a valid expiry date in the future." },
    ]);
  }
  return new Date(time);
}

export async function createLink(pool: Pool, actor: Actor, testId: string, body: CreateLinkRequest, webBaseUrl: string): Promise<CreatedLink> {
  const expiresAt = parseExpiry(body.expires_at);
  return inTransaction(pool, async (client) => {
    const test = await lockOwnedTest(client, actor.companyId, testId);
    requirePublished(test.status);
    const token = generateToken();
    const row = (
      await client.query(
        `INSERT INTO test_links (company_id, test_id, token_hash, max_uses, expires_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${LINK_COLUMNS}`,
        [actor.companyId, testId, hashToken(token), body.max_uses, expiresAt, actor.actorId],
      )
    ).rows[0];
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "link.create",
      entity: "test_link",
      entityId: row.id,
      meta: { test_id: testId, max_uses: body.max_uses, expires_at: expiresAt.toISOString() },
    });
    // الرابط الكامل مرة واحدة: بعدها لا يمكن استعادته (تجزئة فقط)
    return { ...toSummary(row), url: webUrl(webBaseUrl, `apply/${token}`) };
  });
}

export async function listLinks(pool: Pool, companyId: string, testId: string): Promise<LinkSummary[]> {
  if (!isUuid(testId) || !(await pool.query("SELECT 1 FROM tests WHERE company_id = $1 AND id = $2", [companyId, testId])).rowCount) {
    throw new DomainError(ERROR_CODES.NOT_FOUND);
  }
  const rows = await pool.query(`SELECT ${LINK_COLUMNS} FROM test_links WHERE company_id = $1 AND test_id = $2 ORDER BY created_at DESC, id`, [companyId, testId]);
  return rows.rows.map(toSummary);
}

/** إيقاف فوري أو استئناف. الاستئناف لا يعيد فتح رابط اختبار مؤرشف (البند 14). */
export async function updateLink(pool: Pool, actor: Actor, linkId: string, body: UpdateLinkRequest): Promise<LinkSummary> {
  if (!isUuid(linkId)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return inTransaction(pool, async (client) => {
    const current = (
      await client.query(
        `SELECT l.id, l.is_paused, t.status AS test_status
           FROM test_links l JOIN tests t ON t.company_id = l.company_id AND t.id = l.test_id
          WHERE l.company_id = $1 AND l.id = $2 FOR UPDATE OF l`,
        [actor.companyId, linkId],
      )
    ).rows[0];
    // رابط شركة أخرى = غير موجود (عزل المستأجرين)
    if (!current) throw new DomainError(ERROR_CODES.NOT_FOUND);
    if (!body.is_paused) requirePublished(current.test_status);
    const row = (await client.query(`UPDATE test_links SET is_paused = $3 WHERE id = $1 AND company_id = $2 RETURNING ${LINK_COLUMNS}`, [
      linkId,
      actor.companyId,
      body.is_paused,
    ])).rows[0];
    if (row.is_paused !== current.is_paused) {
      await audit(client, {
        companyId: actor.companyId,
        actorType: "staff",
        actorId: actor.actorId,
        action: body.is_paused ? "link.pause" : "link.resume",
        entity: "test_link",
        entityId: linkId,
      });
    }
    return toSummary(row);
  });
}
