/** يقرأ معاملات استعلام رابط الهاش (…/#/reset?token=…) كما يقرأها توجيه الواجهة في المتصفح. */
export function hashParam(link: string, name: string): string | null {
  const hash = new URL(link).hash;
  const search = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
  return new URLSearchParams(search).get(name);
}
