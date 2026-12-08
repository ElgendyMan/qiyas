/** أداة المشغّل: تنشيط شركة معلَّقة بمعرّفها النصي (slug).
 * الاستخدام: pnpm --filter @qiyas/api cli:activate-company <slug> */
import { createPool } from "@qiyas/db";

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
const result = await pool.query(
  "UPDATE companies SET status = 'active', updated_at = now() WHERE slug = $1 AND status = 'pending' RETURNING id, name",
  [slug],
);

if (result.rowCount === 0) {
  console.error(`لم يُفعَّل شيء: لا توجد شركة معلَّقة بالمعرّف «${slug}».`);
  await pool.end();
  process.exit(1);
}

for (const row of result.rows) {
  console.log(`[تم] فُعِّلت «${row.name}» (${slug}).`);
}
await pool.end();
