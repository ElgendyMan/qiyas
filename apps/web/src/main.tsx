import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "./index.css";
import { App } from "./app/App.js";
import { ErrorBoundary } from "./app/ErrorBoundary.js";
import { I18nProvider } from "./i18n/index.js";

/** (المرحلة 6) الحاجز عند الجذر يغلف كل الصفحات: بلا شاشة بيضاء صامتة عند
 * استثناء — رسالة وزر إعادة. والصفحات المحمّلة كسولًا داخل Suspense بلا وميض. */
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <ErrorBoundary>
        <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">…</div>}>
          <App />
        </Suspense>
      </ErrorBoundary>
    </I18nProvider>
  </StrictMode>,
);
