// اختبار بوابة التحضير: تبقى حية أمام العناوين المشوهة، ولا تخدم ملفًا خارج مجلد البناء،
// وتمرر /api كما هو مع X-Forwarded-For وكل كوكي في سطر مستقل، وترد 502 بصيغة الخدمة إن غاب upstream.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";

/** منفذ حر: يُفتح مستمع على المنفذ 0 ثم يُغلق ويُعاد استعمال رقمه (نافذة سباق صغيرة مقبولة في الاختبار). */
async function freePort() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

let workDir;
let gateway;
let base;
let upstream;

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "qiyas-gateway-"));
  const dist = join(workDir, "dist");
  await mkdir(join(dist, "assets"), { recursive: true });
  await writeFile(join(dist, "index.html"), "<!doctype html><html>ui</html>");
  await writeFile(join(dist, "assets", "app.js"), "console.log(1)");
  // ملف خارج مجلد البناء: لا يجوز أن يصل إليه طلب عبر البوابة
  await writeFile(join(workDir, "secret.txt"), "outside");

  upstream = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (req.url === "/api/cookies") {
        res.writeHead(200, { "content-type": "text/plain", "set-cookie": ["a=1; Path=/; HttpOnly", "b=2; Path=/; HttpOnly"] });
        res.end("cookies");
        return;
      }
      res.writeHead(201, { "content-type": "application/json", "x-request-id": "req-1" });
      res.end(
        JSON.stringify({
          method: req.method,
          url: req.url,
          forwarded: req.headers["x-forwarded-for"],
          host: req.headers.host ?? null,
          cookie: req.headers.cookie ?? null,
          body: Buffer.concat(chunks).toString(),
        }),
      );
    });
  });
  await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));

  base = `http://127.0.0.1:${await freePort()}`;
  gateway = spawn(process.execPath, [join(import.meta.dirname, "gateway.mjs")], {
    env: { ...process.env, GATEWAY_PORT: new URL(base).port, API_ORIGIN: `http://127.0.0.1:${upstream.address().port}`, WEB_DIST: dist, FORCE_COLOR: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("البوابة لم تستمع خلال خمس ثوان")), 5_000);
    gateway.stdout.on("data", (chunk) => {
      if (String(chunk).includes("gateway listening")) {
        clearTimeout(timer);
        resolve();
      }
    });
    gateway.on("exit", (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`البوابة خرجت قبل الاستماع (${code ?? signal})`));
    });
  });
});

afterAll(async () => {
  gateway?.kill();
  await new Promise((resolve) => upstream.close(resolve));
  await rm(workDir, { recursive: true, force: true });
});

test("العناوين المشوهة ترد 400 ولا تُسقط البوابة", async () => {
  for (const path of ["/a%b", "/%E0%A4%A", "/%00", "/%ff%fe"]) {
    const response = await fetch(`${base}${path}`);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("BAD_REQUEST");
  }
  const alive = await fetch(`${base}/`);
  expect(alive.status).toBe(200);
  expect(await alive.text()).toBe("<!doctype html><html>ui</html>");
});

test("الملفات الثابتة من مجلد البناء فقط، وما عداه index.html", async () => {
  const script = await fetch(`${base}/assets/app.js`);
  expect(script.status).toBe(200);
  expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
  expect(script.headers.get("cache-control")).toBe("public, max-age=300");
  for (const path of ["/%2e%2e/secret.txt", "/%2e%2e/%2e%2e/secret.txt", "/assets/missing.js", "/readyz", "/tests/123"]) {
    const response = await fetch(`${base}${path}`);
    expect(response.status, path).toBe(200);
    expect(await response.text(), path).toBe("<!doctype html><html>ui</html>");
    expect(response.headers.get("cache-control"), path).toBe("no-store");
  }
});

test("/api يُمرر كما هو: الطريقة والجسم وX-Forwarded-For، وكل كوكي في سطر مستقل", async () => {
  const echoed = await fetch(`${base}/api/echo?q=1&lang=ar`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "sid=abc", "x-forwarded-for": "203.0.113.9" },
    body: JSON.stringify({ hello: "مرحبا" }),
  });
  expect(echoed.status).toBe(201);
  expect(echoed.headers.get("x-request-id")).toBe("req-1");
  const seen = await echoed.json();
  expect(seen.method).toBe("POST");
  expect(seen.url).toBe("/api/echo?q=1&lang=ar");
  expect(seen.body).toBe(JSON.stringify({ hello: "مرحبا" }));
  expect(seen.cookie).toBe("sid=abc");
  // سلسلة الوكلاء: ما أرسله العميل ثم عنوان مقبسه الذي ألحقتها البوابة
  expect(seen.forwarded).toMatch(/^203\.0\.113\.9, /);
  expect(seen.host).not.toBe("gateway.local");

  const cookies = await fetch(`${base}/api/cookies`);
  expect(cookies.headers.getSetCookie()).toEqual(["a=1; Path=/; HttpOnly", "b=2; Path=/; HttpOnly"]);
  expect(await cookies.text()).toBe("cookies");
});

test("غياب الخدمة الخلفية يعني 502 بصيغة أخطاء الخدمة", async () => {
  await new Promise((resolve) => upstream.close(resolve));
  const response = await fetch(`${base}/api/anything`);
  expect(response.status).toBe(502);
  const payload = await response.json();
  expect(payload.error.code).toBe("SERVICE_UNAVAILABLE");
  expect(payload.error.message_ar).toBe("الخدمة غير متاحة الآن.");
  expect(payload.detail).toBeTruthy();
  // البوابة نفسها باقية: الملفات الثابتة تُخدم بعدها
  expect((await fetch(`${base}/`)).status).toBe(200);
});
