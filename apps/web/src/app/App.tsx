import { useCallback, useEffect, useState } from "react";
import type { MeResponse } from "@qiyas/contracts";
import { useI18n } from "../i18n/index.js";
import { authApi } from "../shared/api.js";
import { navigate, useHashRoute } from "../shared/useHashRoute.js";
import { AcceptInvitePage } from "../features/auth/AcceptInvitePage.js";
import { ForgotPasswordPage } from "../features/auth/ForgotPasswordPage.js";
import { LoginPage } from "../features/auth/LoginPage.js";
import { RegisterPage } from "../features/auth/RegisterPage.js";
import { ResetPasswordPage } from "../features/auth/ResetPasswordPage.js";
import { SettingsPage } from "../features/company/SettingsPage.js";
import { TeamPage } from "../features/company/TeamPage.js";
import { WaitingScreen } from "../features/company/WaitingScreen.js";

const PUBLIC_ROUTES = new Set(["/login", "/register", "/forgot", "/reset", "/accept"]);

export function App() {
  const { t, lang, switchTo } = useI18n();
  const route = useHashRoute();
  const [me, setMe] = useState<MeResponse | null | undefined>(undefined);

  const loadMe = useCallback(async () => {
    try {
      setMe(await authApi.me());
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  async function logout() {
    try {
      await authApi.logout();
    } finally {
      setMe(null);
      navigate("/login");
    }
  }

  function body() {
    // الصفحات العامة تعمل بلا جلسة (روابط البريد)
    if (route.path === "/register") return <RegisterPage />;
    if (route.path === "/forgot") return <ForgotPasswordPage />;
    if (route.path === "/reset") return <ResetPasswordPage token={route.query.get("token") ?? ""} />;
    if (route.path === "/accept") return <AcceptInvitePage token={route.query.get("token") ?? ""} />;

    if (me === undefined) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
    if (me === null) return <LoginPage onLoggedIn={() => { void loadMe().then(() => navigate("/app")); }} />;

    // شاشة الانتظار (US-C1): الشركة قيد التفعيل — كل التعديلات محجوبة حتى إشعار التفعيل
    if (me.company.status === "pending_activation") return <WaitingScreen companyName={me.company.name} />;

    if (route.path === "/team" && me.role === "owner") return <TeamPage />;
    if (route.path === "/settings" && me.role === "owner") return <SettingsPage />;
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <p className="text-lg font-medium">{t("app.welcome", { name: me.name })}</p>
        <p className="mt-2 text-sm text-slate-500">{me.company.name} — {t("app.tagline")}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-baseline gap-2">
          <h1 className="text-lg font-bold text-sky-700">{t("app.name")}</h1>
          <span className="text-sm text-slate-500">{t("app.tagline")}</span>
        </div>
        <div className="flex items-center gap-2">
          {me ? (
            <nav className="flex items-center gap-2 text-sm">
              {me.role === "owner" && me.company.status === "active" ? (
                <>
                  <button type="button" onClick={() => navigate("/team")} className="rounded-lg px-2 py-1 hover:bg-slate-100">{t("app.team")}</button>
                  <button type="button" onClick={() => navigate("/settings")} className="rounded-lg px-2 py-1 hover:bg-slate-100">{t("app.settings")}</button>
                </>
              ) : null}
              <button type="button" onClick={() => void logout()} className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-100">{t("app.logout")}</button>
            </nav>
          ) : null}
          <button type="button" onClick={() => switchTo(lang === "ar" ? "en" : "ar")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100">
            {t("lang.switch")}
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-10">
        {body()}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-2 text-center text-xs text-slate-500">
        {t("app.confidential")}
      </footer>
    </div>
  );
}
