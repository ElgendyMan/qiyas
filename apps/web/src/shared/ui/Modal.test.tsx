// @vitest-environment jsdom
/** اختبارات نافذة Modal: الإغلاق بالخلفية وبـEsc، وأن الضغط داخلها أو السحب من داخلها إلى خارجها لا يغلقها. */

import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "../../testing/render.js";
import { Modal } from "./Modal.js";

const TITLE = "نافذة اختبار";
/** jsdom قد لا يعرّف PointerEvent: MouseEvent بالنوع نفسه يحمل button ويقرأه React كضغطة مؤشر. */
const PointerEventCtor = (globalThis as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;

const backdrop = () => document.querySelector('[role="presentation"]');
const dialog = () => document.querySelector('[role="dialog"]');

/** ضغطة مؤشر على عنصر (زر أيسر افتراضيًا) — ما تصغله النافذة على الخلفية. */
async function press(element: Element | null, button = 0): Promise<void> {
  if (!element) throw new Error("عنصر النافذة غير موجود");
  await act(async () => {
    element.dispatchEvent(new PointerEventCtor("pointerdown", { bubbles: true, button }));
  });
}

/** click كما يطلقه المتصفح بعد ضغطة: على الأب المشترك لموضع الضغط وموضع الإفلات. */
async function clickOn(element: Element | null): Promise<void> {
  if (!element) throw new Error("عنصر النافذة غير موجود");
  await act(async () => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
  });
}

async function mount() {
  const onClose = vi.fn();
  const { host, unmount } = await render(
    <Modal title={TITLE} onClose={onClose}>
      <p>محتوى النافذة</p>
    </Modal>,
  );
  expect(dialog()?.getAttribute("aria-label")).toBe(TITLE);
  expect(dialog()?.getAttribute("aria-modal")).toBe("true");
  return { onClose, host, unmount };
}

describe("نافذة Modal: الإغلاق بالخلفية", () => {
  it("الضغط بالزر الأيسر على الخلفية نفسها يغلق النافذة", async () => {
    const { onClose } = await mount();
    await press(backdrop());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("الضغط داخل النافذة لا يغلقها", async () => {
    const { onClose, host } = await mount();
    await press(host.querySelector("p"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("سحب تحديد نص من داخل النافذة ينتهي خارجها لا يغلقها: click يقع على الخلفية لكن الضغط بدأ داخلها", async () => {
    const { onClose } = await mount();
    // كان click على الأب المشترك يغلق النافذة مع النص المحدد (تُفقد كتابة المستخدم)
    await press(dialog());
    await clickOn(backdrop());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ضغطة زر الفأرة الأيمن على الخلفية لا تغلقها", async () => {
    const { onClose } = await mount();
    await press(backdrop(), 2);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Esc يغلق النافذة، وبعد الفك لا يبقى مستمعه يستجيب", async () => {
    const { onClose, unmount } = await mount();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    await unmount();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
