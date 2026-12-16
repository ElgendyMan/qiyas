import { promises as fs } from "node:fs";
import { join } from "node:path";
import { OUTBOX_DIR } from "./env.js";

/** يُفرغ الصندوق من رسائل التشغيلات السابقة قبل التشغيلة.
 *  globalSetup يُجرى بعد إقلاع الخوادم، والعامل أنشأ الصندوق عند إقلاعه (mkdirSync مرة واحدة) ويكتب فيه
 *  باسم مؤقت. حذف المجلد نفسه هنا يعني فشل كل كتابة بـENOENT حتى يُعاد إقلاعه، ويتراجع الصف دقيقة
 *  كاملة قبل إعادة المحاولة (كشفه أول تشغيلة من الحزمة الذاتية). لذا تُحذف محتوياته وحدها: آمن سواء
 *  جاء التنظيف قبل إنشاء العامل للصندوق أو بعده. */
export default async function globalSetup(): Promise<void> {
  let names: string[];
  try {
    names = await fs.readdir(OUTBOX_DIR);
  } catch {
    // لا صندوق بعد: العامل ينشئه عند إقلاعه
    return;
  }
  await Promise.all(names.map((name) => fs.rm(join(OUTBOX_DIR, name), { recursive: true, force: true })));
}
