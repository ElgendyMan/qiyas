import type {
  AcceptInviteResponse,
  ApplyIdentity,
  ApplyIdentityRequest,
  ApplyIntro,
  AttemptEventResponse,
  AttemptEventTypeName,
  AttemptState,
  CompanySettings,
  CreateLinkRequest,
  CreateTestRequest,
  CreatedLink,
  InviteMemberResponse,
  InvitationListQuery,
  InvitationListResponse,
  InvitationPreview,
  JobTemplateSummary,
  LinkSummary,
  LoginResponse,
  MeResponse,
  QuestionListQuery,
  QuestionListResponse,
  QuestionShape,
  QuestionView,
  RegisterResponse,
  ResendInvitationResponse,
  SaveAnswerRequest,
  SaveAnswerResponse,
  SendInvitationsRequest,
  SendInvitationsResponse,
  StartAttemptRequest,
  StartAttemptResponse,
  SubmitAttemptResponse,
  TeamMember,
  TestDetail,
  TestListQuery,
  TestListResponse,
  UpdateCompanyRequest,
  UpdateLinkRequest,
  UpdateTestRequest,
} from "@qiyas/contracts";
import { toQuery } from "./query.js";

export interface ApiErrorShape {
  code: string;
  message_ar: string;
  message_en: string;
  details?: unknown;
}

/** خطأ الواجهة الخلفية بصيغتها الموحدة — الرسالة تُعرض بلغة المستخدم الحالية. */
export class ApiClientError extends Error {
  constructor(readonly shape: ApiErrorShape) {
    super(shape.code);
    this.name = "ApiClientError";
  }
}

/** نداء واحد للواجهة: كوكيز الجلسة مع كل طلب، وكل فشل يُرمى كصيغة موحدة. */
export async function api<T>(path: string, init: { method?: string; json?: unknown; body?: BodyInit; contentType?: string; keepalive?: boolean } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
    credentials: "include",
    // keepalive: يُرسل الطلب حتى لو أُغلق التبويب في اللحظة نفسها (إشارة مغادرة الصفحة)
    ...(init.keepalive ? { keepalive: true } : {}),
    ...(init.json !== undefined || init.body !== undefined
      ? { headers: { "content-type": init.contentType ?? "application/json" }, body: init.json !== undefined ? JSON.stringify(init.json) : init.body }
      : {}),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (body?.error) throw new ApiClientError(body.error);
    throw new ApiClientError({ code: "INTERNAL", message_ar: "حدث خطأ غير متوقع.", message_en: "An unexpected error occurred." });
  }
  return body as T;
}

export const authApi = {
  register: (json: { company_name: string; email: string; password: string }) => api<RegisterResponse>("/auth/register", { json }),
  login: (json: { email: string; password: string }) => api<LoginResponse>("/auth/login", { json }),
  logout: () => api<{ status: string }>("/auth/logout", { method: "POST" }),
  me: () => api<MeResponse>("/auth/me"),
  forgot: (json: { email: string }) => api<{ status: string }>("/auth/forgot-password", { json }),
  reset: (json: { token: string; new_password: string }) => api<{ status: string }>("/auth/reset-password", { json }),
  acceptInvite: (json: { token: string; password: string; name?: string }) => api<AcceptInviteResponse>("/auth/accept-invite", { json }),
};

export const companyApi = {
  settings: () => api<CompanySettings>("/companies/me"),
  update: (json: UpdateCompanyRequest) => api<CompanySettings>("/companies/me", { method: "PATCH", json }),
  uploadLogo: (file: File) => api<{ logo_url: string }>("/companies/me/logo", { method: "POST", body: file, contentType: file.type }),
  members: () => api<TeamMember[]>("/companies/me/users"),
  invite: (json: { email: string; name?: string }) => api<InviteMemberResponse>("/companies/me/users", { json }),
  setMemberStatus: (id: string, status: "active" | "disabled") => api<TeamMember>(`/users/${id}`, { method: "PATCH", json: { status } }),
};

const LIST_PATH = { bank: "/bank-questions", company: "/company-questions" } as const;

/** بنك الأسئلة (للقراءة) وأسئلة الشركة (US-C3 وUS-C4) — صفحات من 20 مع الفلاتر والبحث في الاستعلام. */
export const questionApi = {
  list: (source: keyof typeof LIST_PATH, query: QuestionListQuery) => api<QuestionListResponse>(`${LIST_PATH[source]}?${toQuery(query)}`),
  get: (id: string) => api<QuestionView>(`/company-questions/${id}`),
  create: (json: QuestionShape) => api<QuestionView>("/company-questions", { json }),
  update: (id: string, json: QuestionShape) => api<QuestionView>(`/company-questions/${id}`, { method: "PATCH", json }),
  remove: (id: string) => api<void>(`/company-questions/${id}`, { method: "DELETE" }),
};

/** قوالب الوظائف والاختبارات (US-C5 إلى US-C8)؛ الأرقام والقيم المنطقية تُرسل كما هي والخادم يفحص أنواعها. */
export const testApi = {
  templates: () => api<JobTemplateSummary[]>("/job-templates"),
  list: (query: TestListQuery) => api<TestListResponse>(`/tests?${toQuery(query)}`),
  get: (id: string) => api<TestDetail>(`/tests/${id}`),
  create: (json: CreateTestRequest) => api<TestDetail>("/tests", { json }),
  update: (id: string, json: UpdateTestRequest) => api<TestDetail>(`/tests/${id}`, { method: "PATCH", json }),
  publish: (id: string) => api<TestDetail>(`/tests/${id}/publish`, { method: "POST", json: {} }),
  archive: (id: string) => api<TestDetail>(`/tests/${id}/archive`, { method: "POST", json: {} }),
  copy: (id: string) => api<TestDetail>(`/tests/${id}/copy`, { method: "POST", json: {} }),
};

/** الدعوات والروابط العامة (US-C9 وUS-C10) — للمالك ومسؤول الموارد؛ لغة الرسالة اختيارية وإلا فالافتراضية للشركة. */
export const sharingApi = {
  invitations: (testId: string, query: InvitationListQuery) => api<InvitationListResponse>(`/tests/${testId}/invitations?${toQuery(query)}`),
  sendInvitations: (testId: string, json: SendInvitationsRequest) => api<SendInvitationsResponse>(`/tests/${testId}/invitations`, { json }),
  invitationPreview: (testId: string, locale?: "ar" | "en") => api<InvitationPreview>(`/tests/${testId}/invitations/preview?${toQuery({ locale })}`),
  // لغة الرسالة المعادة اختيارية: بلا جسم تبقى لغة الدعوة نفسها
  resendInvitation: (id: string) => api<ResendInvitationResponse>(`/invitations/${id}/resend`, { json: {} }),
  links: (testId: string) => api<LinkSummary[]>(`/tests/${testId}/links`),
  createLink: (testId: string, json: CreateLinkRequest) => api<CreatedLink>(`/tests/${testId}/links`, { json }),
  updateLink: (id: string, json: UpdateLinkRequest) => api<LinkSummary>(`/links/${id}`, { method: "PATCH", json }),
};

/** دخول المتقدم وأداء المحاولة (US-R1 إلى R8) — مسارات عامة بلا جلسة: رمز الدعوة أو الرابط أو المحاولة في العنوان. */
export const candidateApi = {
  apply: (token: string) => api<ApplyIntro>(`/apply/${encodeURIComponent(token)}`),
  identity: (token: string, json: ApplyIdentityRequest) => api<ApplyIdentity>(`/apply/${encodeURIComponent(token)}/identity`, { json }),
  start: (json: StartAttemptRequest) => api<StartAttemptResponse>("/attempts/start", { json }),
  attempt: (token: string) => api<AttemptState>(`/attempts/${encodeURIComponent(token)}`),
  // إشارة الجلسة: keepalive لما يُرسل لحظة مغادرة الصفحة أو إغلاقها
  event: (token: string, type: AttemptEventTypeName, options?: { keepalive?: boolean }) =>
    api<AttemptEventResponse>(`/attempts/${encodeURIComponent(token)}/events`, { json: { type }, keepalive: options?.keepalive }),
  // حفظ متكرر الأثر: الاختيار رقم الخيار، والمقال نصه — أحدهما فقط في الجسم
  saveAnswer: (token: string, questionId: string, json: SaveAnswerRequest) =>
    api<SaveAnswerResponse>(`/attempts/${encodeURIComponent(token)}/answers/${encodeURIComponent(questionId)}`, { method: "PUT", json }),
  submit: (token: string) => api<SubmitAttemptResponse>(`/attempts/${encodeURIComponent(token)}/submit`, { json: {} }),
};
