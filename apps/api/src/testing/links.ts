/** يقرأ معاملات رابط الهاش كما يقرأها التطبيق: الـquery التقليدي (…/#/reset?token=…)
 * والfragment الثاني الجديد (…/#/reset#token=…) الذي صار الرمز فيه (المرحلة 3/6):
 * معاملات الجزأين تُدمج فتُقرأ الروابط القديمة والجديدة معًا. */
export function hashParam(link: string, name: string): string | null {
  const hash = new URL(link).hash.replace(/^#/, "");
  const [head, tail = ""] = hash.split("#");
  const search = head.includes("?") ? head.slice(head.indexOf("?") + 1) : "";
  const merged = new URLSearchParams(search);
  if (tail.includes("=")) for (const [key, value] of new URLSearchParams(tail)) merged.set(key, value);
  return merged.get(name);
}
