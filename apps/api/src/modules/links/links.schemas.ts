/** مخططات الروابط العامة (US-C10): سقف استخدامات من 1 إلى 500 وتاريخ انتهاء إلزامي. */
import { MAX_LINK_USES, MIN_LINK_USES } from "@qiyas/contracts";

export const createLinkSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["max_uses", "expires_at"],
    properties: {
      max_uses: { type: "integer", minimum: MIN_LINK_USES, maximum: MAX_LINK_USES },
      // ISO 8601؛ كون المستقبل إلزامي يفحصه المنطق المشترك لرسالة واضحة عند الحقل
      expires_at: { type: "string", minLength: 10, maxLength: 40 },
    },
  },
};

export const updateLinkSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["is_paused"],
    properties: { is_paused: { type: "boolean" } },
  },
};
