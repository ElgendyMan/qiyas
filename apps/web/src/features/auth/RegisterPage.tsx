import { useState, type FormEvent } from "react";
import { useI18n } from "../../i18n/index.js";
import { authApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { navigate } from "../../shared/useHashRoute.js";
import { Field } from "../../shared/ui/Field.js";

export function RegisterPage() {
  const { t } = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) {
      setNotice(t("register.mismatch"));
      return;
    }
    setBusy(true);
    try {
      await authApi.register({ company_name: String(form.get("company_name") ?? ""), email: String(form.get("email") ?? ""), password });
      setDone(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <h2 className="text-lg font-bold">{t("register.doneTitle")}</h2>
        <p className="text-sm text-slate-600">{t("register.doneBody")}</p>
        <button type="button" className="text-sky-700 hover:underline" onClick={() => navigate("/login")}>
          {t("register.backToLogin")}
        </button>
      </div>
    );
  }

  return (
    <form className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" onSubmit={submit}>
      <div>
        <h2 className="text-xl font-bold">{t("register.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("register.subtitle")}</p>
      </div>
      <Field label={t("register.companyName")} name="company_name" required maxLength={120} />
      <Field label={t("login.email")} type="email" name="email" placeholder={t("login.emailPlaceholder")} required />
      <Field label={t("login.password")} type="password" name="password" hint={t("register.passwordHint")} required minLength={8} />
      <Field label={t("register.confirm")} type="password" name="confirm" required minLength={8} />
      <button type="submit" disabled={busy} className="w-full rounded-lg bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-800 disabled:opacity-50">
        {t("register.submit")}
      </button>
      <ErrorBanner error={error} text={notice} />
      <button type="button" className="w-full text-sm text-sky-700 hover:underline" onClick={() => navigate("/login")}>
        {t("register.backToLogin")}
      </button>
    </form>
  );
}
