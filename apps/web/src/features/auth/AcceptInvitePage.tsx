import { useState, type FormEvent } from "react";
import { useI18n } from "../../i18n/index.js";
import { authApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { navigate } from "../../shared/useHashRoute.js";
import { Field } from "../../shared/ui/Field.js";

export function AcceptInvitePage({ token }: { token: string }) {
  const { t } = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await authApi.acceptInvite({ token, password: String(form.get("password") ?? ""), name: String(form.get("name") ?? "") || undefined });
      setDone(true);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" onSubmit={submit}>
      <h2 className="text-xl font-bold">{t("accept.title")}</h2>
      {done ? (
        <p className="text-sm text-slate-600">{t("accept.done")}</p>
      ) : (
        <>
          <Field label={t("accept.name")} name="name" maxLength={80} />
          <Field label={t("login.password")} type="password" name="password" hint={t("register.passwordHint")} required minLength={8} />
        </>
      )}
      <button type="submit" disabled={busy || done} className="w-full rounded-lg bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-800 disabled:opacity-50">
        {t("accept.submit")}
      </button>
      <ErrorBanner error={error} />
      {done ? (
        <button type="button" className="w-full text-sm text-sky-700 hover:underline" onClick={() => navigate("/login")}>
          {t("register.backToLogin")}
        </button>
      ) : null}
    </form>
  );
}
