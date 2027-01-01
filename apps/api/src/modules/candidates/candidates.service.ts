/**
 * ملف المتقدم وخط القرار (US-C15 وUS-C16): نقلة مرحلة بملاحظة إلزامية عند القبول أو الرفض،
 * والملف الكامل بسيرته وكل محاولاته، ورفع السيرة (PDF أو DOCX حتى 5 ميغابايت) برابط تحميل
 * موقّع ينتهي بعد 15 دقيقة، والحذف النهائي الذي يسجَّل في التدقيق (مصفوفة الصلاحيات و9.4).
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type CandidateProfile,
  type CvFileInfo,
  type CvUploadResponse,
  type CvUrlResponse,
  type DeletedResponse,
  ERROR_CODES,
  type PipelineStage,
  type StageChangeResponse,
} from "@qiyas/contracts";
import { fileLinkUrl, isPipelineStage, stageChangeProblem } from "@qiyas/core";
import type { Pool } from "pg";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { fieldError } from "../../shared/field-error.js";
import { inTransaction } from "../../shared/transaction.js";
import { deleteFileBytes, softDeleteFile, storeFile } from "../files/files.service.js";
import { pipelineTimeline } from "../results/results.service.js";

const iso = (value: unknown): string | null => (value ? new Date(value as string).toISOString() : null);
const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));
const CV_MIMES = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"] as const;

/** ملف المتقدم (US-C16): بياناته وسيرته وسجل نقلاته وكل محاولاته في صفحة واحدة. */
export async function candidateProfile(pool: Pool, companyId: string, candidateId: string): Promise<CandidateProfile> {
  const head = (
    await pool.query(
      `SELECT cd.id, cd.name, cd.email, cd.current_stage, cd.created_at,
              f.id AS cv_id, f.original_filename, f.byte_size, f.mime
         FROM candidates cd
         LEFT JOIN files f ON f.company_id = cd.company_id AND f.id = cd.cv_file_id AND f.deleted_at IS NULL
        WHERE cd.company_id = $1 AND cd.id = $2`,
      [companyId, candidateId],
    )
  ).rows[0];
  if (!head) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const attempts = (
    await pool.query(
      `SELECT a.id, a.test_id, t.title_ar, t.title_en, a.attempt_no, a.status, a.final_score_pct, a.is_passed, a.submitted_at,
              round(100.0 * COALESCE((SELECT SUM(x.points_earned) FROM attempt_answers x
                    WHERE x.company_id = a.company_id AND x.attempt_id = a.id), 0)
                / NULLIF((SELECT SUM(q.points) FROM test_questions q
                    WHERE q.company_id = a.company_id AND q.id = ANY(a.question_order)), 0), 2) AS auto_score_pct
         FROM attempts a
         JOIN tests t ON t.company_id = a.company_id AND t.id = a.test_id
        WHERE a.company_id = $1 AND a.candidate_id = $2
        ORDER BY a.started_at DESC, a.attempt_no DESC`,
      [companyId, candidateId],
    )
  ).rows;
  return {
    candidate: {
      id: head.id,
      name: head.name,
      email: head.email,
      stage: head.current_stage,
      created_at: new Date(head.created_at).toISOString(),
      cv: head.cv_id
        ? { id: String(head.cv_id), filename: head.original_filename ?? "cv", byte_size: Number(head.byte_size), mime: head.mime }
        : null,
    },
    timeline: await pipelineTimeline(pool, companyId, candidateId),
    attempts: attempts.map((row) => {
      const final = row.status === "graded";
      return {
        id: String(row.id),
        test_id: String(row.test_id),
        test_title_ar: row.title_ar ?? null,
        test_title_en: row.title_en ?? null,
        attempt_no: Number(row.attempt_no),
        status: row.status,
        score_pct: final ? num(row.final_score_pct) : null,
        auto_score_pct: final ? null : num(row.auto_score_pct),
        passed: final ? row.is_passed === true : null,
        final: final,
        submitted_at: iso(row.submitted_at),
      };
    }),
  };
}

/** نقل متقدم بين مراحل القرار (US-C15): الملاحظة إلزامية عند القبول أو الرفض، والمرحلة نفسها ليست نقلًا. */
export async function changeStage(
  pool: Pool,
  input: { companyId: string; actorId: string; actorName: string; candidateId: string; toStage: PipelineStage; note: string | null | undefined },
): Promise<StageChangeResponse> {
  if (!isPipelineStage(input.toStage)) {
    throw fieldError([{ field: "to_stage", message_ar: "المرحلة من مراحل خط القرار الخمس.", message_en: "The stage must be one of the five pipeline stages." }]);
  }
  return inTransaction(pool, async (client) => {
    const candidate = (await client.query("SELECT id, current_stage FROM candidates WHERE company_id = $1 AND id = $2 FOR UPDATE", [input.companyId, input.candidateId]))
      .rows[0];
    if (!candidate) throw new DomainError(ERROR_CODES.NOT_FOUND);
    const problem = stageChangeProblem(candidate.current_stage as PipelineStage, input.toStage, input.note);
    if (problem === "same_stage") {
      throw fieldError([{ field: "to_stage", message_ar: "المتقدم في هذه المرحلة بالفعل؛ النقل إلى مرحلة أخرى.", message_en: "The candidate is already in this stage." }]);
    }
    if (problem === "note_required") {
      throw fieldError([
        { field: "note", message_ar: "ملاحظة إلزامية عند القبول أو الرفض.", message_en: "A note is required when accepting or rejecting." },
      ]);
    }
    const note = (input.note ?? "").trim() || null;
    const event = (
      await client.query(
        `INSERT INTO pipeline_events (company_id, candidate_id, from_stage, to_stage, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
        [input.companyId, input.candidateId, candidate.current_stage, input.toStage, note, input.actorId],
      )
    ).rows[0];
    await client.query("UPDATE candidates SET current_stage = $3, updated_at = now() WHERE company_id = $1 AND id = $2", [
      input.companyId,
      input.candidateId,
      input.toStage,
    ]);
    await audit(client, {
      companyId: input.companyId,
      actorType: "staff",
      actorId: input.actorId,
      action: "candidate.stage",
      entity: "candidate",
      entityId: input.candidateId,
      meta: { from_stage: candidate.current_stage, to_stage: input.toStage },
    });
    return {
      candidate_id: input.candidateId,
      stage: input.toStage,
      event: { id: String(event.id), from_stage: candidate.current_stage ?? null, to_stage: input.toStage, note, by_name: input.actorName, at: new Date(event.created_at).toISOString() },
    };
  });
}

/** رفع سيرة المتقدم (US-C16): PDF أو DOCX حتى 5 ميغابايت، والرفع الجديد يستبدل القديم ويحذفه من التخزين.
 * (P1-05) محو بايتات السبيرة القديمة بعد COMMIT لا قبله: فشل الاعتماد يُبقي الملف القديم سليمًا
 * مع تراجع السجلات، وفشل المعاملة بعد الكتابة يمحو الملف الجديد فلا يبقى يتيمًا. */
export async function uploadCv(
  pool: Pool,
  storageDir: string,
  input: { companyId: string; uploaderId: string; candidateId: string; bytes: Buffer; mime: string; filename?: string },
): Promise<CvUploadResponse> {
  if (!CV_MIMES.includes(input.mime as (typeof CV_MIMES)[number])) {
    throw fieldError([{ field: "cv", message_ar: "السيرة بصيغة PDF أو DOCX فقط.", message_en: "The CV must be a PDF or DOCX file." }]);
  }
  if (input.bytes.length === 0 || input.bytes.length > 5 * 1024 * 1024) {
    throw fieldError([{ field: "cv", message_ar: "حجم الملف حتى 5 ميغابايت.", message_en: "The file must be at most 5 MB." }]);
  }
  // مفتاح الملف الجديد المكتوب على القرص: إن فشلت المعاملة بعد كتابته مُحي فلا يتيم بلا سجل
  let writtenKey: string | null = null;
  try {
    return await inTransaction(pool, async (client, { afterCommit }) => {
      const candidate = (await client.query("SELECT id, cv_file_id FROM candidates WHERE company_id = $1 AND id = $2 FOR UPDATE", [input.companyId, input.candidateId])).rows[0];
      if (!candidate) throw new DomainError(ERROR_CODES.NOT_FOUND);
      const stored = await storeFile(client, {
        companyId: input.companyId,
        uploadedBy: input.uploaderId,
        kind: "cv",
        bytes: input.bytes,
        mime: input.mime,
        originalFilename: (input.filename ?? "").split(/[\\/]/).pop()?.slice(0, 200) || undefined,
        storageDir,
      });
      writtenKey = stored.storage_key;
      await client.query("UPDATE candidates SET cv_file_id = $3, updated_at = now() WHERE company_id = $1 AND id = $2", [
        input.companyId,
        input.candidateId,
        stored.id,
      ]);
      await audit(client, {
        companyId: input.companyId,
        actorType: "staff",
        actorId: input.uploaderId,
        action: "candidate.cv",
        entity: "candidate",
        entityId: input.candidateId,
        meta: { file_id: stored.id },
      });
      // تعليم القديم محذوفًا ناعمًا داخل المعاملة، ومحو بايتاته بعد الاعتماد فقط:
      // فشل COMMIT يُبقي الملف القديم على القرص مع تراجع كل السجلات فلا تُفقد سيرة أحد
      if (candidate.cv_file_id) {
        const oldKey = await softDeleteFile(client, String(candidate.cv_file_id));
        if (oldKey) afterCommit(() => deleteFileBytes(storageDir, oldKey));
      }
      return {
        cv: {
          id: String(stored.id),
          filename: (input.filename ?? "").split(/[\\/]/).pop()?.slice(0, 200) || "cv",
          byte_size: Number(stored.byte_size),
          mime: input.mime as CvFileInfo["mime"],
        },
      };
    });
  } catch (error) {
    // المعاملة تراجعت (قبل الاعتماد أو عنده): سجل الملف الجديد غير موجود فتُمحى بايتاته فلا يتيم
    if (writtenKey) await deleteFileBytes(storageDir, writtenKey).catch(() => {});
    throw error;
  }
}

/** رابط تحميل السيرة موقّعًا (US-C16 و9.2): ينتهي بعد 15 دقيقة من إصداره. */
export async function cvDownloadUrl(pool: Pool, secret: string, input: { companyId: string; candidateId: string }): Promise<CvUrlResponse> {
  const row = (
    await pool.query(
      `SELECT f.id FROM candidates cd
         JOIN files f ON f.company_id = cd.company_id AND f.id = cd.cv_file_id AND f.deleted_at IS NULL
        WHERE cd.company_id = $1 AND cd.id = $2`,
      [input.companyId, input.candidateId],
    )
  ).rows[0];
  if (!row) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const { url, exp } = fileLinkUrl(secret, String(row.id));
  return { url, expires_at: new Date(exp).toISOString() };
}

/**
 * الحذف النهائي لمتقدم (المالك وحده — مصفوفة الصلاحيات): به تُنفَّذ طلبات حذف بيانات المتقدم
 * فورًا، أي ضمن الثلاثين يومًا التي تسمح بها الخصوصية (9.4). يسجَّل في التدقيق قبل الحذف،
 * وتُمحى محاولاته وإجاباته ودعواته وسجل نقلاته وسيرته الذاتية من القاعدة ومن التخزين.
 */
export async function deleteCandidate(
  pool: Pool,
  storageDir: string,
  input: { companyId: string; actorId: string; candidateId: string },
): Promise<DeletedResponse> {
  return inTransaction(pool, async (client, { afterCommit }) => {
    const candidate = (
      await client.query("SELECT id, cv_file_id, lower(email) AS email FROM candidates WHERE company_id = $1 AND id = $2 FOR UPDATE", [input.companyId, input.candidateId])
    ).rows[0];
    if (!candidate) throw new DomainError(ERROR_CODES.NOT_FOUND);
    const counts = (
      await client.query(
        `SELECT (SELECT count(*)::int FROM attempts a WHERE a.company_id = $1 AND a.candidate_id = $2) AS attempts,
                (SELECT count(*)::int FROM invitations i WHERE i.company_id = $1 AND i.candidate_id = $2) AS invitations`,
        [input.companyId, input.candidateId],
      )
    ).rows[0];
    await audit(client, {
      companyId: input.companyId,
      actorType: "staff",
      actorId: input.actorId,
      action: "candidate.delete",
      entity: "candidate",
      entityId: input.candidateId,
      meta: { attempt_count: counts.attempts, invitation_count: counts.invitations, had_cv: candidate.cv_file_id !== null },
    });
    await client.query(
      `DELETE FROM attempt_answers WHERE company_id = $1 AND attempt_id IN
         (SELECT id FROM attempts WHERE company_id = $1 AND candidate_id = $2)`,
      [input.companyId, input.candidateId],
    );
    await client.query("DELETE FROM attempts WHERE company_id = $1 AND candidate_id = $2", [input.companyId, input.candidateId]);
    await client.query("DELETE FROM invitations WHERE company_id = $1 AND candidate_id = $2", [input.companyId, input.candidateId]);
    await client.query("DELETE FROM pipeline_events WHERE company_id = $1 AND candidate_id = $2", [input.companyId, input.candidateId]);
    // (المرحلة 4-أ) مسح أثر المتقدم الشخصي من سجل البريد أيضًا: بريده واسمه داخل رسائل
    // الدعوة/التأكيد/التذكير — بقاء الرسائل ببريده بعد حذفه يبقي بياناته الشخصية.
    if (candidate.email) {
      await client.query("DELETE FROM email_log WHERE company_id = $1 AND lower(to_email) = $2", [input.companyId, candidate.email]);
      // (P1-05 من مراجعة الإنتاج) أحداث إرسال أكواد التأكيد تحمل بريد المتقدم وعنوان IP ووقت الإرسال:
      // تُمحى في معاملة الحذف نفسها — المسح الدوري للقديم لا يساوي تنفيذ طلب الحذف فورًا
      await client.query("DELETE FROM confirm_code_events WHERE company_id = $1 AND lower(email) = $2", [input.companyId, candidate.email]);
    }
    await client.query("DELETE FROM candidates WHERE company_id = $1 AND id = $2", [input.companyId, input.candidateId]);
    // (P1-05) حذف سجل السيرة داخل المعاملة، ومحو بايتاته بعد الاعتماد فقط:
    // تراجع الحذف (أي فشل قبله) يُبقي الملف على القرص مع السجلات كما كانت
    if (candidate.cv_file_id) {
      const storageKey = (await client.query("SELECT storage_key FROM files WHERE id = $1", [candidate.cv_file_id])).rows[0]?.storage_key;
      await client.query("DELETE FROM files WHERE id = $1", [candidate.cv_file_id]);
      if (storageKey) afterCommit(() => rm(join(storageDir, storageKey), { force: true }));
    }
    return { id: input.candidateId, deleted: true };
  });
}
