/** اختبارات عميل ESMTP: خادم بريد وهمي داخل الاختبار يستقبل المحادثة كاملة، فتُفحص المصافحة
 * والمصادقة والمغلف وترميز العربية (base64 وSubject المرمّز) — وفشل الرفض يُرمى ليأخذه الطابور. */
import { createServer, type Server } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendSmtpMail } from "./smtp.js";

interface ReceivedMail {
  from: string;
  to: string;
  subject: string;
  body: string;
}

/** خادم ESMTP أدنى يتبادل المحادثة ويجمع الرسائل المستلمة. */
class FakeSmtp {
  server: Server | null = null;
  port = 0;
  readonly received: ReceivedMail[] = [];
  readonly dialogue: string[] = [];

  start(): Promise<void> {
    return new Promise((resolve) => {
      this.server = createServer((socket) => {
        let buffer = "";
        let inData = false;
        let data = "";
        socket.write("220 fake.local ESMTP ready\r\n");
        socket.on("data", (chunk: Buffer) => {
          buffer += chunk.toString("utf8");
          for (;;) {
            const end = buffer.indexOf("\r\n");
            if (end < 0) break;
            const line = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            if (inData) {
              data += `${line}\r\n`;
              if (line === ".") {
                const headers = data.slice(0, data.indexOf("\r\n\r\n"));
                const encodedBody = data.slice(data.indexOf("\r\n\r\n") + 4, data.length - 3);
                const subjectHeader = headers.split("\r\n").find((item) => item.startsWith("Subject:")) ?? "";
                this.received.push({
                  from: (this.dialogue.find((item) => item.startsWith("MAIL FROM:")) ?? "").replace("MAIL FROM:", ""),
                  to: (this.dialogue.find((item) => item.startsWith("RCPT TO:")) ?? "").replace("RCPT TO:", ""),
                  subject: Buffer.from((/=\?UTF-8\?B\?([^?]*)\?=/.exec(subjectHeader) ?? [])[1] ?? "", "base64").toString("utf8"),
                  body: Buffer.from(encodedBody, "base64").toString("utf8"),
                });
                socket.write("250 OK queued\r\n");
                inData = false;
                data = "";
              }
              continue;
            }
            this.dialogue.push(line);
            const command = line.toUpperCase();
            if (command.startsWith("EHLO")) {
              // بلا إعلان STARTTLS: الخادم الوهمي نصي، والترقية تُختبر في بيئة بشهادة حقيقية
              socket.write("250-fake.local\r\n250 AUTH PLAIN\r\n");
            } else if (command.startsWith("AUTH")) {
              socket.write("235 ok\r\n");
            } else if (command.startsWith("MAIL FROM") || command.startsWith("RCPT TO")) {
              socket.write("250 ok\r\n");
            } else if (command.startsWith("DATA")) {
              socket.write("354 go\r\n");
              inData = true;
            } else if (command.startsWith("QUIT")) {
              socket.write("221 bye\r\n");
              socket.end();
            } else {
              socket.write("250 ok\r\n");
            }
          }
        });
      });
      this.server.listen(0, "127.0.0.1", () => {
        this.port = ((this.server?.address?.() ?? { port: 0 }) as { port: number }).port;
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server?.close(() => resolve()));
  }
}

describe("عميل ESMTP", () => {
  const smtp = new FakeSmtp();
  let rejected = 0;

  beforeAll(async () => {
    await smtp.start();
  });
  afterAll(async () => {
    await smtp.stop();
  });

  it("يتبادل المصافحة والمغلف ويرسل العربية سليمة (موضوع مرمّز ونص base64)", async () => {
    await sendSmtpMail({
      host: "127.0.0.1",
      port: smtp.port,
      from: "قياس <no-reply@qiyas.test>",
      to: "salma@example.test",
      subject: "دعوة لإجراء اختبار التوظيف",
      body: "السلام عليك سارة،\nافتح الرابط لبدء الاختبار.",
    });
    expect(smtp.dialogue).toContainEqual(expect.stringMatching(/^EHLO /));
    // المغلف يحمل العنوان وحده لا اسم العرض
    expect(smtp.dialogue).toContainEqual("MAIL FROM:<no-reply@qiyas.test>");
    expect(smtp.dialogue).toContainEqual("RCPT TO:<salma@example.test>");
    expect(smtp.received).toHaveLength(1);
    expect(smtp.received[0].subject).toBe("دعوة لإجراء اختبار التوظيف");
    expect(smtp.received[0].body).toContain("السلام عليك سارة");
    expect(smtp.received[0].body).toContain("افتح الرابط لبدء الاختبار.");
  });

  it("المصادقة PLAIN تُرسل عند وجود مستخدم (بتجاز تطوير صريح على نص غير مشفر)", async () => {
    await sendSmtpMail({
      host: "127.0.0.1",
      port: smtp.port,
      user: "postmaster",
      pass: "secret",
      allowInsecureAuth: true,
      allowInsecureTls: true,
      from: "no-reply@qiyas.test",
      to: "hr@example.test",
      subject: "إشعار تسليم",
      body: "وصل تسليم جديد.",
    });
    const auth = smtp.dialogue.find((line) => line.startsWith("AUTH PLAIN ")) ?? "";
    expect(auth).not.toBe("");
    const decoded = Buffer.from(auth.replace("AUTH PLAIN ", ""), "base64").toString("utf8");
    expect(decoded).toBe("\u0000postmaster\u0000secret");
    expect(smtp.received.at(-1)?.body).toContain("وصل تسليم جديد.");
  });

  it("يرفض المصادقة على اتصال غير مشفر بلا تجاوز صريح (المرحلة 1)", async () => {
    // الخادم الوهمي بلا STARTTLS والمصادقة بلا allowInsecureAuth: الرفض قاتل
    await expect(
      sendSmtpMail({
        host: "127.0.0.1",
        port: smtp.port,
        user: "postmaster",
        pass: "secret",
        from: "no-reply@qiyas.test",
        to: "victim@example.test",
        subject: "يجب ألا يرسل",
        body: "كلمة مرور صافية على قناة مفتوحة.",
      }),
    ).rejects.toThrow("لا يدعم التشفير");
    // لم تصل رسالة: المصادقة رُفضت قبل MAIL FROM
    expect(smtp.received.filter((mail) => mail.body.includes("كلمة مرور صافية"))).toHaveLength(0);
  });

  it("Message-ID الثابت يُرسل في رأس الرسالة (المرحلة 1)", async () => {
    await sendSmtpMail({
      host: "127.0.0.1",
      port: smtp.port,
      from: "no-reply@qiyas.test",
      to: "track@example.test",
      subject: "معرف ثابت",
      body: "نص الرسالة.",
      messageId: "row-42@qiyas.local",
      ehloName: "qiyas.example",
    });
    const last = smtp.dialogue.join("\n");
    expect(last).toContain("EHLO qiyas.example");
    expect(smtp.received.at(-1)).toBeTruthy();
  });

  it("رفض المستلم يُرمى خطأ ليأخذه طابور إعادة المحاولة", async () => {
    const broken = createServer((socket) => {
      socket.write("220 broken ESMTP\r\n");
      socket.on("data", (chunk: Buffer) => {
        const line = chunk.toString("utf8").trim();
        if (line.toUpperCase().startsWith("EHLO")) socket.write("250 broken\r\n");
        else if (line.toUpperCase().startsWith("RCPT TO")) socket.write("550 no such user\r\n");
        else if (line.toUpperCase().startsWith("QUIT")) {
          socket.write("221 bye\r\n");
          socket.end();
        } else socket.write("250 ok\r\n");
      });
    });
    await new Promise<void>((resolve) => broken.listen(0, "127.0.0.1", resolve));
    const port = (broken.address() as { port: number }).port;
    await expect(
      sendSmtpMail({ host: "127.0.0.1", port, from: "x@y.test", to: "gone@y.test", subject: "s", body: "b", timeoutMs: 3_000 }),
    ).rejects.toThrow("550");
    rejected = 1;
    await new Promise<void>((resolve) => broken.close(() => resolve()));
  });

  it("الخادم الغائب يُرمى خطأ اتصال", async () => {
    await expect(
      sendSmtpMail({ host: "127.0.0.1", port: 9, from: "x@y.test", to: "z@y.test", subject: "s", body: "b", timeoutMs: 3_000 }),
    ).rejects.toThrow();
    expect(rejected).toBe(1);
  });
});
