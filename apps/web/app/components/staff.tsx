"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText, groupHome, json, type CompetitionGroup, type Language, type Principal, type Season, type Translate } from "../api";
import { Icon } from "./ui-icon";
import { SeasonPicker } from "./seasons";
import { Roster } from "./roster";
import { Administration } from "./administration";
import { StaffCompetitions } from "./staff-competitions";
import { AdminOverallLeaderboard } from "./leaderboard";


type Section = "roster" | "administration" | "competitions" | "standings" | "groups";

export function Staff({ principal, groupId, language, season, onSeasonChange }: {
  principal: Principal; groupId: string; language: Language; season: Season; onSeasonChange: (season: Season) => void;
}) {
  const [section, setSection] = useState<Section>("roster");
  const admin = principal.role === "SUPER_ADMIN";
  const [groups, setGroups] = useState<CompetitionGroup[]>([]);
  const [groupsError, setGroupsError] = useState<unknown>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<CompetitionGroup[]>("/admin/groups", { signal: controller.signal }).then(setGroups).catch(error => {
      if (!controller.signal.aborted) setGroupsError(error);
    });
    return () => controller.abort();
  }, []);
  const t: Translate = (en, ar) => language === "ar" ? ar : en;
  const currentGroup = groups.find(group => group.id === groupId);
  return <main id="main-content" className="workspace">
    <aside className="workspace-sidebar">
      <div className="workspace-identity">
          <span className="identity-icon"><Icon name="users" size={22}/></span>
        <div><bdi>{principal.displayName}</bdi><small>{admin ? t("Workspace owner", "مالك مساحة العمل") : t("Organizer", "منظّم")}</small></div>
      </div>
      {groups.length > 0 && <label className="workspace-group">
        {t("Current workspace", "مساحة العمل الحالية")}
        <select value={groupId} onChange={event => window.location.assign(`/staff?group=${event.target.value}`)}>
          {!groups.some(group => group.id === groupId) && <option value={groupId}>{t("Group unavailable", "المجموعة غير متاحة")}</option>}
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}{group.archivedAt ? t(" (archived)", " (مؤرشفة)") : ""}</option>)}
        </select>
      </label>}
      <nav aria-label={t("Staff workspace", "لوحة المنظّمون")}>
        <button type="button" aria-current={section === "roster" ? "page" : undefined} onClick={() => setSection("roster")}><Icon name="users" size={19}/>{t("Participant roster", "قائمة المشاركين")}</button>
        <button type="button" aria-current={section === "competitions" ? "page" : undefined} onClick={() => setSection("competitions")}><Icon name="calendar" size={19}/>{t("Quizzes", "المسابقات")}</button>
        <button type="button" aria-current={section === "standings" ? "page" : undefined} onClick={() => setSection("standings")}><Icon name="star" size={19}/>{t("Overall leaderboard", "لوحة الترتيب العامة")}</button>
        {admin && <button type="button" aria-current={section === "administration" ? "page" : undefined} onClick={() => setSection("administration")}><Icon name="users" size={19}/>{t("People and cohorts", "الأشخاص والمجموعات")}</button>}
        {admin && <button type="button" aria-current={section === "groups" ? "page" : undefined} onClick={() => setSection("groups")}><Icon name="users" size={19}/>{t("Workspace", "مساحة العمل")}</button>}
      </nav>
    </aside>
    <div className="workspace-main">
      {section === "competitions" ? <StaffCompetitions admin={admin} language={language} t={t} groupArchived={!!currentGroup?.archivedAt} rosterKey={currentGroup?.rosterKey} />
        : section === "standings" ? <AdminOverallLeaderboard t={t} groupId={groupId}/>
        : admin && section === "groups" ? <GroupSetup group={currentGroup} t={t} loadError={groupsError} season={season} onSeasonChange={onSeasonChange}/>
        : admin && section === "administration" ? <Administration t={t} language={language} currentStaffId={principal.id} groupArchived={!!currentGroup?.archivedAt} />
        : <Roster t={t} />}
    </div>
  </main>;
}

function GroupSetup({ group, t, loadError, season, onSeasonChange }: { group?: CompetitionGroup; t: Translate; loadError: unknown; season: Season; onSeasonChange: (season: Season) => void }) {
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const join = group?.rosterKey ? groupHome(group.id) + "?invite=" + group.rosterKey : null;

  async function example() {
    setBusy(true);
    setError(null);
    try {
      const items = [
        { id: crypto.randomUUID(), text: t("Venus", "الزهرة") },
        { id: crypto.randomUUID(), text: t("Mercury", "عطارد") },
        { id: crypto.randomUUID(), text: t("Mars", "المريخ") },
      ];
      const now = Date.now();
      await api("/admin/competitions", json("POST", {
        title: t("General knowledge sample", "مثال على المعلومات العامة"),
        instructions: t("Choose the answer you think is correct.", "اختر الإجابة الصحيحة."),
        opensAt: new Date(now).toISOString(), closesAt: new Date(now + 86400000).toISOString(),
        durationMinutes: 10, guestEntry: true, gradeIds: [],
        questions: [{ id: crypto.randomUUID(), type: "MCQ", difficulty: "EASY", points: 1,
          text: t("Which planet is closest to the Sun?", "ما أقرب كوكب إلى الشمس؟"),
          items, correctOrder: [items[1].id], sortingMode: "PARTIAL" }],
      }));
      setNotice(t("Sample saved as a draft. Open Quizzes to edit it.", "حُفظ المثال كمسودة. افتح الاختبارات لتعديله."));
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }

  return <section className="form-stack">
    <h1>{t("Workspace", "مساحة العمل")}</h1>
    {group && <h2 dir="auto">{group.name}</h2>}
    {group && !group.archivedAt && <SeasonPicker saved={season} onSave={onSeasonChange} t={t}/>}
    {join && <div className="panel form-stack">
      <h3>{t("Roster sign-in link", "رابط دخول القائمة")}</h3>
      <p>{t("Share this link with participants you’ve enrolled.", "شارك هذا الرابط مع المشاركين المسجلين.")}</p>
      <div className="record-actions">
        <Link className="button" href={join} prefetch={false} target="_blank">{t("Open participant link", "افتح رابط المشاركين")}</Link>
        <button className="button" type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(new URL(join, window.location.origin).href);
            setNotice(t("Link copied.", "تم نسخ الرابط."));
          } catch (error) { setError(error); }
        }}>{t("Copy participant link", "انسخ رابط المشاركين")}</button>
      </div>
    </div>}
    <div className="panel form-stack">
      <h3>{t("Sample quiz", "اختبار تجريبي")}</h3>
      <p>{t("Add a general-knowledge draft to try the quiz editor.", "أضف مسودة معلومات عامة لتجربة محرّر الاختبارات.")}</p>
      <div><button className="button" type="button" disabled={busy || group?.archivedAt != null} onClick={example}>{t("Add sample quiz", "أضف اختبارًا تجريبيًا")}</button></div>
    </div>
    {notice && <p role="status" className="notice success">{notice}</p>}
    {Boolean(error || loadError) && <p role="alert" className="notice error">{errorText(error || loadError, t)}</p>}
  </section>;
}
