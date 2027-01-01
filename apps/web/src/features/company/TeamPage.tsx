import type { TeamMember } from "@qiyas/contracts";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { companyApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog.js";
import { Field } from "../../shared/ui/Field.js";

export function TeamPage() {
  const { t, lang } = useI18n();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  /** العضو المنتظر تأكيد تغيير حالته (US-UX): نافذة موحدة بدل window.confirm. */
  const [confirmToggle, setConfirmToggle] = useState<TeamMember | null>(null);

  const refresh = useCallback(async () => {
    try {
      setMembers(await companyApi.members());
    } catch (caught) {
      setError(caught);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    setBusy(true);
    try {
      const result = await companyApi.invite({ email, name: String(form.get("name") ?? "") || undefined });
      setNotice(t("team.invited", { date: new Date(result.expires_at).toLocaleString(lang === "ar" ? "ar" : "en") }));
      (event.target as HTMLFormElement).reset();
      await refresh();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(member: TeamMember) {
    setError(null);
    const next = member.status === "disabled" ? "active" : "disabled";
    try {
      await companyApi.setMemberStatus(member.id, next);
      await refresh();
    } catch (caught) {
      setError(caught);
    } finally {
      setConfirmToggle(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <form className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5" onSubmit={invite}>
        <h3 className="font-bold">{t("team.inviteTitle")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("login.email")} type="email" name="email" required />
          <Field label={t("accept.name")} name="name" maxLength={80} />
        </div>
        <button type="submit" disabled={busy} className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50">
          {t("team.inviteSubmit")}
        </button>
        {notice ? <p className="text-sm text-green-700">{notice}</p> : null}
        <ErrorBanner error={error} />
      </form>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-start text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="p-3 text-start font-medium">{t("team.name")}</th>
              <th className="p-3 text-start font-medium">{t("login.email")}</th>
              <th className="p-3 text-start font-medium">{t("team.role")}</th>
              <th className="p-3 text-start font-medium">{t("team.status")}</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id} className="border-t border-slate-100">
                <td className="p-3">{member.name}</td>
                <td className="p-3" dir="ltr">{member.email}</td>
                <td className="p-3">{member.role === "owner" ? t("team.roleOwner") : t("team.roleHr")}</td>
                <td className="p-3">{t(`team.status_${member.status}`)}</td>
                <td className="p-3 text-end">
                  {/* المالك لا يُعطّل نفسه (الخادم يرفض تعديل الذات) فلا زر في سطره، والمدعو يُفعَّل بقبول دعوته */}
                  {member.status !== "invited" && member.role !== "owner" ? (
                    <button type="button" onClick={() => setConfirmToggle(member)} className="rounded-lg border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50">
                      {member.status === "disabled" ? t("team.enable") : t("team.disable")}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {confirmToggle ? (
        <ConfirmDialog
          body={confirmToggle.status === "disabled" ? t("team.confirmEnable", { name: confirmToggle.name }) : t("team.confirmDisable", { name: confirmToggle.name })}
          confirmLabel={t("common.confirm")}
          onConfirm={() => void toggleStatus(confirmToggle)}
          onClose={() => setConfirmToggle(null)}
        />
      ) : null}
    </div>
  );
}
