"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorText, gradeAvailable, json, type Grade, type Language, type Translate } from "../api";
import { displayDate } from "../competition";
import { RecordLifecycle } from "./record-lifecycle";

type Role = "SUPER_ADMIN" | "SERVANT";
type Member = { role: Role; staff: { id: string; fullName: string; username: string; grades: { gradeId: string }[] } };

export function Administration({ t, language, currentStaffId, groupArchived }: {
  t: Translate; language: Language; currentStaffId: string; groupArchived: boolean;
}) {
  const [grades, setGrades] = useState<Grade[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [gradeId, setGradeId] = useState("");
  const [memberId, setMemberId] = useState("");
  const [error, setError] = useState<unknown>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [invite, setInvite] = useState<{ token: string; expiresAt: string } | null>(null);
  const refresh = useCallback(async () => {
    const [cohorts, people] = await Promise.all([api<Grade[]>("/admin/grades"), api<Member[]>("/admin/members")]);
    setGrades(cohorts);
    setMembers(people);
  }, []);
  useEffect(() => { void refresh().catch(setError); }, [refresh]);
  const grade = grades.find(row => row.id === gradeId);
  const member = members.find(item => item.staff.id === memberId);
  const inviteLink = invite ? new URL("/staff?setup=" + invite.token, window.location.origin).href : "";

  async function update(operation: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setStatus("");
    try {
      await operation();
      await refresh();
      setStatus(t("Changes saved.", "تم حفظ التغييرات."));
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }

  function saveCohort(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    const form = event.currentTarget;
    void update(async () => {
      await api("/admin/grades" + (gradeId ? "/" + gradeId : ""), json(gradeId ? "PATCH" : "POST", { name }));
      form.reset();
      setGradeId("");
    });
  }

  function saveMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const role = form.get("role");
    const gradeIds = form.getAll("gradeIds");
    setInvite(null);
    void update(async () => {
      if (memberId) await api("/admin/members/" + memberId, json("PATCH", { role, gradeIds }));
      else {
        setInvite(await api("/admin/members/invite", json("POST", {
          role, gradeIds, email: form.get("email"), displayName: form.get("displayName"),
        })));
      }
    });
  }

  return <section className="form-stack">
    <h1>{t("People and cohorts", "الأشخاص والمجموعات")}</h1>
    {error ? <p className="notice error" role="alert">{errorText(error, t)}</p> : null}
    {status && <p className="notice success" role="status">{status}</p>}
    <div className="panel form-stack">
      <h2>{t("Cohorts", "المجموعات")}</h2>
      <form className="form-stack" onSubmit={saveCohort}>
        <label>{t("Cohort to manage", "المجموعة المطلوب إدارتها")}<select disabled={busy} value={gradeId} onChange={e => setGradeId(e.target.value)}>
          <option value="">{t("New cohort", "مجموعة جديدة")}</option>
          {grades.map(row => <option key={row.id} value={row.id}>{row.name}{row.archivedAt ? t(" (archived)", " (مؤرشفة)") : ""}</option>)}
        </select></label>
        <label>{t("Cohort name", "اسم المجموعة")}<input key={gradeId} name="name" required maxLength={150} defaultValue={grade?.name}/></label>
        <div><button className="button primary" disabled={busy || (groupArchived && !grade)}>{t("Save cohort", "احفظ المجموعة")}</button></div>
      </form>
      {grade && <RecordLifecycle key={grade.id} record={grade} path={`/admin/grades/${grade.id}`} kind="grade" t={t} disabled={busy}
        onChange={action => { if (action === "delete") setGradeId(""); void refresh().catch(setError); }}/>}
    </div>
    <div className="panel form-stack">
      <h2>{t("Workspace members", "أعضاء مساحة العمل")}</h2>
      <label>{t("Member to manage", "العضو المطلوب إدارته")}<select value={memberId} disabled={busy} onChange={event => {
        setMemberId(event.target.value); setInvite(null); setRemoving(false);
      }}>
        <option value="">{t("Invite a member", "ادعُ عضوًا")}</option>
        {members.filter(row => row.staff.id !== currentStaffId).map(row => <option key={row.staff.id} value={row.staff.id}>{row.staff.fullName} ({row.staff.username})</option>)}
      </select></label>
      <form className="form-stack" key={memberId} onSubmit={saveMember}>
        {!member && <>
          <label>{t("Name", "الاسم")}<input name="displayName" dir="auto" required maxLength={150}/></label>
          <label>{t("Email address", "البريد الإلكتروني")}<input name="email" type="email" required/></label>
        </>}
        <label>{t("Role", "الدور")}<select name="role" defaultValue={member?.role ?? "SERVANT"}>
          <option value="SERVANT">{t("Organizer", "منظّم")}</option>
          <option value="SUPER_ADMIN">{t("Workspace owner", "مالك مساحة العمل")}</option>
        </select></label>
        <fieldset className="form-stack">
          <legend>{t("Assigned cohorts for organizers", "المجموعات المسندة للمنظّمين")}</legend>
          {grades.filter(gradeAvailable).map(row => <label className="field-check" key={row.id}>
            <input type="checkbox" name="gradeIds" value={row.id} defaultChecked={member?.staff.grades.some(grade => grade.gradeId === row.id)}/>{row.name}
          </label>)}
        </fieldset>
        <div className="record-actions">
          <button className="button primary" disabled={busy || (!member && groupArchived)}>{member ? t("Save access", "احفظ الصلاحيات") : t("Create invitation", "أنشئ دعوة")}</button>
          {member && <button className="button danger" type="button" disabled={busy} onClick={() => setRemoving(true)}>{t("Remove access", "أزل الصلاحيات")}</button>}
        </div>
      </form>
      {removing && member && <div className="submit-confirm">
        <p>{t("Remove workspace access for", "هل تريد إزالة صلاحيات")} <bdi>{member.staff.fullName}</bdi>?</p>
        <div className="record-actions">
          <button className="button danger" type="button" disabled={busy} onClick={() => update(async () => {
            await api("/admin/members/" + member.staff.id, json("DELETE"));
            setRemoving(false); setMemberId("");
          })}>{t("Confirm removal", "أكّد الإزالة")}</button>
          <button className="button" type="button" onClick={() => setRemoving(false)}>{t("Cancel", "إلغاء")}</button>
        </div>
      </div>}
      {invite && <div className="submit-confirm">
        <label>{t("Invitation link", "رابط الدعوة")}<input dir="ltr" readOnly value={inviteLink}/></label>
        <p className="note">{t("Expires", "تنتهي في")} <bdi>{displayDate(invite.expiresAt, language)}</bdi></p>
        <div><button type="button" className="button" onClick={() => navigator.clipboard.writeText(inviteLink).then(() => {
          setStatus(t("Invitation link copied.", "تم نسخ رابط الدعوة."));
        }).catch(setError)}>{t("Copy invitation", "انسخ الدعوة")}</button></div>
      </div>}
    </div>
  </section>;
}
