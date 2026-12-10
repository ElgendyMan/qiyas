import { describe, expect, it } from "vitest";
import { webUrl } from "./links.js";

/** توجيه الواجهة يعمل بالهاش، فرابط البريد يجب أن يحمل الصفحة في الجزء الذي لا يُرسل مع الطلب ولا يُكتب في سجلات الخادم. */
describe("روابط صفحات الواجهة", () => {
  it("يبني رابط الهاش من أساس الموقع ومسار الصفحة", () => {
    expect(webUrl("http://localhost:5173", "/apply/abc_123")).toBe("http://localhost:5173/#/apply/abc_123");
    expect(webUrl("https://qiyas.example/", "apply/tok")).toBe("https://qiyas.example/#/apply/tok");
    expect(webUrl("https://qiyas.example//", "/reset?token=xyz")).toBe("https://qiyas.example/#/reset?token=xyz");
  });

  it("الرمز يقع في الجزء الهاشي فلا يُرسل مع طلبات الصفحة", () => {
    const link = new URL(webUrl("https://qiyas.example", "apply/secret-token"));
    expect(link.pathname).toBe("/");
    expect(link.search).toBe("");
    expect(link.hash).toBe("#/apply/secret-token");
  });
});
