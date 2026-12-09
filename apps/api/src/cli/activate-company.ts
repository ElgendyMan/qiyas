/** أداة المشغّل: تنشيط شركة معلَّقة بمعرّفها النصي (slug) مع سطر تدقيق بفاعل operator.
 * الاستخدام: DATABASE_URL=... pnpm --filter @qiyas/api cli:activate-company <slug> */
import { createPool } from "@qiyas/db";
import { activateCompany } from "../modules/companies/company.service.js";

const slug = process.argv[2];
if (!slug) {
  console.error("الاستخدام: activate-company <slug>");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("حدد DATABASE_URL أولًا");
  process.exit(2);
}

const pool = createPool(process.env.DATABASE_URL);
const company = await activateCompany(pool, slug);

if (!company) {
  console.error(`لم يُفعَّل شيء: لا توجد شركة معلَّقة بالمعرّف «${slug}».`);
  await pool.end();
  process.exit(1);
}

console.log(`[تم] فُعِّلت «${company.name}» (${slug})، وسُجِّل سطر تدقيق بفاعل operator.`);
await pool.end();
