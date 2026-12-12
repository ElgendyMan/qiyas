/** مخططات النتائج والمراجعة (US-C11 إلى US-C14). */
export const reviewGradeSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["points_earned"],
    // الدرجة كاملة أو جزءًا من درجة السؤال: بمنزلتين، والحد الأعلى يفحصه المنطق بدرجة السؤال
    properties: { points_earned: { type: "number", minimum: 0, maximum: 100 } },
  },
};

export const notificationMuteSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["muted"],
    properties: { muted: { type: "boolean" } },
  },
};
