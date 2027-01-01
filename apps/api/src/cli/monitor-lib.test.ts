/** اختبارات منطق المراقبة (خطة 7.3): نوافذ السجل وأخطاء 5xx وزمن الحفظ والمئين 95 والنبضة ونسخة حديثة ومنع تكرار التنبيه. */
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { hasRecentBackup, lastHeartbeatAge, parseLogLine, percentile95, shouldSendAlert, trafficInWindow } from "./monitor-lib.js";

const NOW = Date.parse("2026-12-12T12:00:00Z");

describe("parseLogLine", () => {
  it("يقرأ سطر pino بالوقت والمستوى والرسالة وحالة الاستجابة وزمنها", () => {
    const line = parseLogLine('{"time":1797000000000,"level":30,"msg":"request completed","req":{"url":"/api/attempts/t/answers/q"},"res":{"statusCode":200},"responseTime":123.4}');
    expect(line).toMatchObject({ msg: "request completed", statusCode: 200, responseTime: 123.4 });
    expect(parseLogLine("ليس سجلًا")).toBeNull();
    expect(parseLogLine('{"time":"نص"}')).toBeNull();
  });
});

describe("trafficInWindow", () => {
  const line = (over: Partial<ReturnType<typeof parseLogLine> & object>) => ({ time: NOW - 60_000, level: 30, msg: "incoming request", ...over });

  it("عدّ الطلبات وأخطاء الخادم وأزمنة الحفظ داخل النافذة فقط، وبلا أزمنة لغير الحفظ", () => {
    // كل طلب سطران: «incoming request» ثم نتيجته — كما يكتب الخادم
    const traffic = trafficInWindow(
      [
        line({}),
        line({ msg: "request failed", level: 50, statusCode: 500 }),
        line({}),
        line({ msg: "request rejected", level: 40, statusCode: 429 }),
        line({}),
        line({ msg: "request completed", statusCode: 200, url: "/api/attempts/t/answers/q1", responseTime: 90 }),
        line({}),
        line({ msg: "request completed", statusCode: 200, url: "/api/attempts/t/answers/q2", responseTime: 300 }),
        line({}),
        line({ msg: "request completed", statusCode: 200, url: "/api/tests", responseTime: 50 }),
        line({ time: NOW - 20 * 60_000 }),
        line({ time: NOW - 20 * 60_000, msg: "request failed", level: 50, statusCode: 500 }),
      ],
      NOW,
      5 * 60_000,
    );
    expect(traffic).toEqual({ requests: 5, serverErrors: 1, saveTimes: [90, 300] });
  });
});

describe("percentile95", () => {
  it("المئين 95 للقيم المرتبة، والقائمة الفارغة بلا مئين", () => {
    expect(percentile95([100])).toBe(100);
    expect(percentile95([10, 20, 30, 40, 500])).toBe(500);
    expect(percentile95(Array.from({ length: 100 }, (_, i) => i + 1))).toBe(95);
    expect(percentile95([])).toBeNull();
  });
});

describe("lastHeartbeatAge", () => {
  it("عمر أحدث نبضة، ولانهاية إن لم تُوجد", () => {
    const lines = [
      { time: NOW - 20 * 60_000, level: 30, msg: "worker heartbeat" },
      { time: NOW - 2 * 60_000, level: 30, msg: "worker heartbeat" },
      { time: NOW - 60_000, level: 30, msg: "email queue processed" },
    ];
    expect(lastHeartbeatAge(lines, NOW)).toBe(2 * 60_000);
    expect(lastHeartbeatAge([{ time: NOW, level: 30, msg: "email queue processed" }], NOW)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("hasRecentBackup", () => {
  // ملفات نسخة مكتملة كما يكتبها backup.sh: القاعدة + علامة الاكتمال (+ الجرد)
  const done = (stamp: string) => [`qiyas-${stamp}.sql.gz`, `qiyas-${stamp}.counts`, `qiyas-${stamp}.complete`];

  it("نسخة داخل 26 ساعة متداولة تُقبل، وما خالف الصيغة أو التجاوز فلا", () => {
    const now = new Date("2026-12-12T08:00:00Z");
    expect(hasRecentBackup(done("20261212-030000"), now)).toBe(true);
    // نسخة أمس داخل النافذة المتداولة (19 ساعة) تُقبل رغم عبور منتصف الليل
    expect(hasRecentBackup(done("20261211-130000"), now)).toBe(true);
    // نسخة أمس داخل هامش الأمان فوق دورة النسخ (25 ساعة) تُقبل: تأخر لحظي لا إنذار كاذب
    expect(hasRecentBackup(done("20261211-070000"), now)).toBe(true);
    // نسخة خارج النافذة (43 ساعة) تُرفض
    expect(hasRecentBackup(done("20261210-130000"), now)).toBe(false);
    // طابع مستقبلي (ساعة أمام) يُرفض لا يُقبل
    expect(hasRecentBackup(done("20261212-090000"), now)).toBe(false);
    expect(hasRecentBackup(["qiyas-20261212-030000.sql"], now)).toBe(false);
    expect(hasRecentBackup([], now)).toBe(false);
  });

  it("ملف قاعدة بلا علامة اكتمال لا يُعد نسخة (P1-04): فشل أرشفة الملفات أو الجرد لا يظهر أخضر", () => {
    const now = new Date("2026-12-12T08:00:00Z");
    expect(hasRecentBackup(["qiyas-20261212-030000.sql.gz"], now)).toBe(false);
    // علامة نسخة أخرى لا تغني: العلامة تخص طابعها
    expect(hasRecentBackup(["qiyas-20261212-030000.sql.gz", "qiyas-20261211-030000.complete"], now)).toBe(false);
  });
});

describe("shouldSendAlert", () => {
  const mkState = (): string => `${tmpdir()}/qiyas-alert-state-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
  const now = new Date("2026-12-12T08:00:00Z");
  const HOUR = 60 * 60_000;

  it("بلا ملف حالة يُرسل دائمًا (الفشل يفتح لا يُسكت)", () => {
    expect(shouldSendAlert("a", now, undefined)).toBe(true);
  });

  it("أول تنبيه يُرسل، ونفس البصمة داخل نافذة الكتم لا، وتغيّرها يُرسل", () => {
    const file = mkState();
    expect(shouldSendAlert("خدمة ساقطة", now, file)).toBe(true);
    expect(shouldSendAlert("خدمة ساقطة", new Date(now.getTime() + 5 * 60_000), file)).toBe(false);
    expect(shouldSendAlert("خدمة ساقطة", new Date(now.getTime() + 3 * HOUR), file)).toBe(false);
    expect(shouldSendAlert("طابور البريد", new Date(now.getTime() + 3 * HOUR), file)).toBe(true);
  });

  it("انقضاء نافذة الكتم يعيد التذكير، والوقت المحفوظ أول إرسال للبصمة لا كل فحص", () => {
    const file = mkState();
    expect(shouldSendAlert("a", now, file)).toBe(true);
    // داخل النافذة: فحوص كثيرة لا تمدّد النافذة (وإلا ما انتهت أبدًا)
    expect(shouldSendAlert("a", new Date(now.getTime() + 5 * HOUR), file)).toBe(false);
    expect(shouldSendAlert("a", new Date(now.getTime() + 5.5 * HOUR), file)).toBe(false);
    // بعد النافذة من أول إرسال: يُرسل من جديد ويُعاد ضبط الوقت
    expect(shouldSendAlert("a", new Date(now.getTime() + 6.5 * HOUR), file)).toBe(true);
    expect(shouldSendAlert("a", new Date(now.getTime() + 7 * HOUR), file)).toBe(false);
  });

  it("مجلد حالة غير قابل للكتابة يُرسل دائمًا", () => {
    expect(shouldSendAlert("a", now, "/proc/qiyas-impossible/alerts.json")).toBe(true);
  });
});
