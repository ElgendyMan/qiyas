import { describe, expect, it } from "vitest";
import { isPipelineStage, stageChangeProblem, stageRequiresNote } from "./stages.js";

describe("مراحل خط القرار", () => {
  it("الخمس مراحل معروفة وما سواها ليس مرحلة", () => {
    expect(isPipelineStage("interview")).toBe(true);
    expect(isPipelineStage("مقابلة")).toBe(false);
    expect(isPipelineStage("paused")).toBe(false);
  });

  it("الملاحظة إلزامية عند القبول أو الرفض واختيارية لغيرهما", () => {
    expect(stageRequiresNote("accepted")).toBe(true);
    expect(stageRequiresNote("rejected")).toBe(true);
    expect(stageRequiresNote("interview")).toBe(false);
    expect(stageRequiresNote("new")).toBe(false);
  });

  it("النقل للمرحلة نفسها ليس نقلًا، والقبول بلا ملاحظة مرفوض", () => {
    expect(stageChangeProblem("interview", "interview", null)).toBe("same_stage");
    expect(stageChangeProblem("interview", "accepted", "")).toBe("note_required");
    expect(stageChangeProblem("interview", "accepted", "عرض مقبول بعد المقابلة")).toBeNull();
    expect(stageChangeProblem("new", "tested", null)).toBeNull();
    expect(stageChangeProblem(null, "interview", "  ")).toBeNull();
  });
});
