import type {
  AcceptInviteResponse,
  ApplyIdentity,
  ApplyIdentityRequest,
  ApplyIntro,
  AttemptEventResponse,
  AttemptEventTypeName,
  AttemptState,
  CandidateProfile,
  CandidateReport,
  CompanySettings,
  ComparisonRow,
  ConfirmCodeResponse,
  CreatedLink,
  CreateLinkRequest,
  CreateTestRequest,
  CvUploadResponse,
  CvUrlResponse,
  DeletedResponse,
  InvitationListQuery,
  InvitationListResponse,
  InvitationPreview,
  InviteMemberResponse,
  JobTemplateSummary,
  LinkSummary,
  LoginResponse,
  MeResponse,
  NotificationMuteResponse,
  QuestionListQuery,
  QuestionListResponse,
  QuestionShape,
  QuestionView,
  RegisterResponse,
  RequestConfirmCodeRequest,
  ResendInvitationResponse,
  ReviewGradeResponse,
  ReviewQueueItem,
  SaveAnswerRequest,
  SaveAnswerResponse,
  SendInvitationsRequest,
  SendInvitationsResponse,
  StageChangeRequest,
  StageChangeResponse,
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
  VerifyConfirmCodeRequest,
  VerifyConfirmCodeResponse,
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
  // الحذف النهائي لاختبار مؤرشف (المالك وحده — المعلم الخامس)
  remove: (id: string) => api<DeletedResponse>(`/tests/${id}`, { method: "DELETE" }),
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
  // (المرحلة 7) كود تأكيد الرابط العام: طلب كود جديد والتحقق منه (المساران العامان بحدود معدل)
  requestCode: (token: string, json: RequestConfirmCodeRequest) =>
    api<ConfirmCodeResponse>(`/apply/${encodeURIComponent(token)}/confirm-code`, { json }),
  verifyCode: (token: string, json: VerifyConfirmCodeRequest) =>
    api<VerifyConfirmCodeResponse>(`/apply/${encodeURIComponent(token)}/verify-code`, { json }),
  attempt: (token: string) => api<AttemptState>(`/attempts/${encodeURIComponent(token)}`),
  // إشارة الجلسة: keepalive لما يُرسل لحظة مغادرة الصفحة أو إغلاقها
  event: (token: string, type: AttemptEventTypeName, options?: { keepalive?: boolean }) =>
    api<AttemptEventResponse>(`/attempts/${encodeURIComponent(token)}/events`, { json: { type }, keepalive: options?.keepalive }),
  // حفظ متكرر الأثر: الاختيار رقم الخيار، والمقال نصه — أحدهما فقط في الجسم
  saveAnswer: (token: string, questionId: string, json: SaveAnswerRequest) =>
    api<SaveAnswerResponse>(`/attempts/${encodeURIComponent(token)}/answers/${encodeURIComponent(questionId)}`, { method: "PUT", json }),
  submit: (token: string) => api<SubmitAttemptResponse>(`/attempts/${encodeURIComponent(token)}/submit`, { json: {} }),
};

/** نتائج المعلم الخامس: المقارنة ولوحة المتابعة (US-C11 وUS-C14) — مع الجسد ترويستان: وقت الخادم
 * يحسب به العميل انحراف ساعته فيعرض الوقت المتبقي تقديريًا، وحالة الكتم للعضو الحالي. */
async function comparisonOf(testId: string): Promise<{ rows: ComparisonRow[]; serverTime: string; muted: boolean }> {
  const res = await fetch(`/api/tests/${testId}/attempts`, { credentials: "include" });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (body?.error) throw new ApiClientError(body.error);
    throw new ApiClientError({ code: "INTERNAL", message_ar: "حدث خطأ غير متوقع.", message_en: "An unexpected error occurred." });
  }
  return {
    rows: (body ?? []) as ComparisonRow[],
    serverTime: res.headers.get("x-server-time") ?? new Date().toISOString(),
    muted: res.headers.get("x-notification-muted") === "1",
  };
}

/** النتائج والمراجعة (US-C11 إلى US-C14) — للمالك ومسؤول الموارد. */
export const resultsApi = {
  comparison: comparisonOf,
  report: (attemptId: string) => api<CandidateReport>(`/attempts/${attemptId}/report`),
  queue: () => api<ReviewQueueItem[]>("/reviews/queue"),
  grade: (answerId: string, pointsEarned: number) =>
    api<ReviewGradeResponse>(`/answers/${answerId}/review`, { method: "PATCH", json: { points_earned: pointsEarned } }),
  setMute: (testId: string, muted: boolean) => api<NotificationMuteResponse>(`/tests/${testId}/notification-mute`, { method: "PATCH", json: { muted } }),
};

/** ملف المتقدم وخط القرار (US-C15 وUS-C16) — للمالك ومسؤول الموارد؛ الحذف النهائي للمالك وحده. */
export const applicantApi = {
  profile: (candidateId: string) => api<CandidateProfile>(`/candidates/${candidateId}`),
  stage: (candidateId: string, json: StageChangeRequest) => api<StageChangeResponse>(`/candidates/${candidateId}/stage`, { method: "PATCH", json }),
  uploadCv: async (candidateId: string, file: File) => {
    const reply = await fetch(`/api/candidates/${candidateId}/cv?filename=${encodeURIComponent(file.name)}`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": file.type },
      body: file,
    });
    const body = await reply.json().catch(() => null);
    if (!reply.ok) {
      if (body?.error) throw new ApiClientError(body.error);
      throw new ApiClientError({ code: "INTERNAL", message_ar: "حدث خطأ غير متوقع.", message_en: "An unexpected error occurred." });
    }
    return body as CvUploadResponse;
  },
  cvUrl: (candidateId: string) => api<CvUrlResponse>(`/candidates/${candidateId}/cv-url`),
  remove: (candidateId: string) => api<DeletedResponse>(`/candidates/${candidateId}`, { method: "DELETE" }),
};
