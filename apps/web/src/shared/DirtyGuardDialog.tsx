import { useI18n } from "../i18n/index.js";
import { Modal } from "./ui/Modal.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const DANGER = "rounded-lg border border-red-600 bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50";

/** حوار «تغييرات غير محفوظة» الذي يعرضه useDirtyGuard عند محاولة مغادرة صفحة فيها تعديلات. */
export function DirtyGuardDialog({ guard }: { guard: { pending: string | null; leave: () => void; stay: () => void } }) {
  const { t } = useI18n();
  if (guard.pending === null) return null;
  return (
    <Modal title={t("guard.title")} onClose={guard.stay}>
      <p className="text-sm text-slate-700">{t("guard.body")}</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={guard.stay} className={BUTTON}>
          {t("guard.stay")}
        </button>
        <button type="button" onClick={guard.leave} className={DANGER}>
          {t("guard.leave")}
        </button>
      </div>
    </Modal>
  );
}
