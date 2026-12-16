// @vitest-environment jsdom
/** اختبارات قائمة Select: التسمية محيطة بالقائمة (قراءة قارئ الشاشة باسمها)، والخطأ والتنبيه تحتها، وبلا تسمية تكون عنصر تحكم مجردًا. */

import { describe, expect, it } from "vitest";
import { render, setValue } from "../../testing/render.js";
import { Select } from "./Select.js";

function options() {
  return (
    <>
      <option value="">اختر…</option>
      <option value="dev">تطوير</option>
      <option value="qa">جودة</option>
    </>
  );
}

describe("قائمة Select: التسمية مرتبطة بالقائمة", () => {
  it("مع تسمية: القائمة داخل label فيُعلن عنها باسمها، والخطأ والتنبيه يظهران تحتها، والاختيار يعمل", async () => {
    const { host } = await render(
      <Select label="القسم" hint="اختر قسمًا واحدًا" error="هذا الحقل مطلوب">
        {options()}
      </Select>,
    );
    const select = host.querySelector("select");
    const label = host.querySelector("label");
    expect(label?.textContent).toContain("القسم");
    expect(select?.closest("label")).toBe(label);
    expect(select?.labels).toHaveLength(1);
    expect(select?.className).toContain("border-red-400");
    expect(host.textContent).toContain("هذا الحقل مطلوب");
    expect(host.textContent).toContain("اختر قسمًا واحدًا");
    await setValue(select, "qa");
    expect(select?.value).toBe("qa");
  });

  it("بلا تسمية: قائمة مجردة بلا label ولا خطأ بلا message، مع خصائصها منطقية", async () => {
    const { host } = await render(<Select aria-label="فلتر القسم" data-testid="department">{options()}</Select>);
    expect(host.querySelector("label")).toBeNull();
    const select = host.querySelector("select");
    expect(select?.getAttribute("aria-label")).toBe("فلتر القسم");
    expect(select?.getAttribute("data-testid")).toBe("department");
    await setValue(select, "dev");
    expect(select?.value).toBe("dev");
  });

  it("حقل سليم بلا خطأ: حدود عادية لا حمراء، ولا رسالة خطأ", async () => {
    const { host } = await render(<Select label="القسم">{options()}</Select>);
    expect(host.querySelector("select")?.className).not.toContain("border-red-400");
    expect(host.textContent).not.toContain("مطلوب");
  });
});
