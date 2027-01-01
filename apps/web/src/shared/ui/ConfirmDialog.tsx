import { useI18n } from "../../i18n/index.js";
import { Modal } from "./Modal.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const DANGER = "rounded-lg border border-red-600 bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50";

/** نافذة تأكيد موحدة بدل window.confirm: بلغة الواجهة واتجاهها ومظهرها، وبإدارة تركيز النافذة الأم.
 * body هو رسالة التأكيد نفسها من قاموس الصفحة، وconfirmLabel فعلها («حذف»…). */
export function ConfirmDialog({ body, confirmLabel, busy, onConfirm, onClose }: { body: string; confirmLabel: string; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Modal title={t("common.confirm")} onClose={onClose}>
      <p className="text-sm text-slate-700">{body}</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className={BUTTON} disabled={busy}>
          {t("common.cancel")}
        </button>
        <button type="button" onClick={onConfirm} className={DANGER} disabled={busy}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
