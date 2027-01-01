// @vitest-environment jsdom
/** أدوات اختبار مكوّنات الواجهة: تركيب داخل مزوّد الترجمة، عميل واجهة وهمي يسجّل النداءات، وأحداث نموذج يقرأها React. */

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, vi } from "vitest";
import { I18nProvider, type Lang } from "../i18n/index.js";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom لا ينفذ scrollTo (التنقل يعيده لأعلى الصفحة): بديل صامت يمنع تنبيه «Not implemented»
(window as { scrollTo: () => void }).scrollTo = () => {};

export interface ApiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

export interface ApiReply {
  status?: number;
  body: unknown;
  /** ترويسات الاستجابة كما تقرؤها الصفحات (وقت الخادم مثلًا). */
  headers?: Record<string, string>;
}

/** خطأ بالصيغة الموحدة للواجهة (كما يرسله الخادم). */
export function errorReply(status: number, code: string, message_ar: string, message_en: string, details?: unknown): ApiReply {
  return { status, body: { error: { code, message_ar, message_en, details } } };
}

/**
 * عميل واجهة وهمي: كل نداء يمر على المعالج؛ وعدم إرجاع رد يعني نداءً لم يتوقعه الاختبار
 * (يرمي فيرمى الطلب، فتظهر رسالة عامة وتفشل التأكيدات بصوت عالٍ).
 */
export function mockApi(handler: (call: ApiCall) => ApiReply | Promise<ApiReply | undefined> | undefined) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://qiyas.test");
    const call: ApiCall = {
      method: init?.method ?? "GET",
      path: url.pathname.replace(/^\/api/, ""),
      query: url.searchParams,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    const reply = await handler(call);
    if (!reply) throw new Error(`نداء واجهة غير متوقع: ${call.method} ${url.pathname}${url.search}`);
    const status = reply.status ?? 200;
    // بلا Response العالمية: عميل الواجهة يقرأ ok وjson وheaders.get فقط
    const headers = reply.headers ?? {};
    return { ok: status < 400, status, json: async () => reply.body, headers: { get: (name: string) => headers[name.toLowerCase()] ?? null } };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const roots: Root[] = [];
const consoleError = console.error;

/** يركّب مكوّنًا داخل مزوّد الترجمة بلغة محددة ويعيد المضيف؛ تحذيرات React تُسجَّل في errors. */
export async function render(ui: ReactNode, lang: Lang = "ar") {
  window.localStorage.setItem("qiyas.lang", lang);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const errors: string[] = [];
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  const root = createRoot(host);
  roots.push(root);
  await act(async () => {
    root.render(<I18nProvider>{ui}</I18nProvider>);
  });
  // (المرحلة 6) الصفحات تُحمّل كسولًا: انتظار حل الاستيراد الديناميكي داخل act
  // (حتى 20 دورة قصيرة) فتفحص الاختبارات المحتوى الفعلي لا عنصر الانتظار.
  for (let i = 0; i < 20; i++) {
    if (!host.textContent?.includes("جارٍ التحميل")) break;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  // unmount صريح لاختبار ما يفعله المكوّن عند مغادرة الصفحة (ثم تنظيف ما بعد الاختبار لا يكرر شيئًا)
  return { host, errors, unmount: () => act(async () => root.unmount()) };
}

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  window.location.hash = "";
  console.error = consoleError;
  // بعد الفك: مؤثرات المغادرة لا تصل إلى fetch الحقيقي
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** قيمة المدخل كما يكتبها المستخدم: setter الأصلي يتجاوز متتبّع React فيقرأ القيمة الجديدة ويطلق onChange. */
export async function setValue(element: Control | null | undefined, value: string): Promise<void> {
  if (!element) throw new Error("مدخل غير موجود");
  const prototype =
    element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  await act(async () => {
    setter?.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

/** اختيار قيمة في مجموعة أزرار (radio/checkbox): يُضبط الهدف ثم يُنقر عليه. */
export async function choose(element: HTMLInputElement, value: string): Promise<void> {
  if (!element.name) throw new Error("الزر بلا اسم مجموعة");
  const option = document.querySelector(`input[name="${element.name}"][value="${value}"]`);
  if (!(option instanceof HTMLInputElement)) throw new Error(`قيمة ${value} غير موجودة في المجموعة ${element.name}`);
  await click(option);
}

export async function click(element: Element | null | undefined): Promise<void> {
  if (!element) throw new Error("عنصر غير موجود للنقر");
  await act(async () => {
    (element as HTMLElement).click();
  });
}

/** مغادرة حقل: React يترجم onBlur إلى focusout. */
export async function leave(element: Element | null): Promise<void> {
  await act(async () => {
    element?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

export async function submit(form: HTMLFormElement | null): Promise<void> {
  if (!form) throw new Error("لا يوجد نموذج");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

/** مهلة حقيقية: تُنفّذ المؤثرات والوعود المعلّقة قبل التأكيد. */
/** (المرحلة 6) انتظار حل الاستيراد الكسول: عنصر الانتظار «جارٍ التحميل» يختفي
 * بعد اكتمال حزمة الصفحة — تُستدعى تلقائيًا داخل tick فتفحص الاختبارات المحتوى الفعلي. */
async function awaitLazy(host: HTMLElement | null) {
  for (let i = 0; i < 20 && (host ?? document.body).textContent?.includes("جارٍ التحميل"); i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

export async function tick(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
  await awaitLazy(null);
}

export function buttonNamed(host: HTMLElement, name: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === name);
  if (!(found instanceof HTMLButtonElement)) throw new Error(`زر غير موجود: ${name}`);
  return found;
}

export function buttonsNamed(host: HTMLElement, name: string): HTMLButtonElement[] {
  return [...host.querySelectorAll("button")].filter((button) => button.textContent?.trim() === name) as HTMLButtonElement[];
}

/** عنصر التحكم داخل تسمية نصّها يبدأ بالنص المطلوب (حقول Field/NumberField). */
export function fieldLabeled(host: HTMLElement, label: string): Control {
  const wrapper = [...host.querySelectorAll("label")].find((item) => item.querySelector("span")?.textContent?.trim() === label);
  const control = wrapper?.querySelector<Control>("input, textarea, select");
  if (!control) throw new Error(`حقل غير موجود: ${label}`);
  return control;
}

export function labelled<K extends Element>(host: HTMLElement, label: string): K {
  const found = host.querySelector<K>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`عنصر غير موجود بالتسمية: ${label}`);
  return found;
}

/** نصوص التحذيرات الظاهرة (role="alert"): رسائل الحقول والشرائط. */
export function alerts(host: HTMLElement): (string | undefined)[] {
  return [...host.querySelectorAll('[role="alert"]')].map((item) => item.textContent?.trim());
}

/** حوار تأكيد يجيب بقيمة محددة — على window نفسها التي يقرأها الكود. */
export function stubConfirm(value: boolean) {
  const confirm = vi.fn(() => value);
  Object.defineProperty(window, "confirm", { value: confirm, configurable: true, writable: true });
  return confirm;
}
