import { maskText } from "@qiyas/core";
import pino from "pino";

/** (P1-09 من تدقيق الإنتاج) رموز الدخول في مسارات الطلب لا تصل السجلات أبدًا:
 * بعد التوجيه يُسجَّل قالب المسار (routeOptions.url) لا الرابط الفعلي، وقبل التوجيه
 * (سطر الطلب الوارد، و404) يُقص سطر الاستعلام وتُقنَّع مقاطع رموز الروابط العامة والمحاولات —
 * فلا يظهر رمز صالح للاستخدام في سجلات Docker أو منصة الاستضافة أو مجمّع السجلات. */
const TOKEN_SEGMENT = /^(\/api\/(?:apply|attempts|files))\/[^/]+/;

export function redactPath(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  const [path] = url.split("?");
  return path.replace(TOKEN_SEGMENT, "$1/:token");
}

/** واجهة طلب Fastify كما يراها pino: routeOptions متاحة بعد التوجيه فقط. */
interface LoggedRequest {
  method?: string;
  url?: string;
  routeOptions?: { url?: string };
}

/** سجل منظم مع تقنيع تلقائي: أي رسالة خطأ أو أثر يحوي بريدًا يُكتب مقنَّعًا (المواصفات 9.2)،
 * ومسار الطلب يُكتب قالبًا لا رابطًا فعليًا (P1-09). */
export function buildLogger(level: string, destination?: pino.DestinationStream): pino.Logger {
  return pino(
    {
      level,
      serializers: {
        req(value: unknown) {
          if (value === null || typeof value !== "object") return value;
          const req = value as LoggedRequest;
          return {
            method: req.method,
            // القالب بعد التوجيه؛ وقبله المسار المقنَّع (بلا استعلام ولا رموز)
            url: req.routeOptions?.url ?? redactPath(req.url),
          };
        },
        err(value: unknown) {
          if (value === null || typeof value !== "object") return value;
          const err = value as Error & { code?: string };
          return {
            type: err.constructor?.name,
            code: err.code,
            message: maskText(String(err.message ?? "")),
            stack: err.stack ? maskText(String(err.stack)) : undefined,
          };
        },
      },
    },
    destination,
  );
}
