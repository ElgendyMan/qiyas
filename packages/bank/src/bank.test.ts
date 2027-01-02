import { JOB_TEMPLATE_IDS, QUESTION_SECTIONS, SPECIALITIES } from "@qiyas/contracts";
import { bankQuestionId, isUuid, testPace } from "@qiyas/core";
import { describe, expect, it } from "vitest";
import { TARGET_PER_SPECIALITY } from "./generator/index.js";
import { BANK_BY_KEY, BANK_QUESTIONS, bankIntegrityErrors, CORE_QUESTIONS, JOB_TEMPLATES, jobTemplateSummaries, RICH_PACKS } from "./index.js";

/** التوزيع المخطط لكل تخصص: تقني 20، منطق 12، لغة 9، سلوك 9. */
const SECTION_PLAN: Record<string, number> = { technical: 20, logical: 12, language: 9, behavioral: 9 };
/** الأنواع: اختيار 25، صواب/خطأ 10، سيناريو 8، مقال 7. */
const TYPE_PLAN: Record<string, number> = { multiple_choice: 25, true_false: 10, work_scenario: 8, short_essay: 7 };
/** حزم المرحلة 0 (خطة التنفيذ 8.2): تقني 30 (24 اختيار + 6 صح/خطأ)، منطقي 8 (6 + 2)، سلوكي 8، لغة 4 مقالات. */
const PACK_SECTION_PLAN: Record<string, number> = { technical: 30, logical: 8, language: 4, behavioral: 8 };
const PACK_TYPE_PLAN: Record<string, number> = { multiple_choice: 30, true_false: 8, work_scenario: 8, short_essay: 4 };
/** توزيع الصعوبة في حزم المرحلة 0: سهل 18، متوسط 22، صعب 10. */
const PACK_DIFFICULTY_PLAN: Record<string, number> = { 1: 18, 2: 22, 3: 10 };
const LEGACY = SPECIALITIES.filter((name) => name !== "general" && !RICH_PACKS.includes(name));

/** حروف فارسية/عرضية لا تصلح في نص عربي معياري (كاف ونبرة ويه الفارسية وأشكال العرض). */
const FOREIGN = /[\u06A9\u06CC\u06C1\u06D2\u200C\u200F\u200E]|[\uFB50-\uFDFF\uFE70-\uFEFF]/;

function count<T>(items: T[], pick: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[pick(item)] = (out[pick(item)] ?? 0) + 1;
  return out;
}

describe("بنك الأسئلة", () => {
  it("سليم: 20,000 سؤال على الأقل في 38 وظيفة، 530 لكل وظيفة، بمعرفات ثابتة فريدة (خطة التنفيذ 8.8)", () => {
    expect(bankIntegrityErrors()).toEqual([]);
    expect(BANK_QUESTIONS.length).toBeGreaterThanOrEqual(20_000);
    expect(SPECIALITIES).toHaveLength(38);
    for (const speciality of SPECIALITIES) {
      expect(BANK_QUESTIONS.filter((item) => item.shape.speciality === speciality), speciality).toHaveLength(TARGET_PER_SPECIALITY);
    }
    expect(new Set(BANK_QUESTIONS.map((item) => item.id)).size).toBe(BANK_QUESTIONS.length);
    expect(new Set(BANK_QUESTIONS.map((item) => item.key)).size).toBe(BANK_QUESTIONS.length);
    // كل وظيفة تغطي الأقسام الأربعة والمستويات الثلاثة
    for (const speciality of SPECIALITIES) {
      const items = BANK_QUESTIONS.filter((item) => item.shape.speciality === speciality);
      expect(new Set(items.map((item) => item.shape.section)).size, speciality).toBe(4);
      expect(new Set(items.map((item) => item.shape.difficulty)).size, speciality).toBe(3);
    }
  });

  it("المولَّد لا يفضّل الخيار الأصح بخيار أطول: الصحيح ليس الأطول في أكثر من 40% من أسئلة الاختيار لكل وظيفة", () => {
    for (const speciality of SPECIALITIES) {
      const mc = BANK_QUESTIONS.filter((item) => item.shape.speciality === speciality && item.shape.options && item.key.startsWith("gen-"));
      if (mc.length < 20) continue;
      const longest = mc.filter((item) => {
        const lens = item.shape.options!.map((option) => (option.text_ar ?? "").length);
        return Math.max(...lens) === (item.shape.options!.find((option) => option.id === item.shape.correct_answer)?.text_ar ?? "").length;
      }).length;
      expect(longest / mc.length, speciality).toBeLessThan(0.4);
    }
  });

  it("حزم المرحلة 0: كل سؤال بوسم موضوع وشرح كل اختيار، وكل مقال بإجابة نموذجية ومعايير (خطة التنفيذ 8.2)", () => {
    for (const item of BANK_QUESTIONS.filter((question) => RICH_PACKS.includes(question.shape.speciality))) {
      const shape = item.shape;
      expect(shape.topic, item.key).toBeTruthy();
      if (shape.options && typeof shape.correct_answer === "string") {
        expect(shape.rationale?.right_ar, item.key).toBeTruthy();
        expect(shape.rationale?.right_en, item.key).toBeTruthy();
        for (const option of shape.options) {
          if (option.id === shape.correct_answer) continue;
          expect(shape.rationale?.wrong_ar[option.id], `${item.key}:${option.id}`).toBeTruthy();
          expect(shape.rationale?.wrong_en[option.id], `${item.key}:${option.id}`).toBeTruthy();
        }
      }
      if (shape.type === "short_essay") {
        expect(shape.model_answer, item.key).toContain("\n\n");
        expect(shape.rubric?.length, item.key).toBeGreaterThan(0);
      }
    }
  });

  it("كل سؤال ثنائي اللغة ومكتوب بعربية معيارية", () => {
    for (const item of BANK_QUESTIONS) {
      expect(item.shape.title_ar).toBeTruthy();
      expect(item.shape.title_en).toBeTruthy();
      const texts = [item.shape.title_ar, item.shape.title_en];
      for (const option of item.shape.options ?? []) texts.push(option.text_ar ?? "", option.text_en ?? "");
      for (const text of texts) expect(text, `${item.key}: ${text}`).not.toMatch(FOREIGN);
    }
  });

  it("(المرحلة 2f) أطوال خيارات السؤال متقاربة: لا يفضّل طولٌ الإجابة الصحيحة", () => {
    // أطوال الخيارات داخل السؤال الواحد متقاربة (فارق ≤ 15 حرفًا عربيًا):
    // لا يبقى خيار صحيح «الأطول بوضوح» — بصمة إجابة تُزال من البنك.
    for (const item of CORE_QUESTIONS) {
      const opts = item.shape.options;
      if (!opts || opts.length < 2) continue;
      const lens = opts.map((o) => (o.text_ar ?? "").length);
      const spread = Math.max(...lens) - Math.min(...lens);
      expect(spread, `${item.key}: فارق أطوال الخيارات ${spread}`).toBeLessThanOrEqual(15);
    }
  });

  it("(المرحلة 2f) الحد الأدنى للنجاح في القوالب ≥ 35%: عتبة واقعية تُميّز المطلوب", () => {
    // كل قالب وظيفة يحدد عتبة ≥ 35%: أقل من ذلك يعني عشوائية تمرير (25% للخيارات الأربعة)
    for (const [tplId, tpl] of Object.entries(JOB_TEMPLATES)) {
      const threshold =
        (tpl as { pass_threshold_pct?: number }).pass_threshold_pct ??
        jobTemplateSummaries().find((summary) => summary.id === tplId)?.pass_threshold_pct;
      expect(threshold, `قالب ${tplId}`).toBeGreaterThanOrEqual(35);
      expect(threshold).toBeLessThanOrEqual(90);
    }
  });

  it("معرفات UUIDv5 ثابتة: إعادة الحساب تعطي المعرف نفسه", () => {
    const sample = BANK_QUESTIONS[0];
    expect(sample.id).toBe(bankQuestionId(sample.key));
    expect(sample.id[14]).toBe("5");
    expect(sample.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(isUuid(sample.id)).toBe(true);
  });

  it("options are distinct inside every question", () => {
    for (const item of BANK_QUESTIONS) {
      const texts = (item.shape.options ?? []).map((option) => option.text_en);
      expect(new Set(texts).size, item.key).toBe(texts.length);
    }
  });

  // The legacy section plan applies to the original job specialities; "general" is aptitude only.
  it.each(LEGACY)("%s: التوزيع المخطط على الأقسام والأنواع (الحزمة الأساسية)", (speciality) => {
    const items = CORE_QUESTIONS.filter((item) => item.shape.speciality === speciality);
    for (const section of QUESTION_SECTIONS) {
      expect(count(items, (item) => item.shape.section)[section], section).toBe(SECTION_PLAN[section]);
    }
    for (const [type, planned] of Object.entries(TYPE_PLAN)) {
      expect(count(items, (item) => item.shape.type)[type], type).toBe(planned);
    }
    for (const item of items) expect(item.shape.difficulty).toBeGreaterThanOrEqual(1);
    for (const item of items) expect(item.shape.difficulty).toBeLessThanOrEqual(3);
  });

  // حزم المرحلة 0: تقني 30 / منطقي 8 / سلوكي 8 / لغة 4، وسهل 18 / متوسط 22 / صعب 10 (خطة التنفيذ 8.2)
  it.each(["it_support", "network", "soc"] as const)("%s: توزيع الحزمة الأساسية على الأقسام والأنواع والصعوبة", (speciality) => {
    const items = CORE_QUESTIONS.filter((item) => item.shape.speciality === speciality);
    for (const section of QUESTION_SECTIONS) {
      expect(count(items, (item) => item.shape.section)[section], section).toBe(PACK_SECTION_PLAN[section]);
    }
    for (const [type, planned] of Object.entries(PACK_TYPE_PLAN)) {
      expect(count(items, (item) => item.shape.type)[type], type).toBe(planned);
    }
    const difficulty = count(items, (item) => String(item.shape.difficulty));
    for (const [level, planned] of Object.entries(PACK_DIFFICULTY_PLAN)) {
      expect(difficulty[level], `صعوبة ${level}`).toBe(planned);
    }
    for (const item of items) expect(item.shape.difficulty).toBeGreaterThanOrEqual(1);
    for (const item of items) expect(item.shape.difficulty).toBeLessThanOrEqual(3);
  });

  it("الإجابة الصحيحة موزّعة على أكثر من موضع ولا تفضّل حرفًا واحدًا", () => {
    for (const speciality of SPECIALITIES) {
      const correct = BANK_QUESTIONS.filter(
        (item) => item.shape.speciality === speciality && typeof item.shape.correct_answer === "string",
      ).map((item) => item.shape.correct_answer as string);
      const distinct = new Set(correct);
      expect(distinct.size).toBeGreaterThanOrEqual(3);
      // لا موضع يتجاوز 60% من الإجابات (توزيع متوازن)
      for (const letter of distinct) {
        expect(correct.filter((item) => item === letter).length / correct.length).toBeLessThan(0.6);
      }
    }
  });

  it("الأسئلة المقالية بلا إجابة صحيحة، وصح/خطأ بإجابة منطقية", () => {
    for (const item of BANK_QUESTIONS) {
      if (item.shape.type === "short_essay") {
        expect(item.shape.options).toBeNull();
        expect(item.shape.correct_answer).toBeNull();
      }
      if (item.shape.type === "true_false") {
        expect(item.shape.options).toBeNull();
        expect(typeof item.shape.correct_answer).toBe("boolean");
      }
      if (item.shape.type === "multiple_choice" || item.shape.type === "work_scenario") {
        expect(item.shape.options!.length).toBeGreaterThanOrEqual(2);
        expect(item.shape.options!.length).toBeLessThanOrEqual(5);
        expect(item.shape.options!.map((option) => option.id)).toContain(item.shape.correct_answer);
      }
    }
  });
});

describe("قوالب الوظائف", () => {
  it("ستة قوالب: 20 سؤالًا و30 نقطة لكل منها، وكل مرجع موجود", () => {
    expect(JOB_TEMPLATES.map((item) => item.id)).toEqual([...JOB_TEMPLATE_IDS]);
    for (const tpl of JOB_TEMPLATES) {
      expect(tpl.questions).toHaveLength(20);
      for (const item of tpl.questions) {
        expect(BANK_BY_KEY.get(item.key)?.shape.speciality, item.key).toBe(tpl.speciality);
      }
    }
  });

  it("الملخص يعرض الوصف والمدة وعدد الأسئلة وتوزيع الأقسام وإجمالي النقاط", () => {
    const summaries = jobTemplateSummaries();
    expect(summaries).toHaveLength(JOB_TEMPLATE_IDS.length);
    for (const summary of summaries) {
      expect(summary.question_count).toBe(20);
      expect(summary.total_points).toBe(30);
      expect(summary.sections.reduce((sum, item) => sum + item.count, 0)).toBe(20);
      expect(summary.description_ar).toBeTruthy();
      expect(summary.description_en).toBeTruthy();
      // توزيع الأقسام الثابت خاص بالقوالب الأصلية؛ قوالب الحزم: 14 تقنيًا و2 لكل قسم آخر
      const technical = summary.sections.find((item) => item.section === "technical")?.count;
      expect(technical).toBe(RICH_PACKS.includes(summary.speciality) ? 14 : 8);
      expect(summary.sections.find((item) => item.section === "technical")?.count).toBe(technical!);
      const pack = RICH_PACKS.includes(summary.speciality);
      expect(summary.sections.find((item) => item.section === "logical")?.count).toBe(pack ? 2 : 4);
      expect(summary.sections.find((item) => item.section === "language")?.count).toBe(pack ? 2 : 3);
      expect(summary.sections.find((item) => item.section === "behavioral")?.count).toBe(pack ? 2 : 5);
    }
  });

  it("قواعد القالب داخل حدود US-C7 ولا تُطلق تحذير الوتيرة", () => {
    for (const tpl of JOB_TEMPLATES) {
      expect(tpl.duration_min).toBeGreaterThanOrEqual(5);
      expect(tpl.duration_min).toBeLessThanOrEqual(180);
      expect(tpl.pass_threshold_pct).toBeGreaterThanOrEqual(1);
      expect(tpl.attempts_allowed).toBeGreaterThanOrEqual(1);
      const pace = testPace(tpl.duration_min, tpl.questions.length);
      expect(pace.seconds_per_question).toBe(105);
      expect(pace.too_fast).toBe(false);
    }
  });
});
