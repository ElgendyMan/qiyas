/** الوقت من الخادم فقط (المواصفات 9): الواجهة تعرض التوقيت المحلي للمستخدم، لكن كل قرار وقت يُتخذ هنا. */
export function nowIso(now: Date = new Date()): string {
  return now.toISOString();
}

export function isoMinutesFromNow(minutes: number, now: Date = new Date()): string {
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

export function isoMinutesAgo(minutes: number, now: Date = new Date()): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}
