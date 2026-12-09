/** برطمان كوكيز بسيط لاختبارات الحقن: يحفظ كوكيز الجلسة بين الطلبات. */
export function jar() {
  const cookies = new Map<string, string>();
  return {
    header(): Record<string, string> {
      if (cookies.size === 0) return {};
      return { cookie: [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ") };
    },
    store(res: { cookies?: Array<{ name: string; value: string }> }): void {
      for (const cookie of res.cookies ?? []) cookies.set(cookie.name, cookie.value);
    },
  };
}
