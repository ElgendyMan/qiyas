import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import ar from "./ar.json";
import en from "./en.json";

export type Lang = "ar" | "en";

/** كل نص واجهة يمر من هنا؛ المفتاح الناقص يُرفض آليًا في فحص tools/check-i18n.mjs. */
const DICTS: Record<Lang, unknown> = { ar, en };
const DIRS: Record<Lang, "rtl" | "ltr"> = { ar: "rtl", en: "ltr" };

function lookup(dict: unknown, path: string): string {
  let node: unknown = dict;
  for (const part of path.split(".")) {
    if (node === null || typeof node !== "object") return path;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : path;
}

export interface I18nValue {
  lang: Lang;
  dir: "rtl" | "ltr";
  t: (path: string, params?: Record<string, string | number>) => string;
  switchTo: (lang: Lang) => void;
}

const I18nContext = createContext<I18nValue | null>(null);

function initialLang(): Lang {
  if (typeof window === "undefined") return "ar";
  return window.localStorage.getItem("qiyas.lang") === "en" ? "en" : "ar";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = DIRS[lang];
    window.localStorage.setItem("qiyas.lang", lang);
  }, [lang]);

  const value = useMemo<I18nValue>(() => ({
    lang,
    dir: DIRS[lang],
    t: (path: string, params?: Record<string, string | number>) => {
      const raw = lookup(DICTS[lang], path);
      if (!params) return raw;
      return Object.entries(params).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), raw);
    },
    switchTo: setLang,
  }), [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n خارج I18nProvider");
  return value;
}
