/** General aptitude bank: fits any job (numeracy, patterns, attention to detail). Deterministic, so ids stay stable.
 * (P5/P6 من تدقيق المراجعة) موضع الإجابة الصحيحة من بصمة المفتاح لا من ترتيب السؤال فلا يُخمَّن،
 * والصعوبة من تعقيد المحتوى الفعلي لا رقم لُفّ، وكل عائلة بثلاثة قوالب متنوعة لا قالب يُكرَّر 17 مرة. */
import { choice } from "./define.js";

type Row = Parameters<typeof choice>[3][number];
const LETTERS = ["a", "b", "c", "d"] as const;

/** موضع الإجابة الصحيحة: بصمة المفتاح موزعة على المواضع الأربعة — غير متسلسلة مع ترتيب السؤال
 * (كان التناوب a,b,c,d بالترتيب يجعل الموضع قابلًا للتخمين إذا كان خلط الاختيارات مقفولًا)،
 * وثابتة لنفس المفتاح فتبقى المعرفات مستقرة. */
function answerSlot(key: string): number {
  let hash = 7;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 4;
}

function row(key: string, i: number, difficulty: number, ar: string, en: string, right: string, wrong: string[]): Row {
  const full = `${key}-${i + 1}`;
  const at = answerSlot(full);
  const options = [...wrong.slice(0, at), right, ...wrong.slice(at)].map((text) => [text, text] as const);
  return [full, difficulty, ar, en, options, LETTERS[at]!];
}

const each = (make: (i: number) => Row) => Array.from({ length: 17 }, (_, i) => make(i));

// عائلة النسب: ثلاثة قوالب متناوبة، والصعوبة من نوع الحساب (خصم مستدير 1، نسبة مضافة 2، عكس النسبة 3)
const percent = each((i) => {
  const kind = i % 3;
  if (kind === 0) {
    // خصم: أرقام مستديرة أسهل، ونسب أقل استدارة أصعب
    const base = 200 + i * 40;
    const rate = [10, 20, 25, 30, 15][i % 5]!;
    const right = base - (base * rate) / 100;
    return row("num", i, i % 5 === 4 ? 2 : 1, `سعر منتج ${base} وعليه خصم ${rate}%. ما السعر بعد الخصم؟`, `An item costs ${base} with a ${rate}% discount. What is the final price?`,
      `${right}`, [`${base - rate}`, `${right + 15}`, `${right - 10}`]);
  }
  if (kind === 1) {
    // نسبة مضافة (ضريبة): الحساب عكسي الاتجاه عن الخصم — الأسعار مضاعفات 100 فتبقى النتائج أعدادًا صحيحة
    const base = 300 + ((i - 1) / 3) * 100;
    const rate = [10, 14, 15, 20][i % 4]!;
    const right = base + (base * rate) / 100;
    return row("num", i, 2, `سعر خدمة ${base} ويُضاف عليه ضريب ${rate}%. ما السعر النهائي؟`, `A service costs ${base} plus ${rate}% tax. What is the total price?`,
      `${right}`, [`${base + rate}`, `${right - 10}`, `${right + 20}`]);
  }
  // عكس النسبة: السعر بعد الخصم معلوم والأصلي مجهول — أصعب قالب في العائلة
  const rate = [20, 25, 50][i % 3]!;
  const original = 400 + ((i - 2) / 3) * 100;
  const after = (original * (100 - rate)) / 100;
  return row("num", i, 3, `بعد خصم ${rate}% صار سعر منتج ${after}. ما سعره الأصلي؟`, `After a ${rate}% discount an item costs ${after}. What was its original price?`,
    `${original}`, [`${after + rate}`, `${original + 50}`, `${Math.round(original * (1 - rate / 200))}`]);
});

// عائلة المتتاليات: ثلاثة قوالب — خطوة ثابتة (1)، تسارع تربيعي (2)، تناوب جمع وطرح (3)
const series = each((i) => {
  const kind = i % 3;
  if (kind === 0) {
    // خطوة ثابتة: أبسط الأنماط
    const start = 5 + i * 2;
    const step = 3 + (i % 4);
    const terms = [0, 1, 2, 3].map((n) => start + step * n);
    const right = start + step * 4;
    return row("seq", i, 1, `أكمل المتتالية: ${terms.join(", ")}, …`, `Complete the sequence: ${terms.join(", ")}, …`,
      `${right}`, [`${right - 1}`, `${right + step}`, `${right + 2}`]);
  }
  if (kind === 1) {
    // تسارع تربيعي: الفروق نفسها تتزايد
    const start = 3 + i;
    const step = 2 + (i % 6);
    const terms = [0, 1, 2, 3].map((n) => start + step * n + n * n);
    const right = start + step * 4 + 16;
    return row("seq", i, 2, `أكمل المتتالية: ${terms.join(", ")}, …`, `Complete the sequence: ${terms.join(", ")}, …`,
      `${right}`, [`${right - 2}`, `${right + 2}`, `${right + step + 5}`]);
  }
  // تناوب: +a ثم −b بالتبادل — من يفترض خطوة ثابتة يخطئ
  const up = 7 + (i % 4) * 2;
  const down = 3 + (i % 3);
  const terms = [0, 1, 2, 3].map((n) => {
    let value = 10 + i;
    for (let k = 0; k < n; k++) value += k % 2 === 0 ? up : -down;
    return value;
  });
  const right = terms[3]! + up;
  return row("seq", i, 3, `أكمل المتتالية: ${terms.join(", ")}, …`, `Complete the sequence: ${terms.join(", ")}, …`,
    `${right}`, [`${terms[3]! - down}`, `${right + 1}`, `${terms[3]! + up + down}`]);
});

// عائلة دقة التفاصيل: ثلاثة قوالب — رمز قصير (1)، محارف متشابهة 0/O و8/B و5/S (2)، اختلاف في موضعين (3)
const detail = each((i) => {
  const kind = i % 3;
  const n = 4100 + i * 137;
  if (kind === 0) {
    const code = `QX-${n}-B${i % 9}`;
    return row("det", i, 1, `اختر الرمز المطابق تمامًا للرمز: ${code}`, `Pick the code that exactly matches: ${code}`,
      code, [`QX-${n + 10}-B${i % 9}`, `QX-${n}-8${i % 9}`, `OX-${n}-B${i % 9}`]);
  }
  if (kind === 1) {
    // محارف متشابهة الشكل: الصفر والحرف O والثمانية والحرف B والخمسة والحرف S
    const code = `A${n}Z-${(i % 9) + 1}L`;
    return row("det", i, 2, `اختر الرمز المطابق تمامًا للرمز: ${code}`, `Pick the code that exactly matches: ${code}`,
      code, [`AO${n}Z-${(i % 9) + 1}L`, `A${n}Z-${(i % 9) + 1}I`, `A${n + 100}Z-${(i % 9) + 1}L`]);
  }
  // اختلاف في موضعين معًا: من يطابق موضعًا واحدًا يظن أنه وجد المطابقة
  const code = `QX-${n}-${String.fromCharCode(66 + (i % 9))}${(i % 7) + 1}`;
  return row("det", i, 3, `اختر الرمز المطابق تمامًا للرمز: ${code}`, `Pick the code that exactly matches: ${code}`,
    code, [`QX-${n}-${String.fromCharCode(66 + ((i + 1) % 9))}${(i % 7) + 1}`, `QX-${n + 1}-${String.fromCharCode(66 + (i % 9))}${(i % 7) + 1}`, `QX-${n}-${String.fromCharCode(66 + (i % 9))}${((i + 1) % 7) + 1}`]);
});

export const GENERAL = [
  ...choice("general", "logical", "multiple_choice", [...percent, ...series]),
  ...choice("general", "technical", "multiple_choice", detail),
];
