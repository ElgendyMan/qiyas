import { randomInt } from "node:crypto";

/**
 * خلط ترتيب الأسئلة لمرة المحاولة (US-C5 والخطة 3.4): النتيجة تُحفظ في المحاولة عند البدء،
 * فيبقى الترتيب نفسه عند الاستكمال. خوارزمية فيشر–ياتس بتوزيع منتظم.
 */
export function shuffled<T>(items: readonly T[], rand: (max: number) => number = randomInt): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = rand(index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}
