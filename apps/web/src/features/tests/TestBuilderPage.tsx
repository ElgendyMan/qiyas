/** باني الاختبار (US-C6 إلى US-C8): قواعد بتحقق فوري وتحذير الوتيرة، أسئلة بسحب وإفلات ودرجات ومجموع حي، حفظ تلقائي، ثم مراجعة ونشر. */

import type { TestDetail } from "@qiyas/contracts";
import { missingField, sectionCounts } from "@qiyas/core/questions";
import { MAX_TEST_QUESTIONS, TEST_RULES, testPace } from "@qiyas/core/tests";
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { testApi } from "../../shared/api.js";
import { DirtyGuardDialog } from "../../shared/DirtyGuardDialog.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { bannerFor, errorCode, fieldNotes, issueText } from "../../shared/errors.js";
import { countLabel } from "../../shared/plural.js";
import { Badge } from "../../shared/ui/Badge.js";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog.js";
import { Field } from "../../shared/ui/Field.js";
import { FieldError } from "../../shared/ui/FieldError.js";
import { Loading } from "../../shared/ui/Loading.js";
import { Modal } from "../../shared/ui/Modal.js";
import { NumberField } from "../../shared/ui/NumberField.js";
import { useDebouncedValue } from "../../shared/useDebouncedValue.js";
import { useDirtyGuard } from "../../shared/useDirtyGuard.js";
import { navigate } from "../../shared/useHashRoute.js";
import { useQuestionLabels } from "../questions/labels.js";
import { QuestionPreview } from "../questions/QuestionPreview.js";
import {
  addRows,
  type BuilderRow,
  defaultRules,
  LOCKED_RULE_FIELDS,
  moveRow,
  parsePoints,
  type QuestionPick,
  type RuleField,
  type RulesDraft,
  refsOf,
  rowIndexOf,
  rowsFromTest,
  rowsIssues,
  rowsSig,
  rulesFromTest,
  rulesIssues,
  rulesRequest,
  rulesSig,
  totalPoints,
} from "./builder-logic.js";
import { QuestionPicker } from "./QuestionPicker.js";

/** وقفة الحفظ التلقائي بعد آخر تعديل، ووقفة إظهار خطأ الحقل بعد آخر ضغطة (بلا وميض أثناء الاستبدال). */
const AUTOSAVE_MS = 600;
const TYPING_SETTLE_MS = 400;
const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
/* أزرار صفحة الاختبار: لكل فعل لونه ودلالته، فلا تتشابه الأربعة كما كانت */
const ACTION_BACK = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50";
const ACTION_SHARE = "rounded-lg border border-sky-700 bg-sky-50 px-3 py-1.5 text-sm font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-50";
const ACTION_COPY = "rounded-lg border border-indigo-600 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-50";
const ACTION_ARCHIVE = "rounded-lg border border-red-600 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50";
const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";
const NOTE = "rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800";
const STATUS_TONE = { draft: "slate", published: "green", archived: "amber" } as const;
/** القيم الافتراضية لأي اختبار جديد — تُعرض بوسم «افتراضي» ما لم يغيّرها المستخدم. */
const DEFAULT_RULES = defaultRules("", "");
/** الحقول النصية للقواعد (الخلط منطقي وليس نصًا، فيُعرض وحده). */
const TEXT_FIELDS: readonly ("title_ar" | "title_en" | "job_role" | "job_role_en")[] = ["title_ar", "title_en", "job_role", "job_role_en"];
/** مفاتيح تسميات حقول القواعد (مفاتيح الترجمة لا تتبع أسماء الحقول حرفيًا). */
const RULE_LABELS: Record<(typeof TEXT_FIELDS)[number], string> = { title_ar: "builder.f_titleAr", title_en: "builder.f_titleEn", job_role: "builder.f_jobRole", job_role_en: "builder.f_jobRoleEn" };

/** نص الزر أثناء عمله: دوّارة صغيرة مكان النص حتى يُرى أن الضغط وقع وأن العمل جارٍ. */
function BusyLabel({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {busy ? <span aria-hidden="true" className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {busy ? busyLabel : label}
    </span>
  );
}

type Part = "rules" | "rows";
type Sigs = Record<Part, string>;

export function TestBuilderPage({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const labels = useQuestionLabels();
  const [test, setTest] = useState<TestDetail | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [rules, setRules] = useState<RulesDraft>(() => defaultRules("", ""));
  const [rows, setRows] = useState<BuilderRow[]>([]);
  // خطأ الحقل يظهر بعد مغادرة الحقل أو بعد توقف الكتابة (بلا وميض أثناء الاستبدال)
  const [blurred, setBlurred] = useState<ReadonlySet<RuleField>>(() => new Set());
  const [blurredRows, setBlurredRows] = useState<ReadonlySet<number>>(() => new Set());
  const [saved, setSaved] = useState<Sigs>({ rules: "", rows: "" });
  // آخر صورة جُرّب إرسالها (نجحت أو فشلت): لا تُعاد محاولتها تلقائيًا حتى تتغير
  const [attempted, setAttempted] = useState<Sigs>({ rules: "", rows: "" });
  const [saving, setSaving] = useState(0);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [unsavedNote, setUnsavedNote] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [preview, setPreview] = useState<BuilderRow | null>(null);
  const [previewLang, setPreviewLang] = useState<"ar" | "en">("ar");
  const [showReview, setShowReview] = useState(false);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const dragFrom = useRef<number | null>(null);

  // آخر حالة تُقرأ داخل المؤقتات والتنظيف (لا تُقرأ الحالة مباشرة هناك)؛ وسلسلة الطلبات تمنع وصول أقدم بعد أحدث
  const latest = useRef({ test, rules, rows, saved, attempted });
  latest.current = { test, rules, rows, saved, attempted };
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const inFlight = useRef<Sigs>({ rules: "", rows: "" });

  function applyTest(result: TestDetail) {
    const nextRules = rulesFromTest(result);
    const nextRows = rowsFromTest(result);
    setTest(result);
    setRules(nextRules);
    setRows(nextRows);
    setBlurred(new Set());
    const sigs = { rules: rulesSig(nextRules), rows: rowsSig(nextRows) };
    latest.current.saved = sigs;
    latest.current.attempted = sigs;
    setSaved(sigs);
    setAttempted(sigs);
    setSaveError(null);
  }

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    testApi
      .get(id)
      .then((found) => {
        if (!stale) applyTest(found);
      })
      .catch((caught) => {
        if (!stale) setLoadError(caught);
      });
    return () => {
      stale = true;
    };
  }, [id]);

  const ruleIssues = useMemo(() => rulesIssues(rules), [rules]);
  const rowIssues = useMemo(() => rowsIssues(rows), [rows]);
  const settledRules = useDebouncedValue(rules, TYPING_SETTLE_MS);
  const settledRows = useDebouncedValue(rows, TYPING_SETTLE_MS);

  const can = test?.can ?? { edit_structure: false, edit_rules: false, publish: false, archive: false };
  // بعد أول محاولة تُقفل المدة والنجاح والمحاولات والخلط (تعديلها بعدها بنسخة جديدة)
  const lockedRules = test !== null && test.status !== "draft" && test.has_attempts;
  const total = totalPoints(rows);
  const duration = Number(rules.duration_min);
  const pace = testPace(Number.isInteger(duration) ? duration : 0, rows.length);
  const sections = sectionCounts(rows.map((row) => row.snapshot.section)).filter((item) => item.count > 0);
  const addedKeys = useMemo(() => new Set(rows.map((row) => row.key)), [rows]);

  const serverNotes = useMemo(() => fieldNotes(saveError, lang, t("common.invalidValue")), [saveError, lang, t]);
  const isShown = (field: string) => [...TEXT_FIELDS, ...LOCKED_RULE_FIELDS].includes(field as RuleField) || (rowIndexOf(field) ?? rows.length) < rows.length;
  const saveBanner = bannerFor(saveError, serverNotes, isShown, t("common.fixFields"), (field) => field);

  const setPart = (box: "saved" | "attempted", part: Part, sig: string) => {
    const next = { ...latest.current[box], [part]: sig };
    latest.current[box] = next;
    if (box === "saved") setSaved(next);
    else setAttempted(next);
  };

  /** بعد خطأ تجميد أو قفل يعود من الخادم تُستعاد الأحوال حتى تعكس الواجهة الصلاحية الفعلية. */
  async function refreshTest() {
    try {
      const fresh = await testApi.get(id);
      setTest((previous) => (previous ? { ...fresh, questions: previous.questions } : fresh));
    } catch {
      // تبقى الأحوال كما هي؛ رسالة الخطأ ظاهرة أصلًا
    }
  }

  /** إرسال جزء (قواعد أو بنية) بعد انتهاء ما قبله من طلبات. */
  const enqueue = (job: () => Promise<void>) => {
    setSaving((count) => count + 1);
    const run = queue.current.then(job).finally(() => setSaving((count) => count - 1));
    queue.current = run.catch(() => {});
  };

  /** إرسال كل ما تغير ولم يُرسل (وصالحة قيمه) ثم الانتظار حتى تكتمل السلسلة. */
  const flush = useCallback((): Promise<unknown> => {
    const { test: active, rules: currentRules, rows: currentRows, saved: done } = latest.current;
    if (active) {
      const ruleSig = rulesSig(currentRules);
      if (active.can.edit_rules && ruleSig !== done.rules && inFlight.current.rules !== ruleSig) {
        const body = rulesRequest(currentRules);
        setPart("attempted", "rules", ruleSig);
        if (body) {
          inFlight.current.rules = ruleSig;
          enqueue(async () => {
            try {
              const result = await testApi.update(id, body);
              setPart("saved", "rules", ruleSig);
              setSaveError(null);
              // البنية المحفوظة محليًا قد تكون أحدث من رد هذا الطلب: تُؤخذ منه الأحوال فقط
              setTest((previous) => (previous ? { ...result, questions: previous.questions } : result));
            } catch (caught) {
              setSaveError(caught);
              if (errorCode(caught) === "TEST_LOCKED") void refreshTest();
            } finally {
              inFlight.current.rules = "";
            }
          });
        }
      }
      const rowSig = rowsSig(currentRows);
      if (active.can.edit_structure && rowSig !== done.rows && inFlight.current.rows !== rowSig) {
        setPart("attempted", "rows", rowSig);
        if (rowsIssues(currentRows).length === 0) {
          inFlight.current.rows = rowSig;
          enqueue(async () => {
            try {
              const result = await testApi.update(id, { questions: refsOf(currentRows) });
              setPart("saved", "rows", rowSig);
              setSaveError(null);
              setTest((previous) => (previous ? { ...result, questions: previous.questions } : result));
            } catch (caught) {
              setSaveError(caught);
              if (errorCode(caught) === "TEST_FROZEN" || errorCode(caught) === "TEST_STATE_INVALID") void refreshTest();
            } finally {
              inFlight.current.rows = "";
            }
          });
        }
      }
    }
    return queue.current;
  }, [id]);

  // الحفظ التلقائي: بعد توقف التعديل 600 ملّي تُرسل كل صورة تغيرت ولم تُرسل (الفشل لا يُعاد تلقائيًا حتى تتغير الصورة)
  useEffect(() => {
    if (!test) return;
    const { rules: currentRules, rows: currentRows, saved: done, attempted: tried } = latest.current;
    const ruleSig = rulesSig(currentRules);
    const rowSig = rowsSig(currentRows);
    const rulesPending = can.edit_rules && ruleSig !== done.rules && ruleSig !== tried.rules;
    const rowsPending = can.edit_structure && rowSig !== done.rows && rowSig !== tried.rows;
    if (!rulesPending && !rowsPending) return;
    const timer = setTimeout(() => {
      void flush();
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [test, can.edit_rules, can.edit_structure, flush, saved, attempted, rules, rows]);

  // مغادرة الصفحة وبعد تغيير غير محفوظ: يُرسل في سلسلة الطلبات نفسها ثم تُترك النتيجة
  useEffect(
    () => () => {
      const { test: active, rules: currentRules, rows: currentRows, saved: done } = latest.current;
      if (!active) return;
      if (active.can.edit_rules && rulesSig(currentRules) !== done.rules) {
        const body = rulesRequest(currentRules);
        if (body) queue.current = queue.current.then(() => testApi.update(id, body)).catch(() => {});
      }
      if (active.can.edit_structure && rowsSig(currentRows) !== done.rows && rowsIssues(currentRows).length === 0) {
        queue.current = queue.current.then(() => testApi.update(id, { questions: refsOf(currentRows) })).catch(() => {});
      }
    },
    [id],
  );

  const ruleNote = (field: RuleField): string | undefined => {
    const fromServer = serverNotes.filter((note) => note.field === field).map((note) => note.text);
    if (fromServer.length > 0) return fromServer[0];
    if (!blurred.has(field) && settledRules[field] !== rules[field]) return undefined;
    const local = ruleIssues.find((issue) => issue.field === field);
    return local ? issueText(local, lang) : undefined;
  };
  const rowNote = (index: number): string | undefined => {
    const fromServer = serverNotes.filter((note) => rowIndexOf(note.field) === index).map((note) => note.text);
    if (fromServer.length > 0) return fromServer[0];
    const row = rows[index];
    if (!blurredRows.has(index) && settledRows[index]?.points !== row?.points) return undefined;
    const local = rowIssues.find((issue) => issue.field === `questions.${index}.points`);
    return local ? issueText(local, lang) : undefined;
  };

  const fieldDisabled = (field: RuleField) => !can.edit_rules || (lockedRules && LOCKED_RULE_FIELDS.includes(field));
  const setRule = <K extends RuleField>(key: K, value: RulesDraft[K]) => {
    if (!fieldDisabled(key)) setRules((current) => ({ ...current, [key]: value }));
  };
  const blur = (field: RuleField) => setBlurred((current) => new Set(current).add(field));
  const blurRow = (index: number) => setBlurredRows((current) => new Set(current).add(index));

  const setPoints = (index: number, value: string) => setRows((current) => current.map((row, at) => (at === index ? { ...row, points: value } : row)));
  const move = (from: number, to: number) => setRows((current) => moveRow(current, from, to));

  // السحب والإفلات بمساحة HTML5: المصدر يُحفظ عند بدء السحب (بلا قراءة dataTransfer عند الإفلات)
  const onDragStart = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    dragFrom.current = index;
    if (event.dataTransfer) {
      event.dataTransfer.setData("text/plain", String(index));
      event.dataTransfer.effectAllowed = "move";
    }
  };
  const onDragOver = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    if (dragFrom.current === null) return;
    event.preventDefault();
    setDropIndex((current) => (current === index ? current : index));
  };
  const onDrop = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    const from = dragFrom.current;
    dragFrom.current = null;
    setDropIndex(null);
    if (from !== null) move(from, index);
  };
  const onDragEnd = () => {
    dragFrom.current = null;
    setDropIndex(null);
  };

  const ruleSigNow = rulesSig(rules);
  const rowSigNow = rowsSig(rows);
  const dirty = (can.edit_rules && ruleSigNow !== saved.rules) || (can.edit_structure && rowSigNow !== saved.rows);
  // حارس التعديلات غير المحفوظة (US-UX): الحفظ تلقائي لكن بين الضربتين قد يقفز المستخدم من الصفحة
  const guard = useDirtyGuard(dirty);
  const invalid = (can.edit_rules && ruleIssues.length > 0) || (can.edit_structure && rowIssues.length > 0);
  // خطأ القواعد وحده يُشرح بأسماء حقولها؛ وما عداه (درجة سؤال مثلًا) بجملة عامة
  const invalidLabel = can.edit_rules && ruleIssues.length > 0 && !(can.edit_structure && rowIssues.length > 0) ? t("builder.fixRules") : t("builder.save_invalid");
  const saveLabel = saveError ? t("builder.save_error") : saving > 0 ? t("builder.save_saving") : invalid ? invalidLabel : dirty ? t("builder.save_dirty") : t("builder.save_saved");

  function retry() {
    const reset = { rules: "", rows: "" };
    latest.current.attempted = reset;
    setAttempted(reset);
    setSaveError(null);
    void flush();
  }

  async function settled() {
    void flush();
    await queue.current;
    const { rules: currentRules, rows: currentRows, saved: done } = latest.current;
    return rulesSig(currentRules) === done.rules && rowsSig(currentRows) === done.rows;
  }

  const title = lang === "ar" ? rules.title_ar.trim() || rules.title_en.trim() || t("tests.untitled") : rules.title_en.trim() || rules.title_ar.trim() || t("tests.untitled");

  async function openReview() {
    setActionError(null);
    // المراجعة تعرض ما حُفظ فعلًا: إن بقي تغيير لم يُحفظ (قيمة غير صالحة أو خطأ) فالحالة أعلى الصفحة تشرح
    const clean = await settled();
    setUnsavedNote(!clean);
    if (clean) setShowReview(true);
  }

  async function publish() {
    setBusy("publish");
    setActionError(null);
    try {
      applyTest(await testApi.publish(id));
      setShowReview(false);
      setNotice(t("builder.published"));
    } catch (caught) {
      setActionError(caught);
    } finally {
      setBusy(null);
    }
  }

  async function archive() {
    setBusy("archive");
    setActionError(null);
    await settled();
    try {
      applyTest(await testApi.archive(id));
      setNotice(t("tests.archived"));
    } catch (caught) {
      setActionError(caught);
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    setBusy("copy");
    setActionError(null);
    await settled();
    try {
      const created = await testApi.copy(id);
      guard.markClean();
      navigate(`/tests/${created.id}`);
    } catch (caught) {
      setActionError(caught);
    } finally {
      setBusy(null);
    }
  }

  function addPicks(picks: QuestionPick[]) {
    setRows((current) => addRows(current, picks).rows);
    setShowPicker(false);
  }

  if (loadError) {
    return (
      <div className="w-full max-w-3xl space-y-3">
        <ErrorBanner error={loadError} fallback={t("builder.loadError")} />
        <button type="button" onClick={() => navigate("/tests")} className={`${BUTTON} text-sky-700`}>
          {t("builder.back")}
        </button>
      </div>
    );
  }
  if (!test) return <Loading className="py-2" />;

  const paceLabel = pace.seconds_per_question === null ? "—" : countLabel(t, lang, "second", pace.seconds_per_question);
  const paceLine = t("builder.pace", { label: paceLabel });
  const missingCount = rows.filter((row) => missingField(row.snapshot)).length;
  const shownDuration = Number.isInteger(duration) && duration > 0 ? duration : test.duration_min;

  return (
    <div className="w-full max-w-6xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {lang === "ar" ? rules.job_role.trim() || rules.job_role_en.trim() || "—" : rules.job_role_en.trim() || rules.job_role.trim() || "—"} ·{" "}
            {countLabel(t, lang, "question", rows.length)} · {countLabel(t, lang, "minute", shownDuration)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[test.status]}>{t(`tests.status_${test.status}`)}</Badge>
          <span role="status" className="text-xs text-slate-500">
            {saveLabel}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            guard.markClean();
            navigate("/tests");
          }}
          className={ACTION_BACK}
        >
          {t("builder.back")}
        </button>
        {can.publish ? (
          <button type="button" disabled={busy !== null} onClick={() => void openReview()} className={PRIMARY}>
            {t("builder.review")}
          </button>
        ) : null}
        {test.status !== "draft" ? (
          <>
            {/* باب الدعوات والروابط يُفتح للاختبار المنشور (US-C9 وUS-C10) */}
            <button type="button" onClick={() => navigate(`/tests/${id}/share`)} className={ACTION_SHARE}>
              {t("share.title")}
            </button>
            <button type="button" disabled={busy !== null} aria-busy={busy === "copy"} onClick={() => void copy()} className={ACTION_COPY}>
              <BusyLabel busy={busy === "copy"} label={t("builder.copy")} busyLabel={t("builder.copyBusy")} />
            </button>
          </>
        ) : null}
        {can.archive ? (
          <button type="button" disabled={busy !== null} aria-busy={busy === "archive"} onClick={() => setConfirmArchive(true)} className={ACTION_ARCHIVE}>
            <BusyLabel busy={busy === "archive"} label={t("tests.archive")} busyLabel={t("builder.archiveBusy")} />
          </button>
        ) : null}
      </div>

      {notice ? <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p> : null}
      {unsavedNote ? <p role="status" className={NOTE}>{t("builder.reviewUnsaved")}</p> : null}
      <ErrorBanner text={saveBanner?.text} />
      {saveError ? (
        <button type="button" onClick={retry} className={`${BUTTON} text-sky-700`}>
          {t("common.retry")}
        </button>
      ) : null}
      <ErrorBanner error={actionError} />
      {test.status === "archived" ? <p className={NOTE}>{t("builder.archived")}</p> : null}
      {lockedRules ? <p className={NOTE}>{t("builder.locked")}</p> : null}

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <h3 className="font-bold">{t("builder.rules")}</h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TEXT_FIELDS.map((field) => (
            <Field
              key={field}
              label={t(RULE_LABELS[field])}
              hint={field.startsWith("title") ? t("builder.hintTitle") : t("builder.hintJobRole") + (field.endsWith("En") ? " " + t("builder.hintOptional") : "")}
              value={rules[field]}
              maxLength={field.startsWith("title") ? 200 : 120}
              dir="auto"
              disabled={fieldDisabled(field)}
              onChange={(event) => setRule(field, event.target.value)}
              onBlur={() => blur(field)}
              error={ruleNote(field)}
            />
          ))}
          <NumberField
            label={t("builder.f_duration")}
            hint={rules.duration_min === DEFAULT_RULES.duration_min ? t("builder.defaultTag") : undefined}
            value={rules.duration_min}
            min={TEST_RULES.duration_min.min}
            max={TEST_RULES.duration_min.max}
            step={1}
            disabled={fieldDisabled("duration_min")}
            onChange={(event) => setRule("duration_min", event.target.value)}
            onBlur={() => blur("duration_min")}
            error={ruleNote("duration_min")}
          />
          <NumberField
            label={t("builder.f_pass")}
            hint={rules.pass_threshold_pct === DEFAULT_RULES.pass_threshold_pct ? t("builder.defaultTag") : undefined}
            value={rules.pass_threshold_pct}
            min={TEST_RULES.pass_threshold_pct.min}
            max={TEST_RULES.pass_threshold_pct.max}
            step={1}
            disabled={fieldDisabled("pass_threshold_pct")}
            onChange={(event) => setRule("pass_threshold_pct", event.target.value)}
            onBlur={() => blur("pass_threshold_pct")}
            error={ruleNote("pass_threshold_pct")}
          />
          <NumberField
            label={t("builder.f_attempts")}
            value={rules.attempts_allowed}
            min={TEST_RULES.attempts_allowed.min}
            max={TEST_RULES.attempts_allowed.max}
            step={1}
            disabled={fieldDisabled("attempts_allowed")}
            onChange={(event) => setRule("attempts_allowed", event.target.value)}
            onBlur={() => blur("attempts_allowed")}
            error={ruleNote("attempts_allowed")}
          />
        </div>
        <label className="flex w-fit items-center gap-2 text-sm">
          <input type="checkbox" checked={rules.shuffle} disabled={fieldDisabled("shuffle")} onChange={(event) => setRule("shuffle", event.target.checked)} />
          {t("builder.f_shuffle")}
        </label>
        <FieldError message={ruleNote("shuffle")} />
        <div className="space-y-1 text-sm">
          <p className="text-slate-600">{paceLine}</p>
          {pace.too_fast ? (
            <p role="status" className="text-amber-700">
              {t("builder.paceFast")}
            </p>
          ) : null}
          {rows.length === 0 ? <p className="text-xs text-slate-500">{t("builder.paceEmpty")}</p> : null}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold">{t("builder.questions")}</h3>
          <p role="status" className="text-sm text-slate-600">
            {t("builder.counter", { count: rows.length, max: MAX_TEST_QUESTIONS })} — {t("builder.total", { label: countLabel(t, lang, "point", total) })}
          </p>
        </div>
        {!can.edit_structure ? (
          <div className={`${NOTE} flex flex-wrap items-center gap-3`}>
            <span className="flex-1">
              {t("builder.frozen")} {t("builder.frozenHint")}
            </span>
            {test.status !== "draft" ? (
              <button type="button" disabled={busy !== null} onClick={() => void copy()} className={ACTION_COPY}>
                <BusyLabel busy={busy === "copy"} label={t("builder.frozenCta")} busyLabel={t("builder.copyBusy")} />
              </button>
            ) : null}
          </div>
        ) : null}
        {can.edit_structure ? (
          <button type="button" disabled={rows.length >= MAX_TEST_QUESTIONS || busy !== null} onClick={() => setShowPicker(true)} className={BUTTON}>
            {t("builder.add")}
          </button>
        ) : null}
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">{t("builder.empty")}</p>
        ) : (
          <ol className="space-y-2">
            {rows.map((row, index) => (
              <li
                key={row.key}
                draggable={can.edit_structure}
                onDragStart={onDragStart(index)}
                onDragOver={onDragOver(index)}
                onDrop={onDrop(index)}
                onDragEnd={onDragEnd}
                className={`flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 ${dropIndex === index && dragFrom.current !== null && dragFrom.current !== index ? "border-sky-600 ring-2 ring-sky-200" : "border-slate-200"}`}
              >
                <span className="cursor-grab select-none text-slate-400" title={t("builder.drag")} aria-hidden="true">
                  ⋮⋮
                </span>
                <span className="text-sm text-slate-400 tabular-nums">{index + 1}</span>
                <p dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap text-sm text-slate-900">
                  {labels.text(row.snapshot) || t("common.notAvailable")}
                </p>
                <Badge tone={row.source === "bank" ? "sky" : "slate"}>{t(row.source === "bank" ? "q.source_bank" : "q.source_company")}</Badge>
                {missingField(row.snapshot) ? (
                  <Badge tone="amber" title={t("q.missingHint")}>
                    {t("q.missing")}
                  </Badge>
                ) : null}
                {can.edit_structure ? (
                  <div>
                    <label className="flex items-center gap-1 text-xs text-slate-500">
                      {t("builder.points")}
                      <input
                        type="number"
                      dir="ltr"
                      step="0.01"
                      inputMode="decimal"
                      aria-label={`${t("builder.points")} ${index + 1}`}
                      value={row.points}
                      aria-invalid={Boolean(rowNote(index))}
                        onChange={(event) => setPoints(index, event.target.value)}
                        onBlur={() => blurRow(index)}
                        disabled={busy !== null}
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200 disabled:opacity-50"
                      />
                    </label>
                    <FieldError message={rowNote(index)} />
                  </div>
                ) : (
                  <span className="text-sm text-slate-600">{countLabel(t, lang, "point", Number(row.points))}</span>
                )}
                <div className="flex flex-nowrap gap-1">
                  <button type="button" onClick={() => setPreview(row)} className="rounded-lg border border-slate-300 px-2 py-1 text-sm hover:bg-slate-50">
                    {t("browse.preview")}
                  </button>
                  {can.edit_structure ? (
                    <>
                      <button type="button" aria-label={t("builder.up")} disabled={index === 0 || busy !== null} onClick={() => move(index, index - 1)} className="rounded-lg border border-slate-300 px-2 py-1 text-sm hover:bg-slate-50 disabled:opacity-40">
                        ↑
                      </button>
                      <button type="button" aria-label={t("builder.down")} disabled={index === rows.length - 1 || busy !== null} onClick={() => move(index, index + 1)} className="…">
                        ↓
                      </button>
                      <button type="button" aria-label={t("builder.remove")} disabled={busy !== null} onClick={() => setRows((current) => current.filter((_, at) => at !== index))} className="… text-red-700">
                        ✕
                      </button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {showPicker ? <QuestionPicker added={addedKeys} remaining={MAX_TEST_QUESTIONS - rows.length} onAdd={addPicks} onClose={() => setShowPicker(false)} /> : null}

      {preview ? (
        <Modal title={t("q.previewCandidate")} onClose={() => setPreview(null)}>
          <QuestionPreview question={preview.snapshot} mode="candidate" previewLang={previewLang} onPreviewLang={setPreviewLang} />
        </Modal>
      ) : null}

      {showReview ? (
        <Modal title={t("builder.reviewTitle")} onClose={() => setShowReview(false)} wide>
          <div className="space-y-4">
            <p className="text-sm text-slate-600">{t("builder.reviewNote")}</p>
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              {TEXT_FIELDS.map((field) => (
                <div key={field}>
                  <dt className="text-xs text-slate-500">{t(RULE_LABELS[field])}</dt>
                  <dd>{rules[field].trim() || "—"}</dd>
                </div>
              ))}
              <div>
                <dt className="text-xs text-slate-500">{t("builder.f_duration")}</dt>
                <dd>{countLabel(t, lang, "minute", test.duration_min)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">{t("builder.f_pass")}</dt>
                <dd>{rules.pass_threshold_pct}%</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">{t("tests.attempts")}</dt>
                <dd>{countLabel(t, lang, "attempt", Number(rules.attempts_allowed))}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">{t("builder.f_shuffle")}</dt>
                <dd>{t(rules.shuffle ? "tests.on" : "tests.off")}</dd>
              </div>
            </dl>
            <p className="text-sm text-slate-600">{paceLine}</p>
            {pace.too_fast ? <p className="text-sm text-amber-700">{t("builder.paceFast")}</p> : null}
            <p className="text-sm text-slate-600">
              {t("tests.sections")}: {sections.map((item) => `${labels.section(item.section)} (${item.count})`).join(lang === "ar" ? "، " : ", ") || "—"}
            </p>
            {missingCount > 0 ? <p className="text-sm text-amber-700">{t("builder.reviewMissing", { label: countLabel(t, lang, "question", missingCount) })}</p> : null}
            <ol className="max-h-72 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-3 text-sm">
              {rows.map((row, index) => (
                <li key={row.key} className="flex flex-wrap items-start gap-2">
                  <span className="text-slate-400 tabular-nums">{index + 1}.</span>
                  <span dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap text-start">
                    {labels.text(row.snapshot) || t("common.notAvailable")}
                  </span>
                  {missingField(row.snapshot) ? <Badge tone="amber">{t("q.missing")}</Badge> : null}
                  <span className="text-slate-500">{countLabel(t, lang, "point", parsePoints(row.points) ?? 0)}</span>
                </li>
              ))}
            </ol>
            <ErrorBanner error={actionError} />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setShowReview(false)} className={BUTTON}>
                {t("common.cancel")}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => void publish()} className={PRIMARY}>
                {t("builder.publish")}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {confirmArchive ? (
        <ConfirmDialog
          body={t("tests.confirmArchive", { title })}
          confirmLabel={t("tests.archive")}
          busy={busy === "archive"}
          onConfirm={() => {
            setConfirmArchive(false);
            void archive();
          }}
          onClose={() => setConfirmArchive(false)}
        />
      ) : null}
      <DirtyGuardDialog guard={guard} />
    </div>
  );
}
