// @vitest-environment jsdom
/** اختبارات صفحة الفريق: سطر المالك بلا زر تعطيل (الخادم يرفض تعديل الذات فالزر كان ينتهي برسالة «لا تملك صلاحية»)، والمدعو بلا زر، وتعطيل العضو وإعادة تفعيله بتأكيد. */

import type { TeamMember } from "@qiyas/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ApiCall, click, mockApi, render, tick } from "../../testing/render.js";
import { TeamPage } from "./TeamPage.js";

const OWNER: TeamMember = { id: "u-owner", email: "owner@example.test", name: "مالك الشركة", role: "owner", status: "active", last_login_at: null };
const HR: TeamMember = { id: "u-hr", email: "hr@example.test", name: "نور الموارد", role: "hr", status: "active", last_login_at: null };
const INVITED: TeamMember = { id: "u-new", email: "new@example.test", name: "مدعو جديد", role: "hr", status: "invited", last_login_at: null };

/** عميل واجهة: قائمة الأعضاء تتغير مع كل PATCH كما يحدث في الخادم. يجب تنصيبه قبل تركيب الصفحة. */
function api() {
  const calls: ApiCall[] = [];
  let members = [OWNER, HR, INVITED];
  mockApi((call) => {
    calls.push(call);
    if (call.path === "/companies/me/users" && call.method === "GET") return { body: members };
    if (call.method === "PATCH" && call.path.startsWith("/users/")) {
      const id = call.path.split("/")[2];
      members = members.map((member) => (member.id === id ? { ...member, status: (call.body as { status: "active" | "disabled" }).status } : member));
      return { body: members.find((member) => member.id === id) };
    }
    return undefined;
  });
  return calls;
}

async function mount(lang: "ar" | "en" = "ar") {
  const calls = api();
  const { host } = await render(<TeamPage />, lang);
  await tick();
  return { host, calls };
}

const button = (scope: Element, name: string) => [...scope.querySelectorAll("button")].find((item) => item.textContent?.trim() === name) ?? null;
const rowOf = (host: HTMLElement, email: string) => [...host.querySelectorAll("tbody tr")].find((row) => row.textContent?.includes(email)) ?? null;
const patches = (calls: ApiCall[]) => calls.filter((call) => call.method === "PATCH").map((call) => [call.path, call.body]);
const confirmNext = (answer: boolean) => vi.spyOn(window, "confirm").mockReturnValue(answer);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TeamPage", () => {
  it("سطر المالك بلا زر تعطيل (لا يُعرَّض لعمل يرفضه الخادم)، وللمدعو زر كذلك، وللعضو النشط زر التعطيل", async () => {
    const { host, calls } = await mount();
    expect(calls.map((call) => call.path)).toEqual(["/companies/me/users"]);
    const ownerRow = rowOf(host, OWNER.email);
    const hrRow = rowOf(host, HR.email);
    const invitedRow = rowOf(host, INVITED.email);
    if (!ownerRow || !hrRow || !invitedRow) throw new Error("صفوف الأعضاء غير مكتملة");
    expect(ownerRow.querySelectorAll("button")).toHaveLength(0);
    expect(ownerRow.textContent).toContain("مالك");
    expect(hrRow.querySelectorAll("button")).toHaveLength(1);
    expect(button(hrRow, "تعطيل")).not.toBeNull();
    expect(invitedRow.querySelectorAll("button")).toHaveLength(0);
    expect(invitedRow.textContent).toContain("مدعو");
  });

  it("تعطيل عضو بتأكيد يرسل PATCH بالحالة ويعرض «معطل» وزر «إعادة تفعيل»", async () => {
    confirmNext(true);
    const { host, calls } = await mount();
    await click(button(rowOf(host, HR.email) ?? host, "تعطيل"));
    await tick();
    expect(patches(calls)).toEqual([["/users/u-hr", { status: "disabled" }]]);
    expect(calls.filter((call) => call.method === "GET")).toHaveLength(2);
    const row = rowOf(host, HR.email);
    expect(row?.textContent).toContain("معطل");
    expect(button(row ?? host, "إعادة تفعيل")).not.toBeNull();
  });

  it("إلغاء التأكيد لا يرسل شيئًا", async () => {
    confirmNext(false);
    const { host, calls } = await mount();
    await click(button(rowOf(host, HR.email) ?? host, "تعطيل"));
    await tick();
    expect(patches(calls)).toEqual([]);
    expect(rowOf(host, HR.email)?.textContent).toContain("نشط");
  });

  it("إعادة تفعيل عضو معطّل ترسل PATCH بالحالة النشطة", async () => {
    confirmNext(true);
    const { host, calls } = await mount();
    await click(button(rowOf(host, HR.email) ?? host, "تعطيل"));
    await tick();
    await click(button(rowOf(host, HR.email) ?? host, "إعادة تفعيل"));
    await tick();
    expect(patches(calls)).toEqual([
      ["/users/u-hr", { status: "disabled" }],
      ["/users/u-hr", { status: "active" }],
    ]);
    expect(rowOf(host, HR.email)?.textContent).toContain("نشط");
  });

  it("بالإنجليزية: التأكيد وأسماء الأزرار إنجليزية", async () => {
    const confirm = confirmNext(false);
    const { host, calls } = await mount("en");
    await click(button(rowOf(host, HR.email) ?? host, "Disable"));
    await tick();
    expect(confirm).toHaveBeenCalledWith(`Disable "${HR.name}"? They are blocked immediately and all their history stays.`);
    expect(patches(calls)).toEqual([]);
    expect(button(rowOf(host, OWNER.email) ?? host, "Disable")).toBeNull();
  });
});
