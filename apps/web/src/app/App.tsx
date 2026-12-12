import { useCallback, useEffect, useState } from "react";
import type { MeResponse } from "@qiyas/contracts";
import { useI18n } from "../i18n/index.js";
import { authApi } from "../shared/api.js";
import { matchPath, navigate, useHashRoute } from "../shared/useHashRoute.js";
import { AcceptInvitePage } from "../features/auth/AcceptInvitePage.js";
import { ForgotPasswordPage } from "../features/auth/ForgotPasswordPage.js";
import { LoginPage } from "../features/auth/LoginPage.js";
import { RegisterPage } from "../features/auth/RegisterPage.js";
import { ResetPasswordPage } from "../features/auth/ResetPasswordPage.js";
import { ApplyPage } from "../features/candidate/ApplyPage.js";
import { AttemptPage } from "../features/candidate/AttemptPage.js";
import { SettingsPage } from "../features/company/SettingsPage.js";
import { TeamPage } from "../features/company/TeamPage.js";
import { WaitingScreen } from "../features/company/WaitingScreen.js";
import { QuestionFormPage } from "../features/questions/QuestionFormPage.js";
import { QuestionsPage } from "../features/questions/QuestionsPage.js";
import { SharingPage } from "../features/sharing/SharingPage.js";
import { CandidatePage } from "../features/results/CandidatePage.js";
import { ReportPage } from "../features/results/ReportPage.js";
import { ResultsPage } from "../features/results/ResultsPage.js";
import { ReviewQueuePage } from "../features/results/ReviewQueuePage.js";
import { TestBuilderPage } from "../features/tests/TestBuilderPage.js";
import { TestsPage } from "../features/tests/TestsPage.js";

const PUBLIC_ROUTES = new Set(["/login", "/register", "/forgot", "/reset", "/accept"]);
/** صفحات المتقدم (US-R1): تعمل بلا جلسة، وبلا قائمة الموظفين ولا شعار «سري» — فالمتقدم ليس من الشركة. */
const CANDIDATE_PREFIXES = ["/apply/", "/attempt/"];
const isCandidateRoute = (path: string) => CANDIDATE_PREFIXES.some((prefix) => path.startsWith(prefix));
const NAV = "rounded-lg px-3 py-1.5 hover:bg-slate-100";

export function App() {
  const { t, lang, switchTo } = useI18n();
  const route = useHashRoute();
  const [me, setMe] = useState<MeResponse | null | undefined>(undefined);
  // صفحة المحاولة بلغة المحاولة الثابتة (القاعدة 9): لا مبدّل لغة فيها
  const onAttempt = route.path.startsWith("/attempt/");

  const loadMe = useCallback(async () => {
    try {
      setMe(await authApi.me());
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    // صفحات المتقدّم عامّة بلا جلسة (US-R1): لا يُسأل الخادم عن الجلسة فيها؛ وأول وصول إلى صفحة موظف بعدها يسأل عنها
    if (isCandidateRoute(route.path) || me !== undefined) return;
    void loadMe();
  }, [loadMe, route.path, me]);

  async function logout() {
    try {
      await authApi.logout();
    } finally {
      setMe(null);
      navigate("/login");
    }
  }

  function homeCard(path: string, title: string, body: string) {
    return (
      <button type="button" onClick={() => navigate(path)} className="w-full rounded-2xl border border-slate-200 bg-white p-5 text-start hover:border-sky-300">
        <h2 className="font-bold text-sky-700">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{body}</p>
      </button>
    );
  }

  function body() {
    // الصفحات العامة تعمل بلا جلسة (روابط البريد)
    if (route.path === "/register") return <RegisterPage />;
    if (route.path === "/forgot") return <ForgotPasswordPage />;
    if (route.path === "/reset") return <ResetPasswordPage token={route.query.get("token") ?? ""} />;
    if (route.path === "/accept") return <AcceptInvitePage token={route.query.get("token") ?? ""} />;

    // صفحات المتقدّم (US-R1): فتح الرابط كافٍ — رمز الدعوة أو الرابط في الهاش، بلا جلسة ولا تسجيل
    const apply = matchPath("/apply/:token", route.path);
    if (apply) return <ApplyPage key={route.path} token={apply.token} />;
    const attempt = matchPath("/attempt/:token", route.path);
    if (attempt) return <AttemptPage key={route.path} token={attempt.token} />;

    if (me === undefined) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
    if (me === null) return <LoginPage onLoggedIn={() => { void loadMe().then(() => navigate("/app")); }} />;

    // شاشة الانتظار (US-C1): الشركة قيد التفعيل — كل التعديلات محجوبة حتى إشعار التفعيل
    if (me.company.status === "pending_activation") return <WaitingScreen companyName={me.company.name} />;

    // بنك الأسئلة والاختبارات: للمالك ومسؤول الموارد في الشركة المفعّلة (US-C3 إلى US-C8)
    if (route.path === "/questions") return <QuestionsPage key={`questions?${route.query.toString()}`} />;
    if (route.path === "/questions/new") return <QuestionFormPage key={route.path} id={null} />;
    const editQuestion = matchPath("/questions/:id/edit", route.path);
    if (editQuestion) return <QuestionFormPage key={route.path} id={editQuestion.id} />;
    if (route.path === "/tests") return <TestsPage key={`tests?${route.query.toString()}`} />;
    // الدعوات والروابط تُدار من صفحة الاختبار (US-C9 وUS-C10) — قبل قاعدة `/tests/:id`
    const share = matchPath("/tests/:id/share", route.path);
    if (share) return <SharingPage key={route.path} id={share.id} />;
    // متابعة ونتائج الاختبار (US-C11 وUS-C14) — قبل قاعدة `/tests/:id` كذلك
    const results = matchPath("/tests/:id/results", route.path);
    if (results) return <ResultsPage key={route.path} id={results.id} role={me.role} />;
    const openTest = matchPath("/tests/:id", route.path);
    if (openTest) return <TestBuilderPage key={route.path} id={openTest.id} />;

    // المعلم الخامس: التقرير التفصيلي وطابور المراجعة المقالية وملف المتقدم وخط القرار
    const attemptReport = matchPath("/attempts/:id/report", route.path);
    if (attemptReport) return <ReportPage key={route.path} id={attemptReport.id} />;
    if (route.path === "/reviews") return <ReviewQueuePage key={route.path} />;
    const applicant = matchPath("/candidates/:id", route.path);
    if (applicant) return <CandidatePage key={route.path} id={applicant.id} role={me.role} />;

    if (route.path === "/team" && me.role === "owner") return <TeamPage />;
    if (route.path === "/settings" && me.role === "owner") return <SettingsPage />;
    return (
      <div className="w-full max-w-xl space-y-4 text-center">
        <p className="text-lg font-medium">{t("app.welcome", { name: me.name })}</p>
        <p className="text-sm text-slate-500">
          {me.company.name} — {t("app.tagline")}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {homeCard("/questions", t("nav.questions"), t("app.homeQuestions"))}
          {homeCard("/tests", t("nav.tests"), t("app.homeTests"))}
        </div>
      </div>
    );
  }

  // المفتاح الحالي يُبرز في القائمة، والقائمة تُخرج عنه بلا حد
  const active = (path: string) => route.path === path || route.path.startsWith(`${path}/`);
  const navButton = (path: string, label: string) => (
    <button type="button" onClick={() => navigate(path)} aria-current={active(path) ? "page" : undefined} className={`${NAV} ${active(path) ? "bg-sky-50 font-medium text-sky-700" : ""}`}>
      {label}
    </button>
  );

  // صفحات المتقدّم تعرض الحلقة بلا قائمة الموظفين ولا شعار «سري» — والمتقدّم ليس من الشركة
  const candidate = isCandidateRoute(route.path);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-baseline gap-2">
          <h1 className="text-lg font-bold text-sky-700">{t("app.name")}</h1>
          <span className="text-sm text-slate-500">{t("app.tagline")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {me && !candidate ? (
            <nav className="flex flex-wrap items-center gap-1 text-sm">
              {me.company.status === "active" ? (
                <>
                  {navButton("/questions", t("nav.questions"))}
                  {navButton("/tests", t("nav.tests"))}
                  {navButton("/reviews", t("nav.reviews"))}
                </>
              ) : null}
              {me.role === "owner" && me.company.status === "active" ? (
                <>
                  {navButton("/team", t("app.team"))}
                  {navButton("/settings", t("app.settings"))}
                </>
              ) : null}
              <button type="button" onClick={() => void logout()} className={`${NAV} border border-slate-300`}>
                {t("app.logout")}
              </button>
            </nav>
          ) : null}
          {/* مبدّل اللغة ظاهر في كل الصفحات إلا المحاولة: لغتها ثابتة منذ البدء (القاعدة 9) */}
          {!onAttempt ? (
            <button type="button" onClick={() => switchTo(lang === "ar" ? "en" : "ar")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100">
              {t("lang.switch")}
            </button>
          ) : null}
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-6 sm:py-10">
        {body()}
      </main>

      {candidate ? null : (
        <footer className="border-t border-slate-200 bg-white px-4 py-2 text-center text-xs text-slate-500">
          {t("app.confidential")}
        </footer>
      )}
    </div>
  );
}
