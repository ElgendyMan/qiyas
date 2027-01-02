import type { CompanySettings } from "@qiyas/contracts";
import { type FormEvent, useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { companyApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { Field } from "../../shared/ui/Field.js";
import { Loading } from "../../shared/ui/Loading.js";

export function SettingsPage() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    companyApi.settings().then(setSettings).catch(setError);
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice("");
    setSaved(false);
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      setSettings(
        await companyApi.update({
          name: String(form.get("name") ?? ""),
          default_locale: form.get("default_locale") === "en" ? "en" : "ar",
          reply_promise_days: Number(form.get("reply_promise_days") ?? 7),
        }),
      );
      setSaved(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(event: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    setNotice("");
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type !== "image/png" || file.size > 1024 * 1024) {
      setNotice(t("settings.logoInvalid"));
      return;
    }
    try {
      await companyApi.uploadLogo(file);
      setSettings(await companyApi.settings());
    } catch (caught) {
      setError(caught);
    }
  }

  if (!settings) return <Loading className="py-2" />;

  return (
    <form className="mx-auto w-full max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6" onSubmit={save}>
      <h3 className="font-bold">{t("settings.title")}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("register.companyName")} name="name" defaultValue={settings.name} hint={t("settings.nameHint")} required maxLength={120} />
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">{t("settings.locale")}</span>
          <select name="default_locale" defaultValue={settings.default_locale} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
        </label>
        <Field label={t("settings.replyDays")} name="reply_promise_days" type="number" min={1} max={30} defaultValue={settings.reply_promise_days} required />
        <div>
          <span className="mb-1 block text-sm font-medium text-slate-700">{t("settings.logo")}</span>
          {settings.logo_url ? <img src={settings.logo_url} alt={settings.name} className="h-12 w-auto rounded border border-slate-200 bg-slate-50 p-1" /> : null}
          <input type="file" accept="image/png" className="mt-2 block w-full text-sm" onChange={uploadLogo} />
        </div>
      </div>
      <button type="submit" disabled={busy} className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50">
        {t("settings.save")}
      </button>
      {saved ? <p className="text-sm text-green-700">{t("settings.saved")}</p> : null}
      <ErrorBanner error={error} text={notice} />
    </form>
  );
}
