/** أداة المشغّل: إيقاف شركة فعّالة بمعرّفها النصي (slug) مع سطر تدقيق
 * (المرحلة 4-ب): يغلق موظفيها ومسارات متقدميها، والمحاولات الجارية تستكمل.
 * الاستخدام: DATABASE_URL=... pnpm --filter @qiyas/api cli:suspend-company <slug> */
import { createPool } from "@qiyas/db";
import { suspendCompany } from "../modules/companies/company.service.js";

const slug = process.argv[2];
if (!slug) {
  console.error("الاستخدام: suspend-company <slug>");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("حدد DATABASE_URL أولًا");
  process.exit(2);
}

const pool = createPool(process.env.DATABASE_URL);
const company = await suspendCompany(pool, slug);

if (!company) {
  console.error(`لم يُوقف شيء: لا توجد شركة فعّالة بالمعرّف «${slug}»`);
  await pool.end();
  process.exit(1);
}

console.log(`[تم] أُوقفت «${company.name}» (${slug})، وسُجِّل سطر تدقيق بفاعل المشغّل. تبقى المحاولات الجارية مستكملة.`);
await pool.end();
