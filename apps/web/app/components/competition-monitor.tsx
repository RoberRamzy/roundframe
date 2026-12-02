"use client";

import { Fragment, useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { api, apiResponse, errorText, json, type Grade, type Language, type Translate } from "../api";
import { displayDate, statusText, type StaffCompetition } from "../competition";
import { Icon } from "./ui-icon";

type StudentRow = { studentId: string; displayLabel: string; gradeId: string; attemptId: string | null; status: string; score: number | null; maxScore: number | null; rank?: number | null; leaderboardExcluded: boolean };
type Monitoring = { counts: { notStarted: number; inProgress: number; completed: number; timedOut: number }; students: StudentRow[] };
type AuditEvent = { id?: string; eventType: string; createdAt: string; metadataJson?: { reason?: string } };
type AttemptReview = {
  id: string; status: string; canReplace?: boolean; leaderboardExcluded: boolean; startedAt: string | null; expiresAt: string | null;
  finishedAt: string | null; submittedAt: string | null; auditEvents?: AuditEvent[]; events?: AuditEvent[];
};
type View = "monitoring" | "results";
type ReviewAction = "flag" | "authorize-replacement" | "exclude" | "restore";

export function CompetitionMonitor({ competition, grades, admin, language, t }: {
  competition: StaffCompetition; grades: Grade[]; admin: boolean; language: Language; t: Translate;
}) {
  const [view, setView] = useState<View>("monitoring");
  const [rows, setRows] = useState<StudentRow[] | null>(null);
  const [counts, setCounts] = useState<Monitoring["counts"] | null>(null);
  const [gradeId, setGradeId] = useState("");
  const reviewId = useId();
  const [reviewStudent, setReviewStudent] = useState<StudentRow | null>(null);
  const [review, setReview] = useState<AttemptReview | null>(null);
  const [reviewError, setReviewError] = useState<unknown>(null);
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (mode: View, signal?: AbortSignal) => {
    const path = `/admin/competitions/${competition.id}/${mode}`;
    setError(null);
    try {
      if (mode === "monitoring") {
        const next = await api<Monitoring>(path, { signal });
        setRows(next.students);
        setCounts(next.counts);
      } else {
        const next = await api<StudentRow[] | { students: StudentRow[] }>(path, { signal });
        setRows(Array.isArray(next) ? next : next.students);
        setCounts(null);
      }
    } catch (error) {
      if (!signal?.aborted) setError(error);
    }
  }, [competition.id]);

  useEffect(() => {
    const controller = new AbortController();
    void load(view, controller.signal);
    return () => controller.abort();
  }, [view, load]);

  useEffect(() => {
    if (saved && !busy) document.getElementById(`${reviewId}-trigger-${saved}`)?.focus();
  }, [saved, busy, reviewId]);

  function closeReview(restoreFocus = true) {
    if (restoreFocus && reviewStudent) document.getElementById(`${reviewId}-trigger-${reviewStudent.studentId}`)?.focus();
    setReviewStudent(null);
    setReview(null);
    setReviewError(null);
    setAction(null);
  }

  async function inspect(student: StudentRow) {
    if (!student.attemptId) return;
    if (reviewStudent?.studentId === student.studentId) {
      closeReview();
      return;
    }
    setReviewStudent(student);
    setReview(null);
    setReviewError(null);
    setBusy(true);
    setAction(null);
    setSaved(null);
    setError(null);
    try {
      const attempt = await api<AttemptReview>(`/admin/attempts/${student.attemptId}`);
      setReview(attempt);
    } catch (error) {
      setReviewError(error);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!review || !reviewStudent || !action) return;
    const reason = String(new FormData(event.currentTarget).get("reason")).trim();
    if (!reason) {
      const field = event.currentTarget.elements.namedItem("reason") as HTMLTextAreaElement;
      field.setCustomValidity(t("Enter a reason.", "أدخل السبب."));
      field.reportValidity();
      return;
    }
    setReviewError(null);
    setBusy(true);
    try {
      const path = `/admin/attempts/${review.id}`;
      if (action === "exclude" || action === "restore") {
        await api(`${path}/leaderboard-exclusion`, json("PUT", { excluded: action === "exclude", reason }));
      } else {
        await api(`${path}/${action}`, json("POST", { reason }));
      }
      setSaved(reviewStudent.studentId);
      setAction(null);
      await load(view);
      setReviewStudent(null);
      setReview(null);
    } catch (error) {
      setReviewError(error);
    } finally {
      setBusy(false);
    }
  }

  async function download(format: "csv" | "xlsx") {
    setBusy(true);
    setError(null);
    try {
      const response = await apiResponse(`/admin/competitions/${competition.id}/results/export?format=${format}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `competition-results.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  const events = review?.auditEvents ?? review?.events ?? [];
  const canSetExclusion = review?.status === "SUBMITTED" || review?.status === "TIMED_OUT";
  const exclusionLabel = t("Excluded from quiz leaderboard", "مستبعد من لوحة ترتيب المسابقة");
  const reviewActionText: Record<ReviewAction, string> = {
    flag: t("Save flag", "حفظ التنبيه"),
    "authorize-replacement": t("Confirm replacement", "تأكيد المحاولة البديلة"),
    exclude: t("Remove from quiz leaderboard", "إزالة من لوحة ترتيب المسابقة"),
    restore: t("Restore to quiz leaderboard", "إعادة إلى لوحة ترتيب المسابقة"),
  };
  const visible = (rows ?? []).filter((student) => !gradeId || student.gradeId === gradeId);
  const summary = counts ? [
    [t("Not started", "لم تبدأ"), counts.notStarted],
    [t("In progress", "قيد التنفيذ"), counts.inProgress],
    [t("Completed", "اكتملت"), counts.completed],
    [t("Timed out", "انتهى الوقت"), counts.timedOut],
  ] as const : [];
  const reviewPanel = reviewStudent && <div className="attempt-review form-stack" id={reviewId}
        role="region" aria-labelledby={`${reviewId}-heading`}>
      <h3 id={`${reviewId}-heading`}><bdi>{reviewStudent.displayLabel}</bdi></h3>
      {reviewError ? <p className="notice error" role="alert">{errorText(reviewError, t)}</p> : null}
      {!review && !reviewError && <p role="status">{t("Loading attempt…", "جارٍ تحميل المحاولة…")}</p>}
      {review && <>
        <p>{statusText(review.status, t)}</p>
        {review.leaderboardExcluded && <p className="note">{exclusionLabel}</p>}
        <dl className="review-dates">
          <div><dt>{t("Started", "بدأت")}</dt><dd>{displayDate(review.startedAt, language)}</dd></div>
          <div><dt>{t("Deadline", "وقت الانتهاء")}</dt><dd>{displayDate(review.expiresAt, language)}</dd></div>
          <div><dt>{t("Finished", "اكتملت")}</dt><dd>{displayDate(review.finishedAt ?? review.submittedAt, language)}</dd></div>
        </dl>
        <h4>{t("Audit events", "سجل الأحداث")}</h4>
        {events.length ? <ul className="audit-events">{events.map((event, index) => <li key={event.id ?? index}>
          <bdi>{event.eventType}</bdi> · <bdi>{displayDate(event.createdAt, language)}</bdi>
          {event.metadataJson?.reason && <p className="note" dir="auto">{event.metadataJson.reason}</p>}
        </li>)}</ul> : <p className="note">{t("No audit events to display.", "لا توجد أحداث لعرضها.")}</p>}
        {action && <form className="form-stack" onSubmit={save}>
          {action === "exclude" && <p className="note">{t(
            "This removes the score from every view of this competition’s leaderboard. The student keeps their score and their points in the across-competition leaderboard.",
            "تُزال النتيجة من جميع لوحات ترتيب هذه المسابقة. يحتفظ الطالب بنتيجته وبنقاطه في لوحة الترتيب العامة.",
          )}</p>}
          {action === "restore" && <p className="note">{t("The score will appear again in this quiz’s leaderboard.", "ستظهر النتيجة مرة أخرى في لوحة ترتيب هذه المسابقة.")}</p>}
          <label>{t("Reason", "السبب")}<textarea name="reason" required onInput={event => event.currentTarget.setCustomValidity("")} maxLength={500} rows={3} dir="auto" disabled={busy}/></label>
          <div className="record-actions">
            <button className="button primary" disabled={busy}>{reviewActionText[action]}</button>
            <button className="button" type="button" disabled={busy} onClick={() => setAction(null)}>{t("Cancel", "إلغاء")}</button>
          </div>
        </form>}
        {!action && <div className="record-actions">
          <button className="button" type="button" disabled={busy} onClick={() => setAction("flag")}>{t("Flag attempt", "وضع تنبيه على المحاولة")}</button>
          {review.canReplace && <button className="button" type="button" disabled={busy} onClick={() => setAction("authorize-replacement")}>{t("Authorize replacement", "السماح بمحاولة بديلة")}</button>}
          {canSetExclusion && (review.leaderboardExcluded
            ? <button className="button" type="button" disabled={busy} onClick={() => setAction("restore")}>{reviewActionText.restore}</button>
            : <button className="button" type="button" disabled={busy} onClick={() => setAction("exclude")}>{reviewActionText.exclude}</button>)}
          <button className="button" type="button" disabled={busy} onClick={() => closeReview()}>{t("Close review", "إغلاق المراجعة")}</button>
        </div>}
      </>}
    </div>;
  return <section className="monitor-section">
    <div className="record-actions">
      {(["monitoring", "results"] as const).map((value) => <button type="button" className={view === value ? "button primary" : "button"} aria-pressed={view === value} key={value} disabled={busy || (value === "results" && !admin && !competition.publishedAt)} onClick={() => {
        if (value !== view) {
          setRows(null);
          setCounts(null);
          closeReview(false);
          setSaved(null);
          setView(value);
        }
      }}>{value === "monitoring" ? t("Participation", "المشاركة") : t("Results", "النتائج")}</button>)}
      <button type="button" className="button" disabled={busy} onClick={() => load(view)}>{t("Refresh", "تحديث")}</button>
    </div>
    {view === "results" && <>
      <p className="note">{competition.publishedAt ? t("Published results", "النتائج المنشورة") : t("Preview. Participants can see results after publication.", "معاينة. يستطيع المشاركون رؤية النتائج بعد النشر.")}</p>
      <div className="record-actions">
        {(["csv", "xlsx"] as const).map((format) => <button className="button" type="button" disabled={busy} key={format} onClick={() => download(format)}><Icon name="download" size={17}/>{t("Export", "تصدير")} {format.toUpperCase()}</button>)}
      </div>
    </>}
    {error ? <p className="notice error" role="alert">{errorText(error, t)}</p> : null}
    {counts && <dl className="participation-summary">{summary.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>}
    {rows === null ? !error && <p role="status">{t("Loading quiz records…", "جارٍ تحميل سجلات المسابقة…")}</p> : <>
      <label>{t("Cohort", "المجموعة")}<select value={gradeId} disabled={busy} onChange={(event) => { setGradeId(event.target.value); closeReview(false); setSaved(null); }}>
        <option value="">{t("All visible cohorts", "كل المجموعات المتاحة")}</option>
        {grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
      </select></label>
      {visible.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label={t("Quiz participants", "طلاب المسابقة")}>
        <table className="roster-table data-table"><thead><tr>
          <th scope="col">{t("Participant", "المشارك")}</th><th scope="col">{t("Cohort", "المجموعة")}</th><th scope="col">{t("Status", "الحالة")}</th>
          {(view === "results" || admin) && <th scope="col">{t("Score", "الدرجة")}</th>}{view === "results" && <th scope="col">{t("Rank", "الترتيب")}</th>}
          <th scope="col">{t("Attempt", "المحاولة")}</th>
        </tr></thead><tbody>
          {visible.map((row) => {
            const expanded = reviewStudent?.studentId === row.studentId;
            return <Fragment key={row.studentId}><tr className={expanded ? "student-row-expanded" : undefined}>
            <td><bdi>{row.displayLabel}</bdi>
              {saved === row.studentId && <span className="student-row-saved note" role="status">{t("Attempt action recorded.", "تم تسجيل الإجراء على المحاولة.")}</span>}
            </td><td>{grades.find(({ id }) => id === row.gradeId)?.name ?? "—"}</td>
            <td>{statusText(row.status, t)}{row.leaderboardExcluded && <div className="note">{exclusionLabel}</div>}</td>
            {(view === "results" || admin) && <td>{row.score === null || row.score === undefined ? "—" : <bdi>{row.score} / {row.maxScore}</bdi>}</td>}
            {view === "results" && <td>{row.rank ?? "—"}</td>}
            <td>{row.attemptId && <button className="link-button" type="button"
              id={`${reviewId}-trigger-${row.studentId}`} aria-expanded={expanded}
              aria-controls={expanded ? reviewId : undefined} disabled={busy} onClick={() => inspect(row)}>{t("Review", "مراجعة")}</button>}</td>
            </tr>
            {expanded && <tr className="attempt-review-row">
              <td colSpan={4 + Number(view === "results" || admin) + Number(view === "results")}>{reviewPanel}</td>
            </tr>}
            </Fragment>;
          })}
        </tbody></table>
      </div> : <p className="panel subtle">{t("There are no records for this selection.", "لا توجد سجلات لهذا الاختيار.")}</p>}
    </>}

  </section>;
}
