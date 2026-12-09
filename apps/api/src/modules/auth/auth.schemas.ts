/** مخططات عقود الطلب — التحقق المدمج في Fastify (AJV) والفشل يعود بالصيغة الموحدة 400. */
const EMAIL_PATTERN = "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$";

export const registerSchema = {
  body: {
    type: "object",
    required: ["company_name", "email", "password"],
    additionalProperties: false,
    properties: {
      company_name: { type: "string", minLength: 1, maxLength: 120 },
      email: { type: "string", pattern: EMAIL_PATTERN, minLength: 5, maxLength: 120 },
      password: { type: "string", minLength: 8, maxLength: 128 },
    },
  },
};

export const loginSchema = {
  body: {
    type: "object",
    required: ["email", "password"],
    additionalProperties: false,
    properties: {
      email: { type: "string", pattern: EMAIL_PATTERN, minLength: 5, maxLength: 120 },
      password: { type: "string", minLength: 1, maxLength: 128 },
    },
  },
};

export const forgotPasswordSchema = {
  body: {
    type: "object",
    required: ["email"],
    additionalProperties: false,
    properties: { email: { type: "string", pattern: EMAIL_PATTERN, minLength: 5, maxLength: 120 } },
  },
};

export const resetPasswordSchema = {
  body: {
    type: "object",
    required: ["token", "new_password"],
    additionalProperties: false,
    properties: {
      token: { type: "string", minLength: 20, maxLength: 200 },
      new_password: { type: "string", minLength: 8, maxLength: 128 },
    },
  },
};

export const acceptInviteSchema = {
  body: {
    type: "object",
    required: ["token", "password"],
    additionalProperties: false,
    properties: {
      token: { type: "string", minLength: 20, maxLength: 200 },
      password: { type: "string", minLength: 8, maxLength: 128 },
      name: { type: "string", minLength: 1, maxLength: 80 },
    },
  },
};
