import type { MeResponse } from "@qiyas/contracts";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { LoginPage } from "../features/auth/LoginPage.js";
import { RegisterPage } from "../features/auth/RegisterPage.js";
import { useI18n } from "../i18n/index.js";
import { authApi } from "../shared/api.js";
import { Loading } from "../shared/ui/Loading.js";
import { matchPath, navigate, useHashRoute } from "../shared/useHashRoute.js";

const AcceptInvitePage = lazy(() => import("../features/auth/AcceptInvitePage.js").then((m) => { return { default: m.AcceptInvitePage }; }));
const ForgotPasswordPage = lazy(() => import("../features/auth/ForgotPasswordPage.js").then((m) => { return { default: m.ForgotPasswordPage }; }));


const ResetPasswordPage = lazy(() => import("../features/auth/ResetPasswordPage.js").then((m) => { return { default: m.ResetPasswordPage }; }));
const ApplyPage = lazy(() => import("../features/candidate/ApplyPage.js").then((m) => { return { default: m.ApplyPage }; }));
const AttemptPage = lazy(() => import("../features/candidate/AttemptPage.js").then((m) => { return { default: m.AttemptPage }; }));
const SettingsPage = lazy(() => import("../features/company/SettingsPage.js").then((m) => { return { default: m.SettingsPage }; }));
const TeamPage = lazy(() => import("../features/company/TeamPage.js").then((m) => { return { default: m.TeamPage }; }));
const WaitingScreen = lazy(() => import("../features/company/WaitingScreen.js").then((m) => { return { default: m.WaitingScreen }; }));
const QuestionFormPage = lazy(() => import("../features/questions/QuestionFormPage.js").then((m) => { return { default: m.QuestionFormPage }; }));
const QuestionsPage = lazy(() => import("../features/questions/QuestionsPage.js").then((m) => { return { default: m.QuestionsPage }; }));
const CandidatePage = lazy(() => import("../features/results/CandidatePage.js").then((m) => { return { default: m.CandidatePage }; }));
const ReportPage = lazy(() => import("../features/results/ReportPage.js").then((m) => { return { default: m.ReportPage }; }));
const ResultsPage = lazy(() => import("../features/results/ResultsPage.js").then((m) => { return { default: m.ResultsPage }; }));
const ReviewQueuePage = lazy(() => import("../features/results/ReviewQueuePage.js").then((m) => { return { default: m.ReviewQueuePage }; }));
const SharingPage = lazy(() => import("../features/sharing/SharingPage.js").then((m) => { return { default: m.SharingPage }; }));
const TestBuilderPage = lazy(() => import("../features/tests/TestBuilderPage.js").then((m) => { return { default: m.TestBuilderPage }; }));
const TestsPage = lazy(() => import("../features/tests/TestsPage.js").then((m) => { return { default: m.TestsPage }; }));

// (المرحلة 6) تحميل مسبق بعد أول فراغ: الحزم تُجلب خلف الكواليس فلا يفاجئ
// المستخدمَ عنصرُ انتظار عند أول تنقل، وأول تنزيل يبقى صغيرًا (المصادقة والمتقدم أولًا).
// المصادقة (دخول/تسجيل) صارت فورية أعلاه؛ الباقي يُحمّل خلف الكواليس
const PRELOAD = [ForgotPasswordPage, ResetPasswordPage, AcceptInvitePage, ApplyPage, AttemptPage];
const warmup = () => { for (const page of PRELOAD) void page; };


/** صفحات المتقدم (US-R1): تعمل بلا جلسة، وبلا قائمة الموظفين ولا شعار «سري» — فالمتقدم ليس من الشركة. */
const CANDIDATE_PREFIXES = ["/apply/", "/attempt/"];
const isCandidateRoute = (path: string) => CANDIDATE_PREFIXES.some((prefix) => path.startsWith(prefix));
const GHOST = "rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-100 hover:bg-slate-800";

/** عنوان كل صفحة في تبويب المتصفح (US-UX): من مفاتيح الترجمة بحسب المسار؛ صفحات المتقدم
 * تضبط عنوانها نفسها من بياناتها (اسم الاختبار)، وما لم يطابق شيء يبقى اسم التطبيق. */
function titleKeyOf(path: string): string | null {
  if (path === "/register") return "register.title";
  if (path === "/forgot") return "forgot.title";
  if (path === "/reset") return "reset.title";
  if (path === "/accept") return "accept.title";
  if (path === "/questions" || path === "/questions/new" || path.startsWith("/questions/")) return "nav.questions";
  if (path === "/tests" || path.startsWith("/tests/")) return "nav.tests";
  if (path === "/reviews") return "nav.reviews";
  if (path === "/team") return "app.team";
  if (path === "/settings") return "app.settings";
  return null;
}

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

  // (المرحلة 6) التحميل المسبق يبدأ بعد أول رسم (requestIdleCallback إن توفر) مرة واحدة
  const [warmed, setWarmed] = useState(false);
  useEffect(() => {
    if (warmed) return;
    setWarmed(true);
    const idle = (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (idle) idle(warmup);
    else setTimeout(warmup, 0);
  }, [warmed]);

  // عنوان التبويب يتبع الصفحة (US-UX): صفحات المتقدم تضبط عنوانها من بياناتها فتتجاوز هذا
  useEffect(() => {
    if (isCandidateRoute(route.path)) return;
    const key = titleKeyOf(route.path);
    document.title = key ? `${t(key)} · ${t("app.name")}` : t("app.name");
  }, [route.path, t, me]);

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
      <button type="button" onClick={() => navigate(path)} className="w-full rounded-2xl border border-slate-200 bg-white p-6 text-start hover:border-sky-600 hover:bg-sky-50">
        <h2 className="text-lg font-bold text-sky-800">{title}</h2>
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

    if (me === undefined) return <Loading className="py-2" />;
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
      <div className="w-full max-w-2xl space-y-2">
        <p className="text-2xl font-bold">{t("app.welcome", { name: me.company.name })}</p>
        <p className="text-sm text-slate-500">
          {me.company.name} — {t("app.tagline")}
        </p>
        <div className="grid gap-4 pt-4 sm:grid-cols-2">
          {homeCard("/questions", t("nav.questions"), t("app.homeQuestions"))}
          {homeCard("/tests", t("nav.tests"), t("app.homeTests"))}
        </div>
      </div>
    );
  }

  // المفتاح الحالي يُبرز في القائمة، والقائمة تُخرج عنه بلا حد
  const active = (path: string) => route.path === path || route.path.startsWith(`${path}/`);
  const navButton = (path: string, label: string) => (
    <button type="button" onClick={() => navigate(path)} aria-current={active(path) ? "page" : undefined} className="nav-item">
      {label}
    </button>
  );

  // صفحات المتقدّم تعرض الحلقة بلا قائمة الموظفين ولا شعار «سري» — والمتقدّم ليس من الشركة
  const candidate = isCandidateRoute(route.path);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="bg-slate-900 text-white">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 pt-3">
          <div className="flex items-baseline gap-3 pb-2">
            <h1 className="text-2xl font-bold leading-none">{t("app.name")}</h1>
            {/* الشعار اللفظي يُخفى في الشاشات الضيقة فلا يتكسر الصف */}
            <span className="hidden text-sm text-slate-300 sm:inline">{t("app.tagline")}</span>
            {/* اسم الشركة من الإعدادات: تغييره يظهر هنا وفي التحية فورًا (كانت التحية تعرض اسم المستخدم الموظف لا اسم الشركة) */}
            {me && !candidate ? <span className="hidden text-xs text-slate-400 md:inline">· {me.company.name}</span> : null}
          </div>
          {me && !candidate ? (
            // على الشاشات الضيقة صف واحد يُمرَّر أفقيًا بدل أن يتكسر
            <nav className="order-last flex w-full items-center gap-1 overflow-x-auto text-sm md:order-none md:w-auto">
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
            </nav>
          ) : null}
          <div className="ms-auto flex items-center gap-2 pb-2">
            {me && !candidate ? (
              <button type="button" onClick={() => void logout()} className={GHOST}>
                {t("app.logout")}
              </button>
            ) : null}
            {/* مبدّل اللغة ظاهر في كل الصفحات إلا المحاولة: لغتها ثابتة منذ البدء (القاعدة 9) */}
            {!onAttempt ? (
              <button type="button" onClick={() => switchTo(lang === "ar" ? "en" : "ar")} className={GHOST}>
                {t("lang.switch")}
              </button>
            ) : null}
          </div>
        </div>
        <div className="ruler" aria-hidden="true" />
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-6 sm:py-10">
        <Suspense fallback={<Loading className="py-2" />}>{body()}</Suspense>
      </main>

      {candidate ? null : (
        <footer className="border-t border-slate-200 bg-white px-4 py-2 text-center text-xs text-slate-500">
          {t("app.confidential")}
        </footer>
      )}
    </div>
  );
}
