#!/usr/bin/env node
/**
 * بوابة الإنتاج المصغّرة (بيئة التحضير بلا Docker): تنفذ سلوك infra/web.nginx.conf حرفيًا —
 * تخدم بناء الواجهة الثابت وتحوّل كل ما تحت /api إلى خدمة الواجهة الخلفية (بلا شرطة زائدة
 * فلا تسقط البادئة)، وتكتب X-Forwarded-For كما يفعل nginx، فيعمل TRUST_PROXY وحد المعدل لكل متقدم.
 * الاستخدام: node gateway.mjs (إعدادات: GATEWAY_PORT=3000، API_ORIGIN=http://localhost:8080، WEB_DIST=../../apps/web/dist)
 * في الإنتاج يُستخدم nginx بملف web.nginx.conf نفسه داخل حاويات docker-compose؛ هذه البوابة بديل
 * الاختبار في الصناديق التي لا nginx فيها، وبنفس السلوك المطلوب من الوكيل.
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";

const PORT = Number(process.env.GATEWAY_PORT ?? 3000);
const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:8080";
const WEB_DIST = process.env.WEB_DIST ?? new URL("../../apps/web/dist", import.meta.url).pathname;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const JSON_TYPE = "application/json; charset=utf-8";
const ROOT_DIST = resolve(WEB_DIST);

/** رد خطأ من البوابة بالصيغة نفسها التي تعيدها الخدمة (error.code ورسالتان)؛ وإن أُرسلت الترويسات قبل الخطأ يُقطع الاتصال بدل رمي استثناء ثانٍ. */
function sendJson(res, status, code, messageAr, messageEn, detail) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { "content-type": JSON_TYPE });
  res.end(JSON.stringify({ error: { code, message_ar: messageAr, message_en: messageEn }, ...(detail === undefined ? {} : { detail }) }));
}

/** عنوان لا يُفك ترميزه (نسبة مئوية ناقصة مثل /a%b أو بايت صفري): 400 كما يرد nginx، بدل إسقاط البوابة كلها. */
function badRequest(res) {
  sendJson(res, 400, "BAD_REQUEST", "عنوان الطلب غير صالح.", "The request address is invalid.");
}

function serveStatic(url, res) {
  let target;
  try {
    // مسار آمن تحت مجلد البناء فقط: المسار بعد فك الترميز والتسوية يُضاف بعد نقطة، فيُحل داخل المجلد ولا يخرج منه
    const clean = normalize(decodeURIComponent(url.pathname));
    if (clean.includes("\0")) throw new Error("path has a NUL byte");
    const file = resolve(ROOT_DIST, `.${clean}`);
    // ولأي مسار لا يوجد كملف: index.html (توجيه الهاش من الواجهة)
    target = file.startsWith(`${ROOT_DIST}/`) && existsSync(file) && statSync(file).isFile() ? file : join(ROOT_DIST, "index.html");
  } catch {
    badRequest(res);
    return;
  }
  // ترويسات الأمان نفسها التي يضيفها nginx (web.nginx.conf) على كل رد — بما فيها الساكن
  res.writeHead(200, {
    "content-type": MIME[extname(target)] ?? "application/octet-stream",
    "cache-control": target.endsWith("index.html") ? "no-store" : "public, max-age=300",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  createReadStream(target)
    .on("error", () => res.destroy())
    .pipe(res);
}

async function proxy(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const headers = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string" && !["host", "connection", "content-length"].includes(name)) headers[name] = value;
  }
  // كما يفعل nginx بـ proxy_add_x_forwarded_for: عنوان العميل يُلحق بسلسلة الوكلاء
  const clientIp = req.socket.remoteAddress ?? "";
  headers["x-forwarded-for"] = `${req.headers["x-forwarded-for"] ? `${req.headers["x-forwarded-for"]}, ` : ""}${clientIp}`;
  try {
    const target = new URL(req.url ?? "/", API_ORIGIN);
    const reply = await fetch(target, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    // الكوكيز كل واحدة في سطر مستقل: جمعها في ترويسة واحدة يقرأها المتصفح كوكيًا واحدًا فتضيع البقية
    const out = Object.fromEntries(
      [...reply.headers]
        .filter(([name]) => !["transfer-encoding", "connection", "set-cookie"].includes(name))
        .map(([name, value]) => [name, String(value)]),
    );
    const cookies = reply.headers.getSetCookie();
    if (cookies.length > 0) out["set-cookie"] = cookies;
    res.writeHead(reply.status, out);
    res.end(Buffer.from(await reply.arrayBuffer()));
  } catch (error) {
    sendJson(res, 502, "SERVICE_UNAVAILABLE", "الخدمة غير متاحة الآن.", "The service is unavailable right now.", error.message);
  }
}

const server = createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url ?? "/", `http://gateway.local`);
  } catch {
    badRequest(res);
    return;
  }
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    void proxy(req, res).catch((error) => sendJson(res, 502, "SERVICE_UNAVAILABLE", "الخدمة غير متاحة الآن.", "The service is unavailable right now.", error.message));
  } else serveStatic(url, res);
});
server.listen(PORT, () => console.log(`gateway listening on :${PORT} (web: ${WEB_DIST}, api: ${API_ORIGIN})`));
