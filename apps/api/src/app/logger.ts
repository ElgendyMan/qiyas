import { maskText } from "@qiyas/core";
import pino from "pino";

/** سجل منظم مع تقنيع تلقائي: أي رسالة خطأ أو أثر يحوي بريدًا يُكتب مقنَّعًا (المواصفات 9.2). */
export function buildLogger(level: string, destination?: pino.DestinationStream): pino.Logger {
  return pino(
    {
      level,
      serializers: {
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
