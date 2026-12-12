#!/usr/bin/env node
/**
 * بوابة الإنتاج المصغّرة (بيئة التحضير بلا Docker): تنفذ سلوك infra/web.nginx.conf حرفيًا —
 * تخدم بناء الواجهة الثابت وتحوّل كل ما تحت /api إلى خدمة الواجهة الخلفية (بلا شرطة زائدة
 * فلا تسقط البادئة)، وتكتب X-Forwarded-For كما يفعل nginx، فيعمل TRUST_PROXY وحد المعدل لكل متقدم.
 * الاستخدام: node gateway.mjs (إعدادات: GATEWAY_PORT=3000، API_ORIGIN=http://localhost:8080، WEB_DIST=../../apps/web/dist)
 * في الإنتاج يُستخدم nginx بملف web.nginx.conf نفسه داخل حاويات docker-compose؛ هذه البوابة بديل
 * الاختبار في الصناديق التي لا nginx فيها، وبنفس السلوك المطلوب من الوكيل.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";

const PORT = Number(process.env.GATEWAY_PORT ?? 3000);
const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:8080";
const WEB_DIST = process.env.WEB_DIST ?? new URL("../../apps/web/dist", import.meta.url).pathname;

const MIME: Record<string, string> = {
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

function serveStatic(url: URL, res: ServerResponse) {
  // مسار آمن تحت مجلد البناء فقط؛ ولأي مسار لا يوجد كملف: index.html (توجيه الهاش من الواجهة)
  const clean = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(WEB_DIST, clean === "/" ? "index.html" : clean);
  const target = existsSync(file) && statSync(file).isFile() ? file : join(WEB_DIST, "index.html");
  res.writeHead(200, { "content-type": MIME[extname(target)] ?? "application/octet-stream", "cache-control": target.endsWith("index.html") ? "no-store" : "public, max-age=300" });
  createReadStream(target).pipe(res);
}

async function proxy(req: IncomingMessage, res: ServerResponse) {
  const target = new URL(req.url ?? "/", API_ORIGIN);
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string" && !["host", "connection", "content-length"].includes(name)) headers[name] = value;
  }
  // كما يفعل nginx بـ proxy_add_x_forwarded_for: عنوان العميل يُلحق بسلسلة الوكلاء
  const clientIp = req.socket.remoteAddress ?? "";
  headers["x-forwarded-for"] = `${req.headers["x-forwarded-for"] ? `${req.headers["x-forwarded-for"]}, ` : ""}${clientIp}`;
  try {
    const reply = await fetch(target, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    res.writeHead(reply.status, Object.fromEntries([...reply.headers].filter(([name]) => name !== "transfer-encoding").map(([name, value]) => [name, String(value)])));
    const body = Buffer.from(await reply.arrayBuffer());
    res.end(body);
  } catch (error) {
    res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE", message_ar: "الخدمة غير متاحة الآن.", message_en: "The service is unavailable right now." }, detail: (error as Error).message }));
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://gateway.local`);
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) void proxy(req, res);
  else serveStatic(url, res);
});
server.listen(PORT, () => console.log(`gateway listening on :${PORT} (web: ${WEB_DIST}, api: ${API_ORIGIN})`));
