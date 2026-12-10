/** الدعوات والروابط العامة (US-C9 وUS-C10): حدود الدفعة والرابط، وحالات الدعوة، وصيغ قوائم الإدارة. */
import type { ListMeta } from "./questions.js";

/** حد الدفعة الواحدة من الدعوات البريدية؛ وما زاد يُرفض كله مع إرشاد التقسيم (US-C9). */
export const MAX_INVITATION_BATCH = 200;
/** سقف استخدامات الرابط العام (US-C10). */
export const MIN_LINK_USES = 1;
export const MAX_LINK_USES = 500;

/** صلاحية الدعوة بالأيام — قيمة افتراضية ثابتة في الكود (قرار خطة: 14 يومًا). */
export const INVITATION_TTL_DAYS = 14;

export const INVITATION_STATUSES = ["sent", "opened", "started", "completed", "expired"] as const;
export type InvitationStatusName = (typeof INVITATION_STATUSES)[number];

/** الدعوات التي لم يدخلها المتقدم بعد: تُعاد إرسالها (فردًا أو في دفعة)؛ و«بدأ» و«أنهى» لا تُعاد. */
export const RESENDABLE_STATUSES: readonly InvitationStatusName[] = ["sent", "opened", "expired"];

export interface SendInvitationsRequest {
  /** بريد واحد على الأقل؛ قيمته كما لُصق (يُنظَّف ويُصغَّر حروفه) ويُفحص نمطه في الخادم. */
  emails?: string[];
  /** نص ملف CSV كاملًا: عمود email (أو العمود الأول)؛ بديل عن emails. */
  csv_text?: string;
  /** لغة بريد الدعوة؛ يسقط إلى اللغة الافتراضية للشركة (US-C18). */
  locale?: "ar" | "en";
}

export interface SendInvitationsResponse {
  /** دعوات جديدة أُنشئت وأُرسلت. */
  created: number;
  /** بريد له دعوة سابقة لهذا الاختبار: الدعوة نفسها تُحدَّث وتُعاد (لا مكرر — القاعدة 3). */
  resent: number;
  /** متقدم بدأ الاختبار أو أنهاه: لا تُعاد دعوته. */
  skipped: number;
  /** ما أُرسل فعليًا (created + resent). */
  sent: number;
  /** صلاحية الدعوات الجديدة والمعاد إرسالها. */
  expires_at: string;
}

export interface InvitationCounts {
  sent: number;
  opened: number;
  started: number;
  completed: number;
  expired: number;
  /** مجموع الحالات كلها (تجاهلًا لفلتر الحالة). */
  total: number;
}

export interface InvitationSummary {
  id: string;
  candidate_email: string;
  candidate_name: string;
  status: InvitationStatusName;
  locale: "ar" | "en";
  sent_at: string;
  expires_at: string;
  created_at: string;
}

export interface InvitationListQuery {
  page?: number;
  page_size?: number;
  status?: InvitationStatusName;
  /** بحث في البريد. */
  q?: string;
}

export interface InvitationListResponse extends ListMeta {
  items: InvitationSummary[];
  /** عدادات الحالات الخمس للبحث الحالي (بلا فلتر الحالة) — تظهر مع كل قائمة. */
  counts: InvitationCounts;
}

export interface InvitationPreview {
  /** اللغة الفعلية للمعاينة: المطلوبة أو الافتراضية للشركة. */
  locale: "ar" | "en";
  subject: string;
  body: string;
}

/** إعادة الإرسال الفردي: لغة الرسالة المعادة اختيارية — وإلا تبقى لغة الدعوة. */
export interface ResendInvitationRequest {
  locale?: "ar" | "en";
}

export interface ResendInvitationResponse {
  id: string;
  status: "sent";
  locale: "ar" | "en";
  sent_at: string;
  expires_at: string;
}

export interface CreateLinkRequest {
  max_uses: number;
  /** ISO 8601، في المستقبل — إلزامي (US-C10). */
  expires_at: string;
}

export type LinkStateName = "active" | "exhausted" | "expired" | "paused";

export interface LinkSummary {
  id: string;
  max_uses: number;
  uses_count: number;
  remaining_uses: number;
  expires_at: string;
  is_paused: boolean;
  /** الحالة كما يحكمها الخادم: إيقاف، أو انتهاء تاريخ، أو استنفاد سقف، وإلا مفتوح (القاعدة 8). */
  state: LinkStateName;
  created_at: string;
}

/** يُعاد عند الإنشاء فقط: الرابط يُعرض مرة واحدة ثم يُحفظ تجزئته فقط (قرار خطة 9.2). */
export interface CreatedLink extends LinkSummary {
  url: string;
}

export interface UpdateLinkRequest {
  is_paused: boolean;
}
