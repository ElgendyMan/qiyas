import { expect, test } from "@playwright/test";

/** دخان المعلم صفر: الصفحة تفتح بالعربية من اليمين لليسار، وتبديل اللغة يقلب الاتجاه. */
test("opens Arabic RTL and language switch flips direction", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/قياس/);
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
  await page.getByRole("button", { name: "English" }).click();
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("ltr");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(/Sign in/);
});
