/** General aptitude bank: fits any job (numeracy, patterns, attention to detail). Deterministic, so ids stay stable. */
import { choice } from "./define.js";

type Row = Parameters<typeof choice>[3][number];
const LETTERS = ["a", "b", "c", "d"] as const;

function row(key: string, i: number, ar: string, en: string, right: string, wrong: string[]): Row {
  const at = i % 4;
  const options = [...wrong.slice(0, at), right, ...wrong.slice(at)].map((text) => [text, text] as const);
  return [`${key}-${i + 1}`, 1 + (i % 3), ar, en, options, LETTERS[at]!];
}

const each = (make: (i: number) => Row) => Array.from({ length: 17 }, (_, i) => make(i));

const percent = each((i) => {
  const base = 200 + i * 40;
  const rate = [10, 20, 25, 30, 15][i % 5]!;
  const right = base - (base * rate) / 100;
  return row("num", i, `سعر منتج ${base} وعليه خصم ${rate}%. ما السعر بعد الخصم؟`, `An item costs ${base} with a ${rate}% discount. What is the final price?`,
    `${right}`, [`${base - rate}`, `${right + 15}`, `${right - 10}`]);
});

const series = each((i) => {
  const start = 3 + i;
  const step = 2 + (i % 6);
  const terms = [0, 1, 2, 3].map((n) => start + step * n + n * n);
  const right = start + step * 4 + 16;
  const list = terms.join(", ");
  return row("seq", i, `أكمل المتتالية: ${list}, …`, `Complete the sequence: ${list}, …`, `${right}`, [`${right - 2}`, `${right + 2}`, `${right + step + 5}`]);
});

const detail = each((i) => {
  const n = 4100 + i * 137;
  const code = `QX-${n}-B${i % 9}`;
  return row("det", i, `اختر الرمز المطابق تمامًا للرمز: ${code}`, `Pick the code that exactly matches: ${code}`,
    code, [`QX-${n + 10}-B${i % 9}`, `QX-${n}-8${i % 9}`, `OX-${n}-B${i % 9}`]);
});

export const GENERAL = [
  ...choice("general", "logical", "multiple_choice", [...percent, ...series]),
  ...choice("general", "technical", "multiple_choice", detail),
];
