import { type FormEvent, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { authApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { Field } from "../../shared/ui/Field.js";
import { navigate } from "../../shared/useHashRoute.js";

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      await authApi.forgot({ email: String(form.get("email") ?? "") });
      setSent(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" onSubmit={submit}>
      <h2 className="text-xl font-bold">{t("forgot.title")}</h2>
      {sent ? (
        <p className="text-sm text-slate-600">{t("forgot.sent")}</p>
      ) : (
        <>
          <Field label={t("login.email")} type="email" name="email" required />
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-800 disabled:opacity-50">
            {t("forgot.submit")}
          </button>
        </>
      )}
      <ErrorBanner error={error} />
      <button type="button" className="w-full text-sm text-sky-700 hover:underline" onClick={() => navigate("/login")}>
        {t("register.backToLogin")}
      </button>
    </form>
  );
}
