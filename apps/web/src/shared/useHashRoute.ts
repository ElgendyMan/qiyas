import { useEffect, useState } from "react";

/** توجيه هاش خفيف: مسار بلا معاملات (المعلم الأول) أو مسار بمعاملات مثل /tests/:id. */
export interface Route {
  path: string;
  query: URLSearchParams;
}

export function useHashRoute(defaultPath = "/login"): Route {
  const parse = (): Route => {
    const raw = window.location.hash.slice(1) || defaultPath;
    // (المرحلة 3/6) الرموز تصل في fragment ثانٍ (#/reset#token=…): تجمع مع الـquery
    // للتوافق مع الروابط القديمة (/reset?token=…) — القراءة من الموضعين.
    const [head, tail = ""] = raw.split("#");
    const [path, search = ""] = head.split("?");
    const fragQuery = tail.includes("=") ? tail : "";
    const merged = new URLSearchParams(search);
    for (const [key, value] of new URLSearchParams(fragQuery)) merged.set(key, value);
    return { path, query: merged };
  };
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const onChange = () => {
      setRoute(parse());
      // صفحة جديدة تبدأ من أعلاها: من يتنقل من أسفل صفحة طويلة لا يهبط منتصف التالية (US-UX)
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export function navigate(path: string): void {
  window.location.hash = path;
}

/** يحدّث الهاش بلا حدث hashchange (بلا إعادة تركيب الصفحة): للفلاتر ورقم الصفحة حتى تبقى في الرابط. */
export function replaceHash(path: string): void {
  window.history.replaceState(null, "", `#${path}`);
}

/** مطابقة مسار بنمط فيه معاملات (/tests/:id)؛ يعيد المعاملات أو null. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split("/");
  const pathParts = path.split("/");
  if (patternParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of patternParts.entries()) {
    if (part.startsWith(":")) {
      if (!pathParts[index]) return null;
      params[part.slice(1)] = decodeURIComponent(pathParts[index]);
    } else if (part !== pathParts[index]) {
      return null;
    }
  }
  return params;
}
