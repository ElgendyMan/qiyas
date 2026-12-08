import { useI18n } from "../i18n/index.js";
import { Field } from "../shared/ui/Field.js";

/** صفحة الدخول — هيكل المعلم صفر: العربية أولًا، وتبديل اللغة يقلب الاتجاه كله. */
export function App() {
  const { t, switchTo, lang } = useI18n();

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-baseline gap-2">
          <h1 className="text-lg font-bold text-sky-700">{t("app.name")}</h1>
          <span className="text-sm text-slate-500">{t("app.tagline")}</span>
        </div>
        <button
          type="button"
          onClick={() => switchTo(lang === "ar" ? "en" : "ar")}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100"
        >
          {t("lang.switch")}
        </button>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <form
          className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          onSubmit={(e) => e.preventDefault()}
        >
          <div>
            <h2 className="text-xl font-bold">{t("login.title")}</h2>
            <p className="mt-1 text-sm text-slate-500">{t("login.subtitle")}</p>
          </div>
          <Field label={t("login.email")} type="email" name="email" placeholder={t("login.emailPlaceholder")} autoComplete="email" required />
          <Field label={t("login.password")} type="password" name="password" autoComplete="current-password" required />
          <button
            type="submit"
            className="w-full rounded-lg bg-sky-700 px-3 py-2 font-medium text-white hover:bg-sky-800"
          >
            {t("login.submit")}
          </button>
          <p className="text-xs text-slate-500">{t("login.m0Note")}</p>
        </form>
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-2 text-center text-xs text-slate-500">
        {t("app.confidential")}
      </footer>
    </div>
  );
}
