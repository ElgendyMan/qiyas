import type { AcceptInviteResponse, CompanySettings, InviteMemberResponse, LoginResponse, MeResponse, RegisterResponse, TeamMember, UpdateCompanyRequest } from "@qiyas/contracts";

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
export async function api<T>(path: string, init: { method?: string; json?: unknown; body?: BodyInit; contentType?: string } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
    credentials: "include",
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
