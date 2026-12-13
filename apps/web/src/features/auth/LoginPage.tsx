import { type FormEvent, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { authApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { Field } from "../../shared/ui/Field.js";
import { navigate } from "../../shared/useHashRoute.js";

export function LoginPage({ onLoggedIn }: { onLoggedIn: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setBusy(true);
    try {
      await authApi.login({ email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") });
      onLoggedIn();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" onSubmit={submit}>
      <div>
        <h2 className="text-xl font-bold">{t("login.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("login.subtitle")}</p>
      </div>
      <Field label={t("login.email")} type="email" name="email" placeholder={t("login.emailPlaceholder")} autoComplete="email" required />
      <Field label={t("login.password")} type="password" name="password" autoComplete="current-password" required />
      <button type="submit" disabled={busy} className="w-full rounded-lg bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-800 disabled:opacity-50">
        {t("login.submit")}
      </button>
      <ErrorBanner error={error} />
      <div className="flex justify-between text-sm">
        <button type="button" className="text-sky-700 hover:underline" onClick={() => navigate("/forgot")}>
          {t("login.forgot")}
        </button>
        <button type="button" className="text-sky-700 hover:underline" onClick={() => navigate("/register")}>
          {t("login.register")}
        </button>
      </div>
    </form>
  );
}
