import { useEffect, useState } from "react";

/** قيمة متأخرة: تُحدَّث بعد توقف التغيير مدة محددة — للبحث الحي بلا طلب مع كل حرف. */
export function useDebouncedValue<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
