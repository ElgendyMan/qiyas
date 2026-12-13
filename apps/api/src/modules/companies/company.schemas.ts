/** مخططات عقود الشركة والفريق. */
const EMAIL_PATTERN = "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$";

export const updateCompanySchema = {
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      name: { type: "string", minLength: 1, maxLength: 120 },
      default_locale: { type: "string", enum: ["ar", "en"] },
      reply_promise_days: { type: "integer", minimum: 1, maximum: 30 },
      show_score_to_candidate: { type: "boolean" },
      public_links_disabled: { type: "boolean" },
    },
  },
};

export const inviteMemberSchema = {
  body: {
    type: "object",
    required: ["email"],
    additionalProperties: false,
    properties: {
      email: { type: "string", pattern: EMAIL_PATTERN, minLength: 5, maxLength: 120 },
      name: { type: "string", minLength: 1, maxLength: 80 },
    },
  },
};

export const updateMemberSchema = {
  body: {
    type: "object",
    required: ["status"],
    additionalProperties: false,
    properties: { status: { type: "string", enum: ["active", "disabled"] } },
  },
};
