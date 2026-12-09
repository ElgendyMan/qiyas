/** أمر بذر بنك الأسئلة (المعلم الثاني): 150 سؤالًا بمعرفات ثابتة — إعادة التشغيل تحدّث المحتوى ولا تكرّر الصفوف.
 * الاستخدام: DATABASE_URL=... pnpm seed:bank
 * رمز الخروج: 0 نجاح، و1 بنك أقل من الحد الأدنى أو غير سليم، و2 بلا قاعدة. */
import { createPool } from "@qiyas/db";
import { seedBank } from "../modules/questions/bank-seed.js";

if (!process.env.DATABASE_URL) {
  console.error("حدد DATABASE_URL أولًا");
  process.exit(2);
}

const pool = createPool(process.env.DATABASE_URL);
try {
  const result = await seedBank(pool);
  for (const row of result.counts) {
    const flag = row.belowMinimum ? " — أقل من الحد الأدنى!" : "";
    console.log(`  ${row.speciality}: ${row.total} سؤالًا${flag}`);
  }
  console.log(`[تم] بذر البنك: ${result.inserted} جديد و${result.updated} محدَّث (المعرفات ثابتة).`);
  if (result.counts.some((row) => row.belowMinimum)) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await pool.end();
}
