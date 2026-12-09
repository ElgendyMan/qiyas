/** عقود الهوية (US-C1 وUS-C2 وUS-C17). حالة الشركة في العقود pending_activation وفي القاعدة pending. */
export type CompanyStatusName = "pending_activation" | "active" | "suspended";

export interface RegisterRequest {
  company_name: string;
  email: string;
  password: string;
}

export interface RegisterResponse {
  company_id: string;
  status: "pending_activation";
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface CompanySummary {
  id: string;
  name: string;
  status: CompanyStatusName;
}

export interface LoginResponse {
  user_id: string;
  email: string;
  name: string;
  role: "owner" | "hr";
  company: CompanySummary;
}

export type MeResponse = LoginResponse;

export interface ForgotPasswordRequest {
  email: string;
}

export interface ForgotPasswordResponse {
  status: "ok";
}

export interface ResetPasswordRequest {
  token: string;
  new_password: string;
}

export interface AcceptInviteRequest {
  token: string;
  password: string;
  name?: string;
}

export interface AcceptInviteResponse {
  user_id: string;
  company_id: string;
}

export function companyStatusName(dbStatus: string): CompanyStatusName {
  if (dbStatus === "active" || dbStatus === "suspended") return dbStatus;
  return "pending_activation";
}
