import { useEffect, useState } from "react";

/** توجيه هاش خفيف يكفي المعلم الأول؛ يُستبدل بموجه كامل مع نمو الصفحات. */
export interface Route {
  path: string;
  query: URLSearchParams;
}

export function useHashRoute(defaultPath = "/login"): Route {
  const parse = (): Route => {
    const raw = window.location.hash.slice(1) || defaultPath;
    const [path, search = ""] = raw.split("?");
    return { path, query: new URLSearchParams(search) };
  };
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const onChange = () => setRoute(parse());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export function navigate(path: string): void {
  window.location.hash = path;
}
