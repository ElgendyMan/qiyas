import type { Pool, PoolClient } from "pg";

/** كتابة سطر تدقيق — الاستثناء الوحيد المسموح لكتابة وحدة في جدول غير مملوكه (الخطة 2.3). */
export interface AuditEntry {
  companyId: string | null;
  actorType: "staff" | "operator";
  actorId?: string;
  action: string;
  entity: string;
  entityId?: string;
  meta?: Record<string, unknown>;
}

export async function audit(db: Pool | PoolClient, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (company_id, actor_type, actor_id, action, entity, entity_id, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [entry.companyId, entry.actorType, entry.actorId ?? null, entry.action, entry.entity, entry.entityId ?? null, JSON.stringify(entry.meta ?? {})],
  );
}
