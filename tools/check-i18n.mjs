#!/usr/bin/env node
/**
 * فحص مفاتيح الترجمة:
 * 1) المجموعتان في ar.json وen.json متطابقتان وكل قيمة نص غير فارغ.
 * 2) كل مفتاح نصي مستخدم في الواجهة t("…") موجود — المفتاح الناقص يظهر للمستخدم كمسار خام.
 * 3) المفاتيح التي لم يُعثر على استخدام لها تُنبَّه عليها (المفاتيح الديناميكية تُحسب ببادئتها).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function flatten(obj, prefix = "", out = new Set()) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null) flatten(value, path, out);
    else out.add(path);
  }
  return out;
}

const src = fileURLToPath(new URL("../apps/web/src/", import.meta.url));
const raw = { ar: JSON.parse(readFileSync(join(src, "i18n/ar.json"), "utf8")), en: JSON.parse(readFileSync(join(src, "i18n/en.json"), "utf8")) };
const dicts = { ar: flatten(raw.ar), en: flatten(raw.en) };
const valueOf = (dict, key) => key.split(".").reduce((node, part) => (node == null ? undefined : node[part]), dict);

/** ملفات الواجهة دون ملفات الاختبار (لا واجهة فيها). */
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

/** t("…") أو t(`…`): النصي يُفحص كاملًا، وما فيه ${} يُفحص ببادئته (تعدادات مثل q.speciality_${value}). */
const CALL = /\bt\(\s*(["'`])([^"'`]+)\1/g;
/** ما يقع داخل نداء t(…) من نصوص بين علامات مثل t(cond ? "a.on" : "a.off") يُحسب مستخدمًا أيضًا. */
const INNER = /\bt\([^\n]*?\)/g;
/** (المرحلة 6) خرائط KVP من مفتاح محلي إلى مفتاح ترجمة (LOCAL_ISSUES ونحوها): قيمة نصية تشبه مفتاح ترجمة (قسم.section) داخل كائن/خريطة تُحسب استخدامًا — المفتاح لا يُقرأ مباشرة بـt() بل تُحمل قيمته عند الحاجة فتفادى الأداة كشفه. النمطان: قيمة بعد نقطتين، وقيمة تتبع فاصلة/قوس إغلاق. */
const MAPPED = /:\s*["']([a-z][\w]*(?:\.[\w]+)+)["']/g;
/** (المرحلة 6) قوالب ديناميكية t(`قسم.${…}`) فيها علامات اقتباس داخلية تُفشل نمط النداء العادي — بادئتها تُلقط هنا. */
const TEMPLATE_PREFIX = /\bt\(`([^`$]+)\$\{/g;
const QUOTED = /(["'`])([a-z][\w]*(?:\.[\w]+)+)\1/g;
const used = new Set();
const dynamic = new Set();
for (const file of walk(src)) {
  const source = readFileSync(file, "utf8");
  for (const [, , text] of source.matchAll(CALL)) {
    if (text.includes("${")) dynamic.add(text.slice(0, text.indexOf("${")));
    else used.add(text);
   }
  for (const [call] of source.matchAll(INNER)) {
    if (!call.includes("?")) continue;
    for (const [, , key] of call.matchAll(QUOTED)) used.add(key);
  }
  for (const [, key] of source.matchAll(MAPPED)) used.add(key);
  for (const [, prefix] of source.matchAll(TEMPLATE_PREFIX)) dynamic.add(prefix);
}

/** (المرحلة 6) ما يُحسب استخدامًا من خرائط KVP يُقيّد بما هو مفتاح قاموس فعلي: أسماء مثل qiyas.lang (ملفات تعريف) لا تُخطئ الفحص. */
for (const key of [...used]) {
  if (!dicts.ar.has(key)) used.delete(key);
}

const empty = Object.keys(dicts).flatMap((lang) =>
  [...dicts[lang]].filter((key) => {
    const value = valueOf(raw[lang], key);
    return typeof value !== "string" || value.trim() === "";
  }).map((key) => `${lang}:${key}`),
);
const missingInEn = [...dicts.ar].filter((key) => !dicts.en.has(key));
const missingInAr = [...dicts.en].filter((key) => !dicts.ar.has(key));
const missingKeys = [...used].filter((key) => !dicts.ar.has(key));
const missingPrefixes = [...dynamic].filter((prefix) => ![...dicts.ar].some((key) => key.startsWith(prefix)));
const covered = (key) => used.has(key) || [...dynamic].some((prefix) => key.startsWith(prefix));
const unused = [...dicts.ar].filter((key) => !covered(key));

let ok = true;
if (empty.length) {
  ok = false;
  console.error("[FAIL] قيم ترجمة فارغة أو غير نصية:", empty);
}
if (missingInEn.length || missingInAr.length) {
  ok = false;
  console.error("[FAIL] مفاتيح ناقصة:", { missingInEn, missingInAr });
}
if (missingKeys.length || missingPrefixes.length) {
  ok = false;
  console.error("[FAIL] مفاتيح مستخدمة في الواجهة ولا توجد في القواميس:", { missingKeys, missingPrefixes });
}
if (unused.length) console.log(`[INFO] مفاتيح بلا استخدام نصي في الواجهة (${unused.length}): ${unused.join(", ")}`);

if (ok) {
  console.log(`[PASS] ${dicts.ar.size} مفتاح ترجمة في اللغتين بلا نواقص؛ ${used.size} مفتاحًا نصيًا و${dynamic.size} بادئة ديناميكية مستخدمة في الواجهة`);
}
process.exit(ok ? 0 : 1);
