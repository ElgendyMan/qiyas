/**
 * عميل ESMTP صغير بلا تبعيات (المعلم السادس — البند 7: بريد الدعوة والإشعار يصل خلال دقيقة):
 * مصافحة EHLO، وSTARTTLS إن عرضها الخادم ولم يكن الاتصال مشفرًا أصلًا، ومصادقة PLAIN اختيارية،
 * ثم MAIL/RCPT/DATA برسالة UTF-8 بترميز base64 فتصل العربية سليمة إلى صناديق الوارد.
 * الفشل يرمى كخطأ، وطابور العامل يعيد المحاولة بتراجع متزايد (لا يغيّر هذا العميل دلالاته).
 */
import { connect as connectTcp, type Socket } from "node:net";
import { connect as connectTls, type TLSSocket } from "node:tls";

export interface SmtpOptions {
  host: string;
  port: number;
  /** الاتصال مشفر من البداية (SMTPS على 465)؛ وإلا فيُستخدم STARTTLS إن عرضه الخادم. */
  secure?: boolean;
  user?: string;
  pass?: string;
  /** المرسل كما يظهر في المغلف و«From». */
  from: string;
  to: string;
  subject: string;
  body: string;
  /** مهلة كل خطوة بالمللي (الافتراضي 10 ثوانٍ). */
  timeoutMs?: number;
  /** معرف الرسالة الثابت لكل صف طابور: Message-ID واحد للرسالة الواحدة في كل محاولاتها (تتبع الأثر والتكرار). */
  messageId?: string;
  /** اسم EHLO (المعرف في الرحلة): من البيئة، واسم المضيف الافتراضي للإنتاج. */
  ehloName?: string;
  /** تجاوز التحقق فادح لشهادة TLS — للتطوير فقط؛ يُرفض في الإنتاج. */
  allowInsecureTls?: boolean;
  /** يسمح بالمصادقة على اتصال غير مشفر (كلمة المرور صافية) — للتطوير فقط؛ يُرفض في الإنتاج. */
  allowInsecureAuth?: boolean;
  /** مضيفون محل ثقة للتطوير المحلي (مثل مستلم اختبار) — لا يُستخدم للإرسال الإنتاجي. */
  trustedHosts?: string[];
}

interface Reply {
  code: number;
  lines: string[];
}

/** المغلف يريد العنوان وحده: صندوق «From: قياس <no-reply@…>» يُرسل «<no-reply@…>». */
const envelopeOf = (address: string) => `<${(/<([^>]*)>/.exec(address)?.[1] ?? address).trim()}>`;
const utf8Header = (value: string) => `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;

/** حوار SMTP على مقبس واحد؛ مقبس STARTTLS يُستبدل من الداخل فيستمر الحوار بلا انقطاع. */
class SmtpDialogue {
  private buffer = "";
  private socket: Socket | TLSSocket;
  private readonly waiters: { resolve: (reply: Reply) => void; reject: (error: Error) => void }[] = [];

  constructor(
    socket: Socket | TLSSocket,
    private readonly timeoutMs: number,
    private readonly host: string,
    private readonly tlsOptions: { rejectUnauthorized: boolean },
  ) {
    this.socket = socket;
    this.listen();
    socket.setTimeout(timeoutMs, () => this.fail(new Error("انتهت مهلة الاتصال بخادم البريد")));
  }

  private listen(): void {
    this.socket.setEncoding("utf8");
    this.socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      // الرد مكتمل حين آخر سطر فيه «NNN » بلا شرطة تالية (رد متعدد الأسطر ينتهي بها)
      const lastLine = this.buffer.trimEnd().split(/\r?\n/).at(-1) ?? "";
      if (!/^\d{3} /.test(lastLine)) return;
      const lines = this.buffer.trimEnd().split(/\r?\n/);
      this.buffer = "";
      this.waiters.shift()?.resolve({ code: Number(lines.at(-1)?.slice(0, 3)), lines });
    });
    this.socket.on("error", (error: Error) => this.fail(error));
    this.socket.on("close", () => this.fail(new Error("اتصال البريد انقطع")));
  }

  private fail(error: Error): void {
    this.waiters.shift()?.reject(error);
  }

  async expect(...accept: number[]): Promise<Reply> {
    const reply = await new Promise<Reply>((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error("انتهت مهلة انتظار رد خادم البريد")), this.timeoutMs);
      this.waiters.push({
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
    if (accept.length > 0 && !accept.includes(reply.code)) {
      throw new Error(`رد خادم البريد ${reply.code}: ${reply.lines.join(" | ")}`);
    }
    return reply;
  }

  send(line: string): void {
    this.socket.write(`${line}\r\n`);
  }

  /** STARTTLS: طبقة TLS تُلف المقبس نفسه فيستمر الحوار على الجلسة المشفرة. */
  async upgradeTls(): Promise<void> {
    this.socket.removeAllListeners("data");
    this.socket.removeAllListeners("error");
    this.socket.removeAllListeners("close");
    this.socket.setTimeout(0);
    // الشهادة تُتحقق ضد اسم المضيف (rejectUnauthorized من خيارات الاستدعاء)
    const tlsSocket = connectTls({ socket: this.socket as Socket, servername: this.host, rejectUnauthorized: this.tlsOptions.rejectUnauthorized });
    await new Promise<void>((resolve, reject) => {
      tlsSocket.once("secureConnect", () => resolve());
      tlsSocket.once("error", reject);
    });
    this.socket = tlsSocket;
    this.listen();
    tlsSocket.setTimeout(this.timeoutMs, () => this.fail(new Error("انتهت مهلة الاتصال بخادم البريد")));
  }

  async close(): Promise<void> {
    this.send("QUIT");
    await this.expect(221).catch(() => undefined);
    this.socket.destroy();
  }
}

/** رسالة واحدة عبر خادم SMTP: يرمى عند أي فشل ليأخذه طابور إعادة المحاولة.
 * أمان النقل: يتحقق من شهادة الخادم دائمًا (رفض غير مصرح به) إلا بتجاوز تطوير صريح،
 * والمصادقة لا تسير على اتصال غير مشفر — إن لم يكن STARTTLS متاحًا والاتصال ليس SMTPS رُفض الإرسال. */
export async function sendSmtpMail(options: SmtpOptions): Promise<void> {
  if (!options.host) throw new Error("SMTP_HOST غير معيَّن");
  const timeoutMs = options.timeoutMs ?? 10_000;
  const rejectUnauthorized = !options.allowInsecureTls;
  const raw = options.secure
    ? await new Promise<TLSSocket>((resolve, reject) => {
        const socket = connectTls({ host: options.host, port: options.port, servername: options.host, rejectUnauthorized }, () => resolve(socket));
        socket.on("error", reject);
      })
    : await new Promise<Socket>((resolve, reject) => {
        const socket = connectTcp({ host: options.host, port: options.port }, () => resolve(socket));
        socket.on("error", reject);
      });
  const dialogue = new SmtpDialogue(raw, timeoutMs, options.host, { rejectUnauthorized });
  try {
    await dialogue.expect(220);
    let ehlo = await ehloOf(dialogue, options.ehloName);
    let tlsActive = Boolean(options.secure);
    if (!options.secure && ehlo.lines.some((line) => /^250[- ]STARTTLS\b/i.test(line))) {
      dialogue.send("STARTTLS");
      await dialogue.expect(220);
      await dialogue.upgradeTls();
      tlsActive = true;
      ehlo = await ehloOf(dialogue, options.ehloName);
    }
    // المصادقة على اتصال غير مشفر ترفض: كلمة المرور صافية في AUTH PLAIN
    if (options.user && !tlsActive && !options.allowInsecureAuth) {
      throw new Error("خادم البريد لا يدعم التشفير (STARTTLS/SMTPS): رُفضت المصادقة على اتصال مفتوح");
    }
    if (options.user) {
      const credentials = Buffer.from(`\u0000${options.user}\u0000${options.pass ?? ""}`, "utf8").toString("base64");
      dialogue.send(`AUTH PLAIN ${credentials}`);
      await dialogue.expect(235);
    }
    dialogue.send(`MAIL FROM:${envelopeOf(options.from)}`);
    await dialogue.expect(250);
    dialogue.send(`RCPT TO:${envelopeOf(options.to)}`);
    await dialogue.expect(250, 251);
    dialogue.send("DATA");
    await dialogue.expect(354);
    // رأس الرسالة بترميز MIME للعربية، والنص base64 فلا يكسره أي وسيط في الطريق
    const headers = [
      `From: ${options.from}`,
      `To: ${options.to}`,
      `Subject: ${utf8Header(options.subject)}`,
      // معرف ثابت لكل محاولات الصف: يمنع ازدواج العرض عند إعادة المحاولة ويتيح تتبع الرسالة
      ...(options.messageId ? [`Message-ID: <${options.messageId}>`] : []),
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
    ].join("\r\n");
    const body = Buffer.from(options.body, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
    dialogue.send(`${headers}\r\n${body}\r\n.`);
    await dialogue.expect(250);
  } finally {
    await dialogue.close();
  }
}

function ehloOf(dialogue: SmtpDialogue, ehloName?: string): Promise<Reply> {
  dialogue.send(`EHLO ${ehloName || "qiyas.local"}`);
  return dialogue.expect(250);
}
