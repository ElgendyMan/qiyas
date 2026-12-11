/** منطق صفحتي دخول المتقدم (US-R1 إلى US-R3 وUS-R7): جسم البدء، وبيانات الباب المغلق، والعد التنازلي (القاعدة 1). */
import type { ApplyIdentity, ApplyIntro, AttemptQuestion, EntryClosedDetails, QuestionOption, StartAttemptRequest } from "@qiyas/contracts";
import { detailsOf } from "../../shared/errors.js";

export interface CandidateStep {
  candidate: { name: string; email: string } | null;
  attempts: { used: number; allowed: number; remaining: number };
  inProgress: boolean;
  trialNeeded: boolean;
}

/** ما يعرفه الباب عن الداخل: من خطوة التعرف (الرابط العام)، أو من الدعوة نفسها؛ وإلا فلا شيء بعد. */
export function stepOf(intro: ApplyIntro | null, identity: ApplyIdentity | null): CandidateStep | null {
  if (identity) return { candidate: identity.candidate, attempts: identity.attempts, inProgress: identity.in_progress, trialNeeded: identity.trial_needed };
  if (intro?.candidate) return { candidate: intro.candidate, attempts: intro.attempts, inProgress: intro.in_progress, trialNeeded: intro.trial_needed };
  return null;
}

/**
 * جسم البدء: مع الدعوة تُقرأ هوية المتقدم منها؛ ومع الرابط العام هي ما أدخله (اسمه المكتوب أو لا اسم).
 * الموافقة true دائمًا هنا: الزر لا يعمل إلا بعد تعليم مربعها (US-R2).
 */
export function startBody(via: "invitation" | "public_link", token: string, step: CandidateStep, locale: "ar" | "en", typedName: string | null): StartAttemptRequest {
  if (via === "invitation") return { invitation_token: token, public_link_token: null, consent: true, locale };
  return { invitation_token: null, public_link_token: token, candidate_name: typedName, candidate_email: step.candidate?.email ?? "", consent: true, locale };
}

const REASONS: readonly string[] = ["expired", "exhausted", "paused", "test_unavailable"];

/** بيانات الرسالة المهذبة إن كان الخطأ بابًا مغلقًا (السبب والباب والشركة والوظيفة)؛ وإلا null. */
export function closedDetails(error: unknown): EntryClosedDetails | null {
  const details = detailsOf(error);
  const reason = details.reason;
  if (typeof reason !== "string" || !REASONS.includes(reason)) return null;
  return {
    reason: reason as EntryClosedDetails["reason"],
    via: details.via === "invitation" ? "invitation" : "public_link",
    company_name: typeof details.company_name === "string" ? details.company_name : "",
    job_title: typeof details.job_title === "string" ? details.job_title : "",
    logo_url: typeof details.logo_url === "string" ? details.logo_url : null,
  };
}

/** ما بقي من المحاولة بالملّي لحظة العرض: فرق انتهائها ووقت الخادم، مطروحًا منه ما مضى منذ وصول الرد. */
export function remainingMs(expiresAt: string, serverTime: string, receivedAt: number, now: number): number {
  return Date.parse(expiresAt) - Date.parse(serverTime) - Math.max(now - receivedAt, 0);
}

/** صيغة ساعة:دقيقة:ثانية للعد التنازلي — بلا إشارة سالبة، والثواني تُقرَّب لأعلى حتى لا يظهر الصفر قبل انتهاء الوقت. */
export function formatCountdown(ms: number): string {
  const total = Math.max(Math.ceil(ms / 1000), 0);
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

/** تحذير آخر خمس دقائق (US-R5). */
export const LOW_TIME_MS = 5 * 60_000;

/** نص بلغة المحاولة، وباللغة الأخرى إن لم يُكتب بها. */
function pick(ar: string | null | undefined, en: string | null | undefined, lang: "ar" | "en"): string {
  return (lang === "ar" ? ar ?? en : en ?? ar) ?? "";
}

export function questionText(question: AttemptQuestion, lang: "ar" | "en"): string {
  return pick(question.title_ar, question.title_en, lang);
}

export function optionText(option: QuestionOption, lang: "ar" | "en"): string {
  return pick(option.text_ar, option.text_en, lang);
}

// حروف ترقيم الاختيارات (أ، ب، ج أو A، B، C) — والاختيارات في السؤال خمسة على الأكثر
const MARKS = {
  ar: ["أ", "ب", "ج", "د", "هـ", "و", "ز", "ح", "ط", "ي", "ك", "ل"],
  en: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"],
} as const;

/** حرف ترقيم الاختيار بلغة المحاولة؛ وما جاوز الاثني عشر يُرقَّم. */
export function optionMark(index: number, lang: "ar" | "en"): string {
  return MARKS[lang][index] ?? String(index + 1);
}
