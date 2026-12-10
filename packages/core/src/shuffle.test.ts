import { randomInt } from "node:crypto";
import { describe, expect, it } from "vitest";
import { shuffled } from "./shuffle.js";

describe("خلط ترتيب الأسئلة", () => {
  it("يعيد تبديلة من العناصر نفسها بلا فقد ولا تكرار ولا تغيير للأصل", () => {
    const items = ["a", "b", "c", "d", "e", "f", "g"];
    for (let round = 0; round < 20; round += 1) {
      const mixed = shuffled(items);
      expect([...mixed].sort()).toEqual([...items].sort());
    }
    expect(items).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
  });

  it("مصدر عشوائي قابل للحقن يعطي النتيجة المتوقعة", () => {
    // الاختيار دائمًا أول عنصر متبقٍّ: a يذهب للنهاية ثم يعود للموضع الأوسط
    expect(shuffled(["a", "b", "c"], () => 0)).toEqual(["b", "c", "a"]);
    // الاختيار دائمًا آخر عنصر متبقٍّ (أي العنصر نفسه): لا تبديل
    expect(shuffled(["a", "b", "c"], (max) => max - 1)).toEqual(["a", "b", "c"]);
  });

  it("القوائم القصيرة تُعاد كما هي", () => {
    expect(shuffled([])).toEqual([]);
    expect(shuffled(["only"])).toEqual(["only"]);
  });

  it("الافتراضي عشوائي حقًا: عشرون خلطًا لستة عناصر لا تعطي نتيجة واحدة", () => {
    const outcomes = new Set<string>();
    for (let round = 0; round < 20; round += 1) outcomes.add(shuffled([1, 2, 3, 4, 5, 6]).join(","));
    expect(outcomes.size).toBeGreaterThan(1);
    expect(randomInt(1)).toBe(0);
  });
});
