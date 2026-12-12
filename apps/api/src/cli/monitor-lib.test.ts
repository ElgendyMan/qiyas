/** اختبارات منطق المراقبة (خطة 7.3): نوافذ السجل وأخطاء 5xx وزمن الحفظ والمئين 95 والنبضة ونسخة اليوم. */
import { describe, expect, it } from "vitest";
import { hasBackupOfToday, lastHeartbeatAge, parseLogLine, percentile95, trafficInWindow } from "./monitor-lib.js";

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

describe("hasBackupOfToday", () => {
  it("ملف نسخة اليوم بصيغة أداة النسخ، وما خالفه فلا", () => {
    const now = new Date("2026-12-12T08:00:00Z");
    expect(hasBackupOfToday(["qiyas-20261212-030000.sql.gz"], now)).toBe(true);
    expect(hasBackupOfToday(["qiyas-20261211-030000.sql.gz"], now)).toBe(false);
    expect(hasBackupOfToday(["qiyas-20261212-030000.sql"], now)).toBe(false);
    expect(hasBackupOfToday([], now)).toBe(false);
  });
});
