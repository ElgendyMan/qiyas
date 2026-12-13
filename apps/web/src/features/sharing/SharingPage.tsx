/** صفحة الدعوات والروابط (US-C9 وUS-C10): رابط عام بسقف وانتهاء وإيقاف، ودعوات بريدية بلصق أو CSV مع معاينة وقائمة حالاتها. */

import type { TestDetail } from "@qiyas/contracts";
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { testApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { navigate } from "../../shared/useHashRoute.js";
import { InvitationsSection } from "./InvitationsSection.js";
import { LinksSection } from "./LinksSection.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const NOTE = "rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800";

export function SharingPage({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const [test, setTest] = useState<TestDetail | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    testApi
      .get(id)
      .then((found) => {
        if (!stale) setTest(found);
      })
      .catch((caught) => {
        if (!stale) setLoadError(caught);
      });
    return () => {
      stale = true;
    };
  }, [id]);

  if (loadError) {
    return (
      <div className="w-full max-w-3xl space-y-3">
        <ErrorBanner error={loadError} fallbackAr={t("share.loadError")} />
        <button type="button" onClick={() => navigate("/tests")} className={`${BUTTON} text-sky-700`}>
          {t("builder.back")}
        </button>
      </div>
    );
  }
  if (!test) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;

  const title = lang === "ar" ? test.title_ar ?? test.title_en ?? t("tests.untitled") : test.title_en ?? test.title_ar ?? t("tests.untitled");
  // الدعوات والروابط تُنشأ للاختبار المنشور فقط (TEST_STATE_INVALID لما عداه)؛ والأرشيف يوقفها وتبقى سجلاتها ظاهرة
  const open = test.status === "published";

  return (
    <div className="w-full max-w-6xl space-y-6">
      <div className="space-y-3">
        <div>
          <h2 className="text-xl font-bold">
            {t("share.title")} — {title}
          </h2>
          <p className="mt-1 text-sm text-slate-500">{t("share.subtitle")}</p>
        </div>
        <button type="button" onClick={() => navigate(`/tests/${id}`)} className={BUTTON}>
          {t("share.back")}
        </button>
        {!open ? <p className={NOTE}>{t(test.status === "draft" ? "share.publishFirst" : "share.archived")}</p> : null}
      </div>
      <LinksSection testId={id} open={open} />
      <InvitationsSection testId={id} open={open} />
    </div>
  );
}
