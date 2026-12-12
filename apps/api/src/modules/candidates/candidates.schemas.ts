/** مخططات دخول ملف المتقدم وخط القرار (US-C15 وUS-C16). */
import { PIPELINE_STAGES } from "@qiyas/contracts";

export const stageChangeSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["to_stage"],
    properties: {
      to_stage: { type: "string", enum: [...PIPELINE_STAGES] },
      // إلزامية الملاحظة عند القبول أو الرفض يفحصها المنطق (US-C15)
      note: { anyOf: [{ type: "string", minLength: 1, maxLength: 2000 }, { type: "null" }] },
    },
  },
};
