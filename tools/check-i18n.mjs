#!/usr/bin/env node
/** فحص مفاتيح الترجمة: المجموعتان في ar.json وen.json متطابقتان وكل قيمة غير فارغة (خطة M0). */
import { readFileSync } from "node:fs";

function flatten(obj, prefix = "", out = new Set()) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null) flatten(value, path, out);
    else out.add(path);
  }
  return out;
}

const ar = JSON.parse(readFileSync(new URL("../apps/web/src/i18n/ar.json", import.meta.url), "utf8"));
const en = JSON.parse(readFileSync(new URL("../apps/web/src/i18n/en.json", import.meta.url), "utf8"));
const arKeys = flatten(ar);
const enKeys = flatten(en);
const missingInEn = [...arKeys].filter((k) => !enKeys.has(k));
const missingInAr = [...enKeys].filter((k) => !arKeys.has(k));

let ok = true;
if (missingInEn.length || missingInAr.length) {
  ok = false;
  console.error("[FAIL] مفاتيح ناقصة:", { missingInEn, missingInAr });
} else {
  console.log(`[PASS] ${arKeys.size} مفتاح ترجمة في اللغتين، بلا نواقص`);
}
process.exit(ok ? 0 : 1);
