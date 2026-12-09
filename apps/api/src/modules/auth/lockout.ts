/** التأخير التصاعدي بعد خمس محاولات دخول فاشلة في 15 دقيقة (US-C2).
 * العمودان: العدد ونافذته = وقت آخر فشل (نافذة منزلقة). بعد الخامسة يتضاعف الانتظار: 2، 4، 8 ... حتى 60 ثانية. */
export const FAILED_LOGIN_WINDOW_MS = 15 * 60_000;
export const MAX_FAILED_BEFORE_DELAY = 5;

/** عدد المحاولات الفاشلة الفعالة الآن (تتصفر بمضي 15 دقيقة على آخر فشل). */
export function activeFailures(count: number, windowStartedAt: Date | null, now: Date): number {
  if (!windowStartedAt) return 0;
  return now.getTime() - windowStartedAt.getTime() <= FAILED_LOGIN_WINDOW_MS ? count : 0;
}

/** ثواني الانتظار المفروضة بعد آخر فشل (0 قبل الخامسة). */
export function escalationDelaySec(failures: number): number {
  if (failures < MAX_FAILED_BEFORE_DELAY) return 0;
  return Math.min(60, 2 ** (failures - 4));
}

/** الثواني المتبقية قبل السماح بمحاولة جديدة. */
export function retryAfterSec(failures: number, lastFailureAt: Date, now: Date): number {
  const allowedAt = lastFailureAt.getTime() + escalationDelaySec(failures) * 1000;
  return Math.max(0, Math.ceil((allowedAt - now.getTime()) / 1000));
}
