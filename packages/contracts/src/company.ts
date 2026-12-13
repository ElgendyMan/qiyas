/** عقود الشركة والفريق والإعدادات (US-C17 وUS-C18). */
import type { CompanyStatusName } from "./auth.js";

export interface CompanySettings {
  id: string;
  name: string;
  slug: string;
  status: CompanyStatusName;
  default_locale: "ar" | "en";
  reply_promise_days: number;
  /** (المرحلة 2) إظهار الدرجة للمتقدم في رد التسليم — الافتراضي false (الإخفاء). */
  show_score_to_candidate: boolean;
  /** (المرحلة 2) تعطيل الرابط العام للشركة: دعوات شخصية فقط. */
  public_links_disabled: boolean;
  logo_url: string | null;
}

export interface UpdateCompanyRequest {
  name?: string;
  default_locale?: "ar" | "en";
  reply_promise_days?: number;
  show_score_to_candidate?: boolean;
  public_links_disabled?: boolean;
}

export type StaffStatusName = "invited" | "active" | "disabled";

export interface TeamMember {
  id: string;
  email: string;
  name: string;
  role: "owner" | "hr";
  status: StaffStatusName;
  last_login_at: string | null;
}

export interface InviteMemberRequest {
  email: string;
  name?: string;
}

export interface InviteMemberResponse {
  member_id: string;
  expires_at: string;
}

export interface UpdateMemberRequest {
  status: "active" | "disabled";
}
