/** (توسيع بنك الأسئلة — خطة التنفيذ 8.7/8.8) عائلات التوليد: تبني أسئلة ثنائية اللغة بشرح كل اختيار من
 *  (1) جدول معرفة وظيفي، (2) حساب وظيفي السياق، (3) منطق (متتاليات/مجموعات/قياس)، (4) مواقف عمل، (5) مقالات
 *  بمعايير. كل عائلة حتمية من بذرة (PRNG) فتُعاد النتائج نفسها؛ الأرقام والأسماء تتغير فيتنوع الأسئلة،
 *  والقوالب والمعاني ثابتة ومكتوبة بعربية معيارية. المحتوى مسودة للمراجعة البشرية (reviewed_by فارغ). */
import type { QuestionRationale, QuestionRubricItem, QuestionSectionName, SpecialityName } from "@qiyas/contracts";
import { type BankQuestion, buildQuestion } from "../define.js";

export type Pair = readonly [string, string];

export interface Fact {
  /** مصطلح أو حدث أو مفهوم */
  term: Pair;
  /** الصفة أو القيمة أو المعنى */
  attr: Pair;
  difficulty: 1 | 2 | 3;
  topic: string;
}

/** أسماء سياق الوظيفة: صيغة الجمع والمفرد والفعل والحالة — تُحقن في قوالب الحساب والمواقف. */
export interface RoleNouns {
  items: Pair;
  single: Pair;
  state: Pair;
  actor: Pair;
  system: Pair;
}

export interface MCItem {
  kind: "mc";
  section: QuestionSectionName;
  type: "multiple_choice" | "work_scenario";
  difficulty: 1 | 2 | 3;
  topic: string;
  title: Pair;
  options: readonly Pair[];
  correct: number;
  why: readonly Pair[];
}
export interface TFItem {
  kind: "tf";
  section: QuestionSectionName;
  difficulty: 1 | 2 | 3;
  topic: string;
  title: Pair;
  answer: boolean;
  why: Pair;
}
export interface EssayItem {
  kind: "essay";
  difficulty: 1 | 2 | 3;
  topic: string;
  title: Pair;
  model: Pair;
  rubric: QuestionRubricItem[];
}
export type GenItem = MCItem | TFItem | EssayItem;

export const int = (r: () => number, min: number, max: number) => min + Math.floor(r() * (max - min + 1));
export const pick = <T>(r: () => number, items: readonly T[]): T => items[Math.floor(r() * items.length)] as T;

/** بدائل رقمية مختلفة حول الصحيح (فارق حتى spread) — تُخلط معه فيتعين موضع الإجابة من البذرة. */
export function numericOptions(r: () => number, correct: number, spread: number): { options: Pair[]; correct: number } {
  const set = new Set<number>([correct]);
  let guard = 0;
  while (set.size < 4 && guard < 200) {
    guard += 1;
    const delta = int(r, 1, spread) * (r() < 0.5 ? -1 : 1);
    const value = correct + delta;
    if (value >= 0 && value !== correct) set.add(value);
  }
  while (set.size < 4) set.add(correct + set.size);
  const values = [...set];
  //خلط فيشر-ييتس حتمي
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return { options: values.map((value) => [String(value), String(value)] as Pair), correct: values.indexOf(correct) };
}

const shuffle = <T>(r: () => number, items: readonly T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** عنصر اختيار من متعدد بعد خلط مواضع الخيارات مع نقل الشرح مع خياره (توازن مواضع الإجابة). */
export function shuffledMC(item: Omit<MCItem, "correct" | "options" | "why"> & { options: readonly Pair[]; correct: number; why: readonly Pair[] }, r: () => number): MCItem {
  const order = shuffle(r, item.options.map((_, index) => index));
  const { kind, section, type, difficulty, topic, title } = item;
  return {
    kind,
    section,
    type,
    difficulty,
    topic,
    title,
    options: order.map((index) => item.options[index]!),
    why: order.map((index) => item.why[index]!),
    correct: order.indexOf(item.correct),
  };
}

const toRationale = (why: readonly Pair[], correct: number): QuestionRationale => {
  const letters = ["a", "b", "c", "d", "e"];
  const wrong_ar: Record<string, string> = {};
  const wrong_en: Record<string, string> = {};
  why.forEach((pair, index) => {
    if (index === correct) return;
    wrong_ar[letters[index]!] = pair[0];
    wrong_en[letters[index]!] = pair[1];
  });
  return { right_ar: why[correct]![0], right_en: why[correct]![1], wrong_ar, wrong_en };
};

export const WRITING_RUBRIC: QuestionRubricItem[] = [
  { key: "complete", label_ar: "اكتمال المعلومات المطلوبة (الوقت، الأصل، الأثر، الإجراء)", label_en: "Gives the requested facts: time, source, impact, action", max_points: 2 },
  { key: "clear", label_ar: "وضوح للقارئ غير المتخصص", label_en: "Clear to a non-specialist reader", max_points: 2 },
  { key: "tone", label_ar: "نبرة مهنية محترمة ومحددة", label_en: "Professional, respectful and specific tone", max_points: 1 },
];

/** يحوّل عنصرًا مولّدًا إلى سؤال بنك (مع التحقق من الشكل). */
export function toItem(speciality: SpecialityName, key: string, item: GenItem): BankQuestion {
  if (item.kind === "mc") {
    return buildQuestion(speciality, key, {
      speciality,
      section: item.section,
      type: item.type,
      title_ar: item.title[0],
      title_en: item.title[1],
      difficulty: item.difficulty,
      options: item.options.map(([ar, en], index) => ({ id: ["a", "b", "c", "d", "e"][index]!, text_ar: ar, text_en: en })),
      correct_answer: ["a", "b", "c", "d", "e"][item.correct]!,
      topic: item.topic,
      rationale: toRationale(item.why, item.correct),
    });
  }
  if (item.kind === "tf") {
    return buildQuestion(speciality, key, {
      speciality,
      section: item.section,
      type: "true_false",
      title_ar: item.title[0],
      title_en: item.title[1],
      difficulty: item.difficulty,
      options: null,
      correct_answer: item.answer,
      topic: item.topic,
      rationale: { right_ar: item.why[0], right_en: item.why[1], wrong_ar: {}, wrong_en: {} },
    });
  }
  return buildQuestion(speciality, key, {
    speciality,
    section: "language",
    type: "short_essay",
    title_ar: item.title[0],
    title_en: item.title[1],
    difficulty: item.difficulty,
    options: null,
    correct_answer: null,
    topic: item.topic,
    model_answer: `${item.model[0]}\n\n${item.model[1]}`,
    rubric: item.rubric,
  });
}

// ———————————————————— (2) الحساب الوظيفي ————————————————————

const PCTS = [10, 20, 25, 30, 40, 50, 60, 75] as const;

export function percentOf(r: () => number, n: RoleNouns): GenItem {
  const total = pick(r, [40, 60, 80, 100, 120, 160, 200, 240, 300, 400]);
  const pct = pick(r, PCTS);
  const answer = (total * pct) / 100;
  const { options, correct } = numericOptions(r, answer, Math.max(4, Math.round(answer * 0.4)));
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: 1,
      topic: "percentages",
      title: [`من أصل ${total} ${n.items[0]}، ${pct}% منها ${n.state[0]}. كم ${n.single[0]} ${n.state[0]}؟`, `Out of ${total} ${n.items[1]}, ${pct}% were ${n.state[1]}. How many ${n.single[1]} were ${n.state[1]}?`],
      options,
      correct,
      why: options.map((_, index) =>
        index === correct
          ? [`${pct}% من ${total} = ${total} × ${pct} ÷ 100 = ${answer}`, `${pct}% of ${total} = ${total} × ${pct} ÷ 100 = ${answer}`]
          : [`ليس ناتج ${pct}% من ${total}`, `Not ${pct}% of ${total}`],
      ),
    },
    r,
  );
}

export function growth(r: () => number, n: RoleNouns): GenItem {
  const base = pick(r, [40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400]);
  const pct = pick(r, PCTS);
  const up = r() < 0.5;
  const value = up ? base + (base * pct) / 100 : base - (base * pct) / 100;
  const { options, correct } = numericOptions(r, value, Math.max(5, Math.round(value * 0.3)));
  const verb: Pair = up ? ["ارتفع", "rose"] : ["انخفض", "fell"];
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: 2,
      topic: "percent-change",
      title: [`عدد ${n.items[0]} ${verb[0]} بنسبة ${pct}% من ${base}. كم العدد الآن؟`, `The number of ${n.items[1]} ${verb[1]} by ${pct}% from ${base}. What is it now?`],
      options,
      correct,
      why: options.map((option) =>
        Number(option[0]) === value
          ? [`${base} ${up ? "+" : "−"} (${base} × ${pct} ÷ 100) = ${value}`, `${base} ${up ? "+" : "−"} (${base} × ${pct} ÷ 100) = ${value}`]
          : [`لا يطابق التغيير بنسبة ${pct}%`, `Does not match a ${pct}% change`],
      ),
    },
    r,
  );
}

export function unitRate(r: () => number, n: RoleNouns): GenItem {
  const hours = pick(r, [2, 4, 5]);
  const per = pick(r, [6, 8, 10, 12, 15, 20]);
  const total = per * hours;
  const target = pick(r, [6, 8, 10, 12]);
  const answer = per * target;
  const { options, correct } = numericOptions(r, answer, Math.max(6, Math.round(answer * 0.3)));
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: 2,
      topic: "rates",
      title: [`عولجت ${total} ${n.items[0]} في ${hours} ساعات بنفس المعدل. كم ${n.single[0]} يُعالج في ${target} ساعات؟`, `${total} ${n.items[1]} were handled in ${hours} hours at the same rate. How many ${n.single[1]} are handled in ${target} hours?`],
      options,
      correct,
      why: options.map((_, index) =>
        index === correct
          ? [`المعدل ${total} ÷ ${hours} = ${per} في الساعة، إذن ${per} × ${target} = ${answer}`, `Rate = ${total} ÷ ${hours} = ${per} per hour, so ${per} × ${target} = ${answer}`]
          : [`لا يتبع المعدل الثابت ${per} في الساعة`, `Does not follow the constant rate of ${per} per hour`],
      ),
    },
    r,
  );
}

export function averageOf(r: () => number, n: RoleNouns): GenItem {
  const avg = pick(r, [12, 15, 18, 20, 24, 25, 30]);
  const a = avg + int(r, 1, 6);
  const b = avg - int(r, 1, 6);
  const c = 3 * avg - a - b;
  const { options, correct } = numericOptions(r, avg, 4);
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: 1,
      topic: "averages",
      title: [`أُنجز ${a} و${b} و${c} ${n.items[0]} في ثلاثة أيام على الترتيب. ما متوسط ما يُنجز يوميًا؟`, `${a}, ${b} and ${c} ${n.items[1]} were completed over three days. What is the daily average?`],
      options,
      correct,
      why: options.map((_, index) =>
        index === correct
          ? [`(${a} + ${b} + ${c}) ÷ 3 = ${3 * avg} ÷ 3 = ${avg}`, `(${a} + ${b} + ${c}) ÷ 3 = ${3 * avg} ÷ 3 = ${avg}`]
          : [`ليس مجموع الأعداد مقسومًا على 3`, `Not the sum divided by 3`],
      ),
    },
    r,
  );
}

export function clockEnd(r: () => number, n: RoleNouns): GenItem {
  const hour = int(r, 8, 16);
  const minute = pick(r, [0, 15, 30, 45]);
  const duration = pick(r, [20, 25, 35, 40, 45, 50, 70, 80, 90, 110]);
  const total = hour * 60 + minute + duration;
  const answer = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  const fmt = (delta: number) => {
    const t = total + delta;
    return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  };
  const others = shuffle(r, [-30, -15, -10, 10, 15, 30, 45]).slice(0, 3);
  const options: Pair[] = [answer, ...others.map(fmt)].map((value) => [value, value] as Pair);
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: 2,
      topic: "time",
      title: [`بدأت المهمة على ${n.system[0]} في الساعة ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} واستغرقت ${duration} دقيقة. متى انتهت؟`, `A task on ${n.system[1]} started at ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} and took ${duration} minutes. When did it end?`],
      options,
      correct: 0,
      why: options.map((option) =>
        option[0] === answer
          ? [`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} + ${duration} دقيقة = ${answer}`, `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} + ${duration} minutes = ${answer}`]
          : [`لا يطابق إضافة ${duration} دقيقة إلى وقت البدء`, `Does not match adding ${duration} minutes to the start`],
      ),
    },
    r,
  );
}

export function capacity(r: () => number, n: RoleNouns): GenItem {
  const capacity = pick(r, [200, 240, 300, 400, 500, 600, 800]);
  const used = pick(r, [10, 20, 25, 30, 40, 50, 60, 75]);
  const added = pick(r, [10, 20, 30, 40, 50]);
  const answer = capacity - (capacity * used) / 100 + added;
  const { options, correct } = numericOptions(r, answer, Math.max(8, Math.round(answer * 0.2)));
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: 3,
      topic: "capacity",
      title: [`سعة ${n.system[0]} ${capacity} ${n.items[0]}، استُخدم ${used}% منها، ثم أُضيف ${added}. كم العدد الحالي المستخدم؟`, `The capacity of ${n.system[1]} is ${capacity} ${n.items[1]}; ${used}% was in use, then ${added} were added. How many are in use now?`],
      options,
      correct,
      why: options.map((_, index) =>
        index === correct
          ? [`المستخدم ${capacity} × ${used} ÷ 100 = ${(capacity * used) / 100}، ثم + ${added} = ${answer}`, `In use: ${capacity} × ${used} ÷ 100 = ${(capacity * used) / 100}, then + ${added} = ${answer}`]
          : [`ينسى إضافة ${added} أو يحسب النسبة خطأً`, `Forgets the ${added} added or misapplies the percentage`],
      ),
    },
    r,
  );
}

export function proportion(r: () => number, n: RoleNouns): GenItem {
  const per = pick(r, [4, 5, 8, 10, 12]);
  const need = pick(r, [2, 3, 4, 6]);
  const groups = pick(r, [3, 5, 6, 7, 9, 10]);
  const total = per * groups;
  const answer = need * groups;
  const { options, correct } = numericOptions(r, answer, Math.max(4, Math.round(answer * 0.3)));
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: 2,
      topic: "proportion",
      title: [`لكل ${per} ${n.items[0]} يلزم ${need} ${n.actor[0]}. كم ${n.actor[0]} يلزم لـ ${total} ${n.items[0]}؟`, `Every ${per} ${n.items[1]} needs ${need} ${n.actor[1]}. How many ${n.actor[1]} are needed for ${total} ${n.items[1]}?`],
      options,
      correct,
      why: options.map((_, index) =>
        index === correct
          ? [`${total} ÷ ${per} = ${groups} مجموعات، إذن ${groups} × ${need} = ${answer}`, `${total} ÷ ${per} = ${groups} groups, so ${groups} × ${need} = ${answer}`]
          : [`لا يتبع النسبة ${need} لكل ${per}`, `Does not follow the ratio ${need} per ${per}`],
      ),
    },
    r,
  );
}

// ———————————————————— (3) المنطق ————————————————————

export function sequence(r: () => number): GenItem {
  const kind = int(r, 0, 2);
  const start = int(r, 2, 12);
  let terms: number[];
  let answer: number;
  let rule: Pair;
  if (kind === 0) {
    const step = int(r, 3, 9);
    terms = [0, 1, 2, 3].map((i) => start + step * i);
    answer = start + step * 4;
    rule = [`كل حد يزيد ${step} عن السابق`, `Each term increases by ${step}`];
  } else if (kind === 1) {
    const ratio = pick(r, [2, 3]);
    terms = [0, 1, 2, 3].map((i) => start * ratio ** i);
    answer = start * ratio ** 4;
    rule = [`كل حد يُضرب في ${ratio}`, `Each term is multiplied by ${ratio}`];
  } else {
    const up = int(r, 3, 7);
    const down = int(r, 1, 3);
    terms = [start];
    for (let i = 1; i < 4; i += 1) terms.push(terms[i - 1]! + (i % 2 === 1 ? up : -down));
    answer = terms[3]! + up;
    rule = [`تزيد ${up} ثم تنقص ${down} بالتناوب`, `Adds ${up} then subtracts ${down} alternately`];
  }
  const list = terms.join("، ");
  const listEn = terms.join(", ");
  const { options, correct } = numericOptions(r, answer, Math.max(3, Math.round(answer * 0.4)));
  return shuffledMC(
    {
      kind: "mc",
      section: "logical",
      type: "multiple_choice",
      difficulty: kind === 0 ? 1 : kind === 1 ? 2 : 3,
      topic: "sequences",
      title: [`أكمل المتتالية: ${list}, …`, `Complete the sequence: ${listEn}, …`],
      options,
      correct,
      why: options.map((_, index) => (index === correct ? [`${rule[0]}: الحد التالي ${answer}`, `${rule[1]}: the next term is ${answer}`] : ["لا يطابق قاعدة المتتالية", "Does not follow the sequence rule"])),
    },
    r,
  );
}

export function setOverlap(r: () => number, n: RoleNouns): GenItem {
  const total = pick(r, [60, 80, 100, 120, 150, 200]);
  const a = pick(r, [20, 25, 30, 35, 40]);
  const b = pick(r, [15, 20, 25, 30]);
  const both = int(r, 5, Math.min(a, b) - 5);
  const answer = total - a - b + both;
  const { options, correct } = numericOptions(r, answer, Math.max(6, Math.round(answer * 0.3)));
  return shuffledMC(
    {
      kind: "mc",
      section: "logical",
      type: "multiple_choice",
      difficulty: 3,
      topic: "sets",
      title: [`من ${total} ${n.items[0]}: ${a} منها من النوع الأول و${b} من النوع الثاني و${both} منهما معًا. كم ${n.single[0]} ليس من أي منهما؟`, `Of ${total} ${n.items[1]}: ${a} are of the first kind, ${b} of the second kind and ${both} are both. How many ${n.single[1]} are neither?`],
      options,
      correct,
      why: options.map((_, index) =>
        index === correct
          ? [`${a} + ${b} − ${both} = ${a + b - both} في أحدهما على الأقل، فالباقي ${total} − ${a + b - both} = ${answer}`, `${a} + ${b} − ${both} = ${a + b - both} in at least one, so ${total} − ${a + b - both} = ${answer}`]
          : ["ينسى طرح المتقاطع مرتين أو يجمعه خطأً", "Forgets the double-counted overlap or adds it wrongly"],
      ),
    },
    r,
  );
}

export function deductionTF(r: () => number, _n: RoleNouns): GenItem {
  // نصفها قياس صحيح (modus ponens → صحيح) ونصفها عكس قياس خاطئ (→ خطأ)؛ صياغة محايدة «بند/بنود»
  // بصيغتين لكل صفة (جمع للمجموعة، مفرد لهذا البند) حتى تسلم العربية والإنجليزية
  const valid = r() < 0.5;
  const group = pick(r, [
    { ar: "البنود العاجلة", en: "urgent items" },
    { ar: "البنود المغلقة", en: "closed items" },
    { ar: "البنود المراجعة", en: "reviewed items" },
  ]);
  const p = pick(r, [
    { arPlural: "مسجلة في السجل", arSingular: "مسجل في السجل", enPlural: "are logged in the record", enSingular: "is logged in the record" },
    { arPlural: "تحتاج وقتًا للمراجعة", arSingular: "يحتاج وقتًا للمراجعة", enPlural: "take time to review", enSingular: "takes time to review" },
    { arPlural: "تحتاج متابعة", arSingular: "يحتاج متابعة", enPlural: "need follow-up", enSingular: "needs follow-up" },
  ]);
  const title: Pair = valid
    ? [`كل ${group.ar} ${p.arPlural}، وهذا البند من ${group.ar}. هل يصح أن هذا البند ${p.arSingular}؟`, `All ${group.en} ${p.enPlural}, and this item is one of the ${group.en}. Does it follow that this item ${p.enSingular}?`]
    : [`كل ${group.ar} ${p.arPlural}، وهذا البند ${p.arSingular}. هل يصح أن هذا البند من ${group.ar}؟`, `All ${group.en} ${p.enPlural}, and this item ${p.enSingular}. Does it follow that this item is one of the ${group.en}?`];
  return {
    kind: "tf",
    section: "logical",
    difficulty: valid ? 1 : 3,
    topic: "deduction",
    title,
    answer: valid,
    why: valid
      ? ["قياس صحيح: البند ينتمي للمجموعة وكل أفرادها يحققون الصفة", "Valid syllogism: the item belongs to the group and every member satisfies the predicate"]
      : ["عكس القياس غير صحيح: قد يحقق البند الصفة لأسباب أخرى دون الانتماء للمجموعة", "The converse is invalid: the item may satisfy the predicate for other reasons without belonging to the group"],
  };
}

/** قياس منطقي على البيانات: أي استنتاج يتبع بالضرورة من رقمين؟ */
export function inferenceMC(r: () => number, n: RoleNouns): GenItem {
  const base = pick(r, [40, 60, 80, 100, 120, 160]);
  const rose = pick(r, [10, 20, 25, 50]);
  const now = base + (base * rose) / 100;
  const options: Pair[] = [
    [`ارتفع العدد من ${base} إلى ${now}`, `The count rose from ${base} to ${now}`],
    [`انخفض العدد إلى ${Math.round(base / 2)}`, `The count fell to ${Math.round(base / 2)}`],
    [`بقي العدد ${base}`, `The count stayed at ${base}`],
    [`تضاعف العدد ثلاث مرات`, `The count tripled`],
  ];
  return shuffledMC(
    {
      kind: "mc",
      section: "logical",
      type: "multiple_choice",
      difficulty: 2,
      topic: "data-inference",
      title: [`عدد ${n.items[0]} كان ${base} ثم ${rose} ارتفع بنسبة ${rose}%. أي استنتاج صحيح بالضرورة؟`, `The count of ${n.items[1]} was ${base} and then rose by ${rose}%. Which conclusion necessarily follows?`],
      options,
      correct: 0,
      why: [
        [`${base} + ${base} × ${rose} ÷ 100 = ${now}`, `${base} + ${base} × ${rose} ÷ 100 = ${now}`],
        ["لا يوجد ما يدل على انخفاض", "Nothing indicates a fall"],
        ["الزيادة تعني تغير العدد", "An increase means the count changed"],
        ["الزيادة ليست 200%", "The rise is not 200%"],
      ],
    },
    r,
  );
}

export function oddsTF(r: () => number): GenItem {
  const a = int(r, 2, 9);
  const b = int(r, 2, 9);
  const correctProduct = a * b;
  const truthful = r() < 0.5;
  const shown = truthful ? correctProduct : correctProduct + pick(r, [1, 2, a, b]);
  return {
    kind: "tf",
    section: "logical",
    difficulty: 1,
    topic: "arithmetic",
    title: [`${a} × ${b} = ${shown}`, `${a} × ${b} = ${shown}`],
    answer: truthful,
    why: truthful
      ? [`${a} × ${b} = ${correctProduct} بالضبط`, `${a} × ${b} = ${correctProduct} exactly`]
      : [`الصحيح ${a} × ${b} = ${correctProduct}`, `The correct product is ${a} × ${b} = ${correctProduct}`],
  };
}

// ———————————————————— (1) جدول المعرفة ————————————————————

export interface TableFrame {
  /** صيغة السؤال عن الصفة: ما [attrLabel] لـ [term]؟ */
  attrLabel: Pair;
  category: Pair;
}

export function factMC(fact: Fact, others: readonly Fact[], frame: TableFrame, r: () => number, section: QuestionSectionName = "technical"): GenItem {
  const distractors = shuffle(r, others.filter((other) => other.attr[1] !== fact.attr[1])).slice(0, 3);
  const options: Pair[] = [fact.attr, ...distractors.map((other) => other.attr)];
  return shuffledMC(
    {
      kind: "mc",
      section,
      type: "multiple_choice",
      difficulty: fact.difficulty,
      topic: fact.topic,
      title: [`ما ${frame.attrLabel[0]} الخاص بـ «${fact.term[0]}»؟`, `What is the ${frame.attrLabel[1]} of "${fact.term[1]}"?`],
      options,
      correct: 0,
      why: options.map((option, index) =>
        index === 0
          ? [`${fact.term[0]}: ${fact.attr[0]}`, `${fact.term[1]}: ${fact.attr[1]}`]
          : [`«${option[0]}» يخص ${distractors[index - 1]?.term[0] ?? "عنصرًا آخر"} لا ${fact.term[0]}`, `"${option[1]}" belongs to ${distractors[index - 1]?.term[1] ?? "another item"}, not ${fact.term[1]}`],
      ),
    },
    r,
  );
}

export function factReverseMC(fact: Fact, others: readonly Fact[], frame: TableFrame, r: () => number): GenItem {
  const distractors = shuffle(r, others.filter((other) => other.term[1] !== fact.term[1])).slice(0, 3);
  const options: Pair[] = [fact.term, ...distractors.map((other) => other.term)];
  return shuffledMC(
    {
      kind: "mc",
      section: "technical",
      type: "multiple_choice",
      difficulty: fact.difficulty === 1 ? 2 : 3,
      topic: fact.topic,
      title: [`أي ${frame.category[0]} يوصف بـ «${fact.attr[0]}»؟`, `Which ${frame.category[1]} is described as "${fact.attr[1]}"?`],
      options,
      correct: 0,
      why: options.map((option, index) =>
        index === 0
          ? [`${fact.term[0]} هو ${frame.category[0]} الذي ${fact.attr[0]}`, `${fact.term[1]} is the ${frame.category[1]} that ${fact.attr[1]}`]
          : [`${option[0]}: ${distractors[index - 1]?.attr[0] ?? "وصف آخر"}`, `${option[1]}: ${distractors[index - 1]?.attr[1] ?? "another description"}`],
      ),
    },
    r,
  );
}

export function factTF(fact: Fact, others: readonly Fact[], r: () => number): GenItem {
  const truthful = r() < 0.5;
  const wrongAttr = shuffle(r, others.filter((other) => other.attr[1] !== fact.attr[1]))[0]?.attr ?? fact.attr;
  const shown = truthful ? fact.attr : wrongAttr;
  return {
    kind: "tf",
    section: "technical",
    difficulty: fact.difficulty,
    topic: fact.topic,
    title: [`«${fact.term[0]}»: ${shown[0]}.`, `"${fact.term[1]}": ${shown[1]}.`],
    answer: truthful,
    why: truthful
      ? [`صحيح: ${fact.term[0]} ${fact.attr[0]}`, `True: ${fact.term[1]} ${fact.attr[1]}`]
      : [`غير صحيح: الصحيح أن ${fact.term[0]} ${fact.attr[0]}`, `False: in fact ${fact.term[1]} ${fact.attr[1]}`],
  };
}
