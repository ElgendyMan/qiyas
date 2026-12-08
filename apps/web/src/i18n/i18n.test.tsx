// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { I18nProvider, useI18n, type I18nValue } from "./index.js";

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;

function renderProbe() {
  const holder: { i18n?: I18nValue } = {};
  const Probe = () => {
    const i18n = useI18n();
    holder.i18n = i18n;
    return <p data-testid="probe">{i18n.lang}|{i18n.dir}|{i18n.t("login.title")}</p>;
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const r = createRoot(container);
  root = r;
  act(() => {
    r.render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
  });
  return {
    text: () => container.querySelector('[data-testid="probe"]')?.textContent ?? "",
    switchToEnglish: () => {
      act(() => {
        holder.i18n!.switchTo("en");
      });
    },
  };
}

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
});

describe("اللغتان والاتجاهان", () => {
  it("يبدأ عربيًا من اليمين لليسار ويضبط عنصر html", () => {
    const probe = renderProbe();
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(probe.text()).toBe("ar|rtl|تسجيل الدخول");
  });

  it("تبديل اللغة يقلب الاتجاه والنص معًا", () => {
    const probe = renderProbe();
    probe.switchToEnglish();
    expect(document.documentElement.dir).toBe("ltr");
    expect(document.documentElement.lang).toBe("en");
    expect(probe.text()).toBe("en|ltr|Sign in");
  });
});
