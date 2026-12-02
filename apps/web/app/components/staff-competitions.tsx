"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, gradeAvailable, json, type Grade, type Language, type Translate } from "../api";
import { displayDate, statusText, type StaffCompetition } from "../competition";
import { CompetitionEditor } from "./competition-editor";
import { DeleteConfirmation } from "./delete-confirmation";
import { AdminLeaderboard } from "./leaderboard";
import { CompetitionMonitor } from "./competition-monitor";
import { Icon } from "./ui-icon";

type Action = "activate" | "close" | "reopen" | "publish" | "archive";

export function StaffCompetitions({ admin, language, t, groupArchived, rosterKey }: { admin: boolean; language: Language; t: Translate; groupArchived: boolean; rosterKey?: string }) {
  const [competitions, setCompetitions] = useState<StaffCompetition[] | null>(null);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [detail, setDetail] = useState<StaffCompetition | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [shareStatus, setShareStatus] = useState<"copied" | "failed" | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [rows, gradeRows] = await Promise.all([
        api<StaffCompetition[]>("/admin/competitions"),
        api<Grade[]>("/admin/grades"),
      ]);
      setCompetitions(rows);
      setGrades(gradeRows);
    } catch (error) {
      setError(error);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function open(id: string) {
    setError(null);
    setBusy(true);
    try {
      setDetail(await api<StaffCompetition>(`/admin/competitions/${id}`));
      setShowLeaderboard(false);
      setDeleted(false);
      setShareStatus(null);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  async function edit() {
    setError(null);
    if (!detail) {
      setEditing(true);
      return;
    }
    setBusy(true);
    try {
      setDetail(await api<StaffCompetition>(`/admin/competitions/${detail.id}`));
      setEditing(true);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  function entryLink(quiz: StaffCompetition) {
    return `/competitions/${quiz.id}` + (!quiz.guestEntry && rosterKey ? "?invite=" + rosterKey : "");
  }

  async function copyCompetitionLink(quiz: StaffCompetition) {
    try {
      await navigator.clipboard.writeText(new URL(entryLink(quiz), window.location.origin).href);
      setShareStatus("copied");
    } catch {
      setShareStatus("failed");
    }
  }

  async function runAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !action) return;
    setActionError("");
    let payload;
    if (action === "reopen") {
      const form = new FormData(event.currentTarget);
      const deadline = new Date(String(form.get("closesAt") ?? ""));
      const reason = String(form.get("reason") ?? "").trim();
      if (!reason || !Number.isFinite(deadline.getTime()) || deadline.getTime() <= Date.now()) {
        setActionError(t("Enter a future closing time and a reason.", "أدخل وقت إغلاق في المستقبل وسبب إعادة الفتح."));
        return;
      }
      payload = { closesAt: deadline.toISOString(), reason };
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/competitions/${detail.id}/${action}`, json("POST", payload));
      setDetail(await api<StaffCompetition>(`/admin/competitions/${detail.id}`));
      setAction(null);
      await load();
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  const actionText: Record<Action, string> = {
    activate: t("Activate quiz", "تفعيل المسابقة"),
    close: t("Close quiz", "إغلاق المسابقة"),
    reopen: t("Reopen quiz", "إعادة فتح المسابقة"),
    publish: t("Publish results", "نشر النتائج"),
    archive: t("Archive quiz", "أرشفة المسابقة"),
  };
  const actionHelp: Record<Action, string> = {
    activate: t("Participants can start when the quiz opens. The question set locks after the first attempt starts.", "يمكن للطلاب البدء عند فتح المسابقة. تُقفل مجموعة الأسئلة بعد بدء أول محاولة."),
    close: t("Closing ends access and finalizes any outstanding attempts.", "يُنهي الإغلاق الوصول إلى المسابقة ويُتم المحاولات الجارية."),
    reopen: t("Participants who never started can join. For participants who already tried, authorize a replacement from their attempt review.", "يمكن للطلاب الذين لم يبدأوا المشاركة. ولمن سبق له المحاولة، يمكنك السماح بمحاولة بديلة من شاشة مراجعة المحاولة."),
    publish: t("Participants and assigned servants will be able to view their results.", "سيتمكن المشاركون والمنظّمون المعيّنون من الاطلاع على نتائجهم."),
    archive: t("Archiving takes the quiz off the available list. Participants who attempted it can still see its published results.", "تزيل الأرشفة المسابقة من قائمة المسابقات المتاحة. يمكن لمن شارك الاطلاع على نتائجه المنشورة."),
  };
  const playable = detail?.status === "ACTIVE" || detail?.status === "SCHEDULED" || detail?.status === "OPEN";
  const canManage = admin || detail?.canManage;
  const entryBlocked = groupArchived || grades.some(grade => !gradeAvailable(grade) && detail?.grades.some(link => link.gradeId === grade.id));
  return <section>
    <div className="card-heading"><h1>{t("Quizzes", "المسابقات")}</h1>
      {!detail && !editing && (admin || grades.some(gradeAvailable)) && <button className="button primary" disabled={busy || groupArchived} type="button" onClick={edit}><Icon name="plus" size={17}/>{t("Create quiz", "إنشاء مسابقة")}</button>}
    </div>
    <p className="subtle section-description">{t("Set up quizzes, monitor attempts, and publish results.", "أعد المسابقات وتابع المحاولات وانشر النتائج.")}</p>
    {deleted && <p className="notice success" role="status">{t("Quiz deleted.", "تم حذف المسابقة.")}</p>}
    {canManage && detail && deleting && <DeleteConfirmation title={t("Delete quiz", "حذف المسابقة")} name={detail.title}
      consequence={t("This permanently removes the quiz, all attempts and scores, and its public leaderboards.", "سيتم حذف المسابقة وجميع المحاولات والنتائج ولوحات الترتيب العامة نهائيًا.")}
      path={`/admin/competitions/${detail.id}`} t={t} onCancel={() => setDeleting(false)} onDeleted={() => {
        setCompetitions(rows => rows?.filter(row => row.id !== detail.id) ?? null);
        setDeleting(false); setDetail(null); setAction(null); setShowLeaderboard(false); setDeleted(true);
      }}/>}
    {error ? <p role="alert" className="notice error">{errorText(error, t)}{" "}{!competitions && <button className="link-button" type="button" onClick={load}>{t("Try again", "حاول مجددًا")}</button>}</p> : null}
    {editing ? <CompetitionEditor competition={detail} grades={grades} allowGuests={admin} t={t} onCancel={() => setEditing(false)} onSave={(saved) => {
      setEditing(false); void open(saved.id); void load();
    }}/> : detail ? <>
      <button className="link-button" type="button" disabled={busy} onClick={() => { setDetail(null); setAction(null); setError(null); void load(); }}>{t("All quizzes", "كل المسابقات")}</button>
      <article className="panel competition-card">
        <div className="card-heading"><h2 dir="auto">{detail.title}</h2><span className="status" data-status={detail.status}>{statusText(detail.status, t)}</span></div>
        {detail.description && <p className="preserve-lines" dir="auto">{detail.description}</p>}
        {detail.instructions && <p className="preserve-lines subtle" dir="auto">{detail.instructions}</p>}
        <p className="competition-facts"><span><Icon name="calendar" size={17}/><bdi>{displayDate(detail.opensAt, language)} – {displayDate(detail.closesAt, language)}</bdi></span><span><Icon name="clock" size={17}/>{detail.timerEnabled === false ? t("Until closing", "حتى الإغلاق") : t(`${detail.durationMinutes} min`, `${detail.durationMinutes} دقيقة`)}</span></p>
        {detail.status !== "DRAFT" && <div className="record-actions">
          <button className="button" type="button" onClick={() => copyCompetitionLink(detail)}>{t("Copy quiz link", "نسخ رابط المسابقة")}</button>
          <Link className="link-button" href={entryLink(detail)} prefetch={false}>{t("Participant quiz link", "رابط المسابقة للطلاب")}</Link>
          {shareStatus && <span className="note" role="status">{shareStatus === "copied" ? t("Link copied.", "تم نسخ الرابط.") : t("Copy the address from the participant quiz link.", "انسخ العنوان من رابط المسابقة للطلاب.")}</span>}
        </div>}
        {canManage && <div className="record-actions">
          <button className="button" type="button" disabled={busy} onClick={edit}>{t("Edit quiz", "تعديل المسابقة")}</button>
          {detail.status === "DRAFT" && <button className="button primary" type="button" disabled={busy || entryBlocked} onClick={() => setAction("activate")}>{actionText.activate}</button>}
          {playable && <button className="button" type="button" disabled={busy} onClick={() => setAction("close")}>{actionText.close}</button>}
          {detail.status === "CLOSED" && <button className="button" type="button" disabled={busy || entryBlocked} aria-expanded={action === "reopen"} onClick={() => { setActionError(""); setAction("reopen"); }}>{actionText.reopen}</button>}
          {(detail.status === "CLOSED" || detail.status === "ARCHIVED") && !detail.publishedAt && <button className="button primary" type="button" disabled={busy} onClick={() => setAction("publish")}>{actionText.publish}</button>}
          {detail.status === "CLOSED" && <button className="button" type="button" disabled={busy} onClick={() => setAction("archive")}>{actionText.archive}</button>}
          <button className="button danger" type="button" disabled={busy} onClick={() => setDeleting(true)}>{t("Delete quiz", "حذف المسابقة")}</button>
          {detail.publishedAt && <span className="status" data-status="ACTIVE">{t("Published", "منشورة")}</span>}
        </div>}
        {canManage && entryBlocked && (detail.status === "DRAFT" || detail.status === "CLOSED") && <p className="note">
          {t("Restore the group and any archived eligible cohorts to open this quiz.", "استعد المجموعة والمجموعات المؤهلة المؤرشفة لفتح هذه المسابقة.")}
        </p>}
        {!canManage && <p className="note">{t("Managing this quiz requires access to every eligible cohort.", "تتطلّب إدارة هذه المسابقة صلاحية الوصول إلى جميع المجموعات المؤهلة.")}</p>}
        {action && <form className="submit-confirm form-stack" onSubmit={runAction} key={action}>
          <p>{actionHelp[action]}</p>
          {action === "reopen" && <>
            <label>{t("New closing time (local time)", "وقت الإغلاق الجديد (بالتوقيت المحلي)")}
              <input name="closesAt" type="datetime-local" required disabled={busy}/>
            </label>
            <label>{t("Reason", "السبب")}
              <textarea name="reason" rows={3} maxLength={500} required disabled={busy} dir="auto"/>
            </label>
            {actionError && <p role="alert" className="notice error">{actionError}</p>}
          </>}
          <div className="record-actions">
            <button className="button primary" type="submit" disabled={busy}>{busy ? t("Please wait…", "يرجى الانتظار…") : action === "reopen" ? t("Confirm reopening", "تأكيد إعادة الفتح") : t("Confirm", "تأكيد")}</button>
            <button className="button" type="button" disabled={busy} onClick={() => setAction(null)}>{t("Cancel", "إلغاء")}</button>
          </div>
        </form>}
      </article>
      {(canManage || detail.status !== "DRAFT") && <>
        {canManage && <nav className="record-actions" aria-label={t("Quiz dashboard", "لوحة المسابقة")}>
          {detail.status !== "DRAFT" && <button className="button" type="button" aria-pressed={!showLeaderboard} onClick={() => setShowLeaderboard(false)}>{t("Monitoring and results", "المتابعة والنتائج")}</button>}
          <button className="button" type="button" aria-pressed={showLeaderboard} onClick={() => setShowLeaderboard(true)}>{t("Leaderboards", "لوحات الترتيب")}</button>
        </nav>}
        {canManage && showLeaderboard ? <AdminLeaderboard key={detail.id} id={detail.id} t={t}/> :
          <>{detail.status !== "DRAFT" && <CompetitionMonitor key={`${detail.id}:${detail.status}`} competition={detail} grades={grades} admin={admin} language={language} t={t}/>}</>}
      </>}
    </> : competitions === null ? !error && <p role="status">{t("Loading quizzes…", "جارٍ تحميل المسابقات…")}</p>
    : competitions.length ? <div className="competition-list">{competitions.map((item) => <article className="panel competition-card" key={item.id}>
      <div className="card-heading"><h2 dir="auto">{item.title}</h2><span className="status" data-status={item.status}>{statusText(item.status, t)}</span></div>
      <p className="subtle"><bdi>{displayDate(item.opensAt, language)} – {displayDate(item.closesAt, language)}</bdi></p>
      <div><button type="button" className="button" disabled={busy} onClick={() => open(item.id)}>{t("Open quiz", "عرض المسابقة")}<span className="directional"><Icon name="arrow" size={17}/></span></button></div>
    </article>)}</div> : <p className="panel subtle">{t("There are no quizzes to show yet.", "لا توجد مسابقات لعرضها بعد.")}</p>}
  </section>;
}
