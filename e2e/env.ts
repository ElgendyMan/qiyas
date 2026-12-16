import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * بيئة e2e في مكان واحد: الحزمة تُشغّل خادمها وعاملها وواجهتها بنفسها (playwright.config.ts) فكل تشغيلة
 * بيئة جديدة معروفة — لا خادم سابق يُعاد استخدامه وعدّاداته باقية (كشفه س6: حد المعدل بذاكرة الخادم،
 * فالخادم الباقي من تشغيلة قبلها يرث عدّاداتها وتُرفض الطلبات في منتصف الدورة).
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** جذر المستودع: تُستدعى أوامر pnpm منه فتُقرأ مساحة العمل أينما كان المستودع (محليًا أو في CI). */
export const ROOT = root;

/** منافذ مستقلة عن مكدس التطوير (8080/5173): يتعايش e2e مع خادم مفتوح على المنافذ المعتادة. */
export const API_PORT = "8090";
export const WEB_PORT = "5190";
export const API_URL = `http://localhost:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
/** قاعدة التطوير المحلية (pgserver) ما لم تحددها البيئة — وفي CI هي قاعدة خدمة GitHub. */
export const DB_URL = process.env.DATABASE_URL ?? "postgresql://postgres@/qiyas?host=/tmp/qiyas-pgdata";
/** صندوق بريد مزود file للعامل: كل رسالة أُرسلت فعلًا ملف JSON كامل — قناة قراءة كود التأكيد. */
export const OUTBOX_DIR = resolve(ROOT, ".e2e/outbox");
/** بيت الملفات المرفوعة لهذا الخادم — مجلد مستقل عن بيت التطوير (لا رفع في الدخان، فلا يُنشأ غالبًا). */
export const STORAGE_DIR = resolve(ROOT, ".e2e/storage");
