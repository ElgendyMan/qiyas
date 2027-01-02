/** اختبارات محرك السحب الحتمي (خطة التنفيذ 8.4): الحتمية، مطابقة البلوبرنت، عدم التكرار، توزيع المواضيع،
 *  متوسط الصعوبة داخل ±0.3، الاستبعاد، وأخطاء صريحة عند استحالة السحب. */
import { describe, expect, it } from "vitest";
import { DIFFICULTY_PROFILES, DrawError, difficultyTargets, drawQuestions, MEAN_DIFFICULTY_TOLERANCE } from "./draw.js";
import { BANK_QUESTIONS } from "./index.js";

const blueprint = [
  { section: "technical", count: 12 },
  { section: "logical", count: 4 },
  { section: "behavioral", count: 3 },
  { section: "language", count: 1 },
] as const;

describe("difficultyTargets", () => {
  it("أكبر باقي: المجموع يساوي العدد الكلي دائمًا", () => {
    for (const total of [1, 7, 20, 41]) {
      const targets = difficultyTargets(DIFFICULTY_PROFILES.mid, total);
      expect(targets[1] + targets[2] + targets[3]).toBe(total);
    }
    expect(difficultyTargets(DIFFICULTY_PROFILES.junior, 20)).toEqual({ 1: 8, 2: 9, 3: 3 });
  });
});

describe("drawQuestions", () => {
  it("حتمي: نفس البذرة تعطي المفاتيح نفسها بالترتيب نفسه، وبذرة مختلفة تعطي نسخة مختلفة غالبًا", () => {
    const options = { speciality: "it_support" as const, blueprint, profile: DIFFICULTY_PROFILES.junior, seed: "candidate-1" };
    const a = drawQuestions(BANK_QUESTIONS, options);
    const b = drawQuestions(BANK_QUESTIONS, options);
    expect(a.map((item) => item.key)).toEqual(b.map((item) => item.key));
    const c = drawQuestions(BANK_QUESTIONS, { ...options, seed: "candidate-2" });
    expect(a.length).toBe(20);
    expect(c.map((item) => item.key)).not.toEqual(a.map((item) => item.key));
  });

  it("يطابق البلوبرنت في الأقسام ولا يكرر سؤالًا وكلها من التخصص المطلوب", () => {
    const drawn = drawQuestions(BANK_QUESTIONS, { speciality: "network" as const, blueprint, profile: DIFFICULTY_PROFILES.mid, seed: "s" });
    const count = (section: string) => drawn.filter((item) => item.shape.section === section).length;
    expect(count("technical")).toBe(12);
    expect(count("logical")).toBe(4);
    expect(count("behavioral")).toBe(3);
    expect(count("language")).toBe(1);
    expect(new Set(drawn.map((item) => item.key)).size).toBe(20);
    expect(drawn.every((item) => item.shape.speciality === "network")).toBe(true);
  });

  it.each(["junior", "mid", "senior"] as const)("بروفايل %s: متوسط الصعوبة داخل ±0.3 وكل مستوى قريب من هدفه", (level) => {
    for (const speciality of ["it_support", "network", "soc"] as const) {
      const drawn = drawQuestions(BANK_QUESTIONS, { speciality, blueprint, profile: DIFFICULTY_PROFILES[level], seed: `${level}-${speciality}` });
      const mean = drawn.reduce((sum, item) => sum + item.shape.difficulty, 0) / drawn.length;
      const expected = DIFFICULTY_PROFILES[level][1] + DIFFICULTY_PROFILES[level][2] * 2 + DIFFICULTY_PROFILES[level][3] * 3;
      expect(Math.abs(mean - expected), `${speciality}/${level}`).toBeLessThanOrEqual(MEAN_DIFFICULTY_TOLERANCE);
      const targets = difficultyTargets(DIFFICULTY_PROFILES[level], 20);
      for (const lvl of [1, 2, 3] as const) {
        expect(Math.abs(drawn.filter((item) => item.shape.difficulty === lvl).length - targets[lvl])).toBeLessThanOrEqual(1);
      }
    }
  });

  it("الاستبعاد: الأسئلة المستبعدة لا تظهر، وتوزيع المواضيع عادل بقدر الحزمة", () => {
    const first = drawQuestions(BANK_QUESTIONS, { speciality: "soc" as const, blueprint, profile: DIFFICULTY_PROFILES.mid, seed: "x" });
    const exclude = new Set(first.slice(0, 5).map((item) => item.key));
    const second = drawQuestions(BANK_QUESTIONS, { speciality: "soc" as const, blueprint, profile: DIFFICULTY_PROFILES.mid, seed: "x", exclude });
    expect(second.some((item) => exclude.has(item.key))).toBe(false);
    const topics = second.map((item) => item.shape.topic ?? "");
    const topicCount: Record<string, number> = {};
    for (const topic of topics) topicCount[topic] = (topicCount[topic] ?? 0) + 1;
    const mostUsed = Math.max(...Object.values(topicCount));
    expect(mostUsed).toBeLessThanOrEqual(6);
  });

  it("أخطاء صريحة: بلوبرنت يفوق الحزمة، أو بلا أسئلة، أو نسب غير صحيحة", () => {
    expect(() => drawQuestions(BANK_QUESTIONS, { speciality: "it_support" as const, blueprint: [{ section: "language", count: 5_000 }], profile: DIFFICULTY_PROFILES.mid, seed: "e" })).toThrow(DrawError);
    expect(() => drawQuestions(BANK_QUESTIONS, { speciality: "it_support" as const, blueprint: [], profile: DIFFICULTY_PROFILES.mid, seed: "e" })).toThrow(/بلا أسئلة/);
    expect(() => drawQuestions(BANK_QUESTIONS, { speciality: "it_support" as const, blueprint, profile: { 1: 0.5, 2: 0.5, 3: 0.5 }, seed: "e" })).toThrow(/تجمع إلى 1/);
  });
});
