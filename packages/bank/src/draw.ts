/** (خطة التنفيذ 8.4 و8.6) محرك السحب الحتمي: يبني نسخة اختبار من حزم التخصص حسب بلوبرنت الأقسام
 *  وبروفايل الصعوبة. حتمي تمامًا من البذرة (seed) فيعيد السحب نفسه لنفس البذرة — نسخ متوازلة قابلة
 *  للاختبار؛ بلا تكرار؛ وتوزيع عادل على المواضيع (topic) بقدر ما تسمح الحزمة؛ ومتوسط الصعوبة داخل ±0.3
 *  من متوسط البروفايل وإلا أعاد السحب (حتى 5 محاولات) ثم رمى خطأً صريحًا. قواعد نقية بلا قاعدة بيانات. */
import type { QuestionSectionName, SpecialityName } from "@qiyas/contracts";
import type { BankQuestion } from "./define.js";

export interface BlueprintItem {
  section: QuestionSectionName;
  count: number;
}

/** نسب الصعوبة المستهدفة (سهل/متوسط/صعب) مجموعها 1. */
export type DifficultyProfile = Record<1 | 2 | 3, number>;

/** بروفايلات مستوى الوظيفة (خطة التنفيذ 8.4). */
export const DIFFICULTY_PROFILES: Record<"junior" | "mid" | "senior", DifficultyProfile> = {
  junior: { 1: 0.4, 2: 0.45, 3: 0.15 },
  mid: { 1: 0.2, 2: 0.5, 3: 0.3 },
  senior: { 1: 0.1, 2: 0.4, 3: 0.5 },
};

export const MEAN_DIFFICULTY_TOLERANCE = 0.3;
const MAX_ATTEMPTS = 5;

export class DrawError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DrawError";
  }
}

/** مولد أرقام حتمي (mulberry32) من تجزئة السلسلة — نفس البذرة تعطي نفس التسلسل دائمًا. يُستخدم في السحب وفي مولّد الحزم. */
export function rngOf(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const profileMean = (profile: DifficultyProfile) => profile[1] * 1 + profile[2] * 2 + profile[3] * 3;

/** عدد كل مستوى صعوبة المطلوب لعدد كلي، بأكبر باقي (largest remainder) حتى يصح المجموع. */
export function difficultyTargets(profile: DifficultyProfile, total: number): Record<1 | 2 | 3, number> {
  const raw = ([1, 2, 3] as const).map((level) => ({ level, value: profile[level] * total }));
  const floors = raw.map((item) => ({ level: item.level, count: Math.floor(item.value), remainder: item.value - Math.floor(item.value) }));
  let left = total - floors.reduce((sum, item) => sum + item.count, 0);
  for (const item of [...floors].sort((a, b) => b.remainder - a.remainder)) {
    if (left <= 0) break;
    item.count += 1;
    left -= 1;
  }
  return { 1: floors.find((item) => item.level === 1)!.count, 2: floors.find((item) => item.level === 2)!.count, 3: floors.find((item) => item.level === 3)!.count };
}

export interface DrawOptions {
  speciality: SpecialityName;
  blueprint: readonly BlueprintItem[];
  profile: DifficultyProfile;
  /** بذرة النسخة (مثل معرّف المتقدم): نفس البذرة تعطي النسخة نفسها. */
  seed: string;
  /** أسئلة مستبعدة مسبقًا (مثل أسئلة نسخة سابقة للمتقدم نفسه). */
  exclude?: ReadonlySet<string>;
}

/** يسحب نسخة اختبار من الحزمة. يرمي DrawError بلا التباس إن لم تسمح الحزمة بالبلوبرنت. */
export function drawQuestions(pool: readonly BankQuestion[], options: DrawOptions): BankQuestion[] {
  const total = options.blueprint.reduce((sum, item) => sum + item.count, 0);
  if (total === 0) throw new DrawError("البلوبرنت بلا أسئلة");
  if (Math.abs(options.profile[1] + options.profile[2] + options.profile[3] - 1) > 1e-6) throw new DrawError("نسب البروفايل لا تجمع إلى 1");
  const available = pool.filter((item) => item.shape.speciality === options.speciality && !options.exclude?.has(item.key));
  for (const item of options.blueprint) {
    const count = available.filter((question) => question.shape.section === item.section).length;
    if (count < item.count) throw new DrawError(`قسم ${item.section} يحتاج ${item.count} ولا يملك الحزمة سوى ${count}`);
  }
  const random = rngOf(`${options.speciality}:${options.seed}`);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const picked: BankQuestion[] = [];
    const usedTopics = new Map<string, number>();
    const take = (question: BankQuestion) => {
      picked.push(question);
      usedTopics.set(question.shape.topic ?? "", (usedTopics.get(question.shape.topic ?? "") ?? 0) + 1);
    };
    // السحب داخل كل خلية (قسم × مستوى) حسب نصيب القسم من البروفايل، مع تفضيل الموضوع الأقل استخدامًا
    for (const item of options.blueprint) {
      const sectionPool = available.filter((question) => question.shape.section === item.section);
      const cellTargets = difficultyTargets(options.profile, item.count);
      const chosenHere: BankQuestion[] = [];
      for (const level of [1, 2, 3] as const) {
        const candidates = shuffled(sectionPool.filter((question) => question.shape.difficulty === level), random)
          .sort((a, b) => (usedTopics.get(a.shape.topic ?? "") ?? 0) - (usedTopics.get(b.shape.topic ?? "") ?? 0));
        for (const question of candidates) {
          if (chosenHere.filter((chosen) => chosen.shape.difficulty === level).length >= cellTargets[level]) break;
          if (!chosenHere.some((chosen) => chosen.key === question.key)) chosenHere.push(question);
        }
      }
      // نقص خلية (حزمة بها مقال صعب واحد مثلًا): تُستكمل من بقية القسم بتفضيل أقرب مستوى، والموضوع الأقل استخدامًا
      if (chosenHere.length < item.count) {
        const rest = shuffled(sectionPool.filter((question) => !chosenHere.some((chosen) => chosen.key === question.key)), random).sort((a, b) => {
          const topicGap = (usedTopics.get(a.shape.topic ?? "") ?? 0) - (usedTopics.get(b.shape.topic ?? "") ?? 0);
          return topicGap !== 0 ? topicGap : Math.abs(a.shape.difficulty - 2) - Math.abs(b.shape.difficulty - 2);
        });
        for (const question of rest) {
          if (chosenHere.length >= item.count) break;
          chosenHere.push(question);
        }
      }
      for (const question of chosenHere) take(question);
    }
    const mean = picked.reduce((sum, question) => sum + question.shape.difficulty, 0) / picked.length;
    if (Math.abs(mean - profileMean(options.profile)) <= MEAN_DIFFICULTY_TOLERANCE) return shuffled(picked, random);
  }
  throw new DrawError(`تعذر سحب نسخة بمتوسط صعوبة داخل ±${MEAN_DIFFICULTY_TOLERANCE} من البروفايل بعد ${MAX_ATTEMPTS} محاولات`);
}
