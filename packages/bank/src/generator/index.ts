/** توليد حزمة وظيفة: يبني أسئلة التخصص حتى TARGET_PER_SPECIALITY (مع الحزمة الأساسية إن وُجدت) من
 *  جدول المعرفة (3 أسئلة لكل حقيقة) والحساب الوظيفي والمنطق والمواقف والمقالات، بمواضع إجابة متوازنة
 *  (خلط حتمي) وبلا تكرار للعنوان. كل بذرة حتمية فيُعاد البنك نفسه دائمًا؛ المفاتيح gen-* لا تصطدم بالحزم الأساسية. */
import type { SpecialityName } from "@qiyas/contracts";
import type { BankQuestion } from "../define.js";
import { rngOf } from "../draw.js";
import {
  averageOf,
  capacity,
  clockEnd,
  deductionTF,
  factMC,
  factReverseMC,
  factTF,
  type GenItem,
  growth,
  inferenceMC,
  oddsTF,
  percentOf,
  proportion,
  sequence,
  setOverlap,
  toItem,
  unitRate,
} from "./families.js";
import { essayItems, ROLES, scenarioItems } from "./roles.js";

/** حجم حزمة كل وظيفة بعد التوليد (الخطة 8.8: 40 حزمة × 500 ≈ 20000). */
export const TARGET_PER_SPECIALITY = 530;

// نسب الأقسام في الجزء المولَّد (تقني 57%، منطق 21%، سلوكي 15%، لغة 7%) — اللغة مقالات بمعايير
const SHARE = { technical: 0.57, logical: 0.21, behavioral: 0.15 };

export function generateFor(speciality: SpecialityName, existing: number): BankQuestion[] {
  const def = ROLES[speciality];
  if (!def) return [];
  const r = rngOf(`gen:${speciality}:v1`);
  const need = Math.max(0, TARGET_PER_SPECIALITY - existing);
  if (need === 0) return [];
  const targets = {
    technical: Math.round(need * SHARE.technical),
    logical: Math.round(need * SHARE.logical),
    behavioral: Math.round(need * SHARE.behavioral),
    language: 0,
  };
  targets.language = need - targets.technical - targets.logical - targets.behavioral;

  const out: BankQuestion[] = [];
  const seen = new Set<string>();
  const counts = { technical: 0, logical: 0, behavioral: 0, language: 0 };
  const counters = { technical: 0, logical: 0, behavioral: 0, language: 0 };
  const push = (section: keyof typeof counts, item: GenItem): boolean => {
    const key = `gen-${section.slice(0, 4)}-${String(++counters[section]).padStart(3, "0")}`;
    const question = toItem(speciality, key, item);
    const signature = `${question.shape.title_en}`;
    if (seen.has(signature)) return false;
    seen.add(signature);
    out.push(question);
    counts[section] += 1;
    return true;
  };

  // ————— تقني: جدول المعرفة (3 لكل حقيقة) ثم الحساب الوظيفي —————
  const frame = def.table;
  for (const fact of frame.facts) {
    if (counts.technical >= targets.technical) break;
    push("technical", factMC(fact, frame.facts, frame, r));
    if (counts.technical < targets.technical) push("technical", factReverseMC(fact, frame.facts, frame, r));
    if (counts.technical < targets.technical) push("technical", factTF(fact, frame.facts, r));
  }
  const numeric = [percentOf, growth, unitRate, averageOf, clockEnd, capacity, proportion];
  let guard = 0;
  while (counts.technical < targets.technical && guard < 20_000) {
    guard += 1;
    push("technical", numeric[guard % numeric.length]!(r, def.nouns));
  }

  // ————— منطق: متتاليات، مجموعات، قياس، استنتاج، حساب —————
  const logical = [() => sequence(r), () => setOverlap(r, def.nouns), () => deductionTF(r, def.nouns), () => inferenceMC(r, def.nouns), () => oddsTF(r)];
  guard = 0;
  while (counts.logical < targets.logical && guard < 20_000) {
    guard += 1;
    push("logical", logical[guard % logical.length]!());
  }

  // ————— سلوكي: 16 موقفًا × 5 سياقات = 80 عنوانًا مختلفًا —————
  for (const item of scenarioItems(rngOf(`gen:${speciality}:beh`), def.nouns)) {
    if (counts.behavioral >= targets.behavioral) break;
    push("behavioral", item);
  }

  // ————— لغة: 8 قوالب مقالات × 5 جمهور = 40 —————
  for (const item of essayItems(rngOf(`gen:${speciality}:lang`), def.nouns)) {
    if (counts.language >= targets.language) break;
    push("language", item);
  }

  // أي نقص في فئة يُستكمل من المنطق والحساب حتى الاكتمال
  guard = 0;
  while (out.length < need && guard < 20_000) {
    guard += 1;
    const filled = push("logical", logical[guard % logical.length]!()) || push("technical", numeric[guard % numeric.length]!(r, def.nouns));
    if (!filled && guard > 5_000) break;
  }
  // ملء أخير بأرقام متغيرة إن نفدت التنويعات — بمهلة تمنع التعليق
  for (let fill = 0; out.length < need && fill < 5_000; fill += 1) push("logical", sequence(rngOf(`gen:${speciality}:fill:${fill}`)));
  return out;
}
