import { useEffect, useRef, useState } from "react";

/** حارس التعديلات غير المحفوظة (US-UX): يمنع إغلاق التبويب العرضي بbeforeunload، وعند التنقل
 * داخل التطبيق (hashchange) يُرجع المسار فورًا ويَعرض تأكيدًا — البقاء يبقي الصفحة كما هي،
 * والمغادرة تكمل إلى المسار المطلوب. markClean يُسكّت الحارس قبل تنقل برمجي مقصود (بعد حفظ
 * أو إلغاء صريح) فلا يُضاعف التأكيد على ما اختاره المستخدم بالفعل.
 * يعيد المسار المعلَّق (null إن لم يكن هناك) وأفعال الحوار، ويُعرض بـDirtyGuardDialog. */
export function useDirtyGuard(dirty: boolean): { pending: string | null; leave: () => void; stay: () => void; markClean: () => void } {
  const [pending, setPending] = useState<string | null>(null);
  const pathRef = useRef(window.location.hash.slice(1) || "/");
  const bypassRef = useRef(false);
  const dirtyRef = useRef(dirty);
  if (!bypassRef.current) dirtyRef.current = dirty;

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onHashChange = () => {
      const target = window.location.hash.slice(1) || "/";
      if (bypassRef.current || !dirtyRef.current) {
        bypassRef.current = false;
        pathRef.current = target;
        return;
      }
      // إرجاع المسار بلا حدث (replaceState) فتبقى الصفحة الحالية معروضة، ثم التأكيد
      window.history.replaceState(null, "", `#${pathRef.current}`);
      setPending(target);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  const markClean = () => {
    bypassRef.current = true;
    dirtyRef.current = false;
  };
  const leave = () => {
    const target = pending;
    setPending(null);
    if (target === null) return;
    bypassRef.current = true;
    pathRef.current = target;
    window.location.hash = target;
  };
  const stay = () => setPending(null);
  return { pending, leave, stay, markClean };
}
