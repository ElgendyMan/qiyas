/**
 * مراحل خط القرار (US-C15): خمس مراحل، والملاحظة إلزامية عند القبول أو الرفض
 * (يفحصها القيد في القاعدة والواجهة معًا)، والنقل إلى المرحلة نفسها ليس نقلًا.
 */
import { PIPELINE_STAGES, STAGES_REQUIRING_NOTE, type PipelineStage } from "@qiyas/contracts";

export { PIPELINE_STAGES, STAGES_REQUIRING_NOTE };
export type { PipelineStage };

/** هل المرحلة من مراحل خط القرار الخمس؟ */
export function isPipelineStage(value: unknown): value is PipelineStage {
  return typeof value === "string" && (PIPELINE_STAGES as readonly string[]).includes(value);
}

/** هل تشترط هذه المرحلة ملاحظة مكتوبة عند النقل إليها؟ (القبول أو الرفض) */
export function stageRequiresNote(toStage: PipelineStage): boolean {
  return STAGES_REQUIRING_NOTE.includes(toStage);
}

/** هل النقل صالح؟ المرحلة نفسها ليست نقلًا، والملاحظة تُشترط عند القبول أو الرفض. */
export function stageChangeProblem(fromStage: PipelineStage | null, toStage: PipelineStage, note: string | null | undefined): "same_stage" | "note_required" | null {
  if (fromStage === toStage) return "same_stage";
  if (stageRequiresNote(toStage) && !(note ?? "").trim()) return "note_required";
  return null;
}
