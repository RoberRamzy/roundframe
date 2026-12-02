"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, groupGradeQuery, json, type Grade, type Principal, type Season, type Translate } from "../api";
import { SeasonArt } from "./seasons";
import { Icon } from "./ui-icon";

type Name = { id: string; displayLabel: string };
type Mode = "login" | "activate";

function normalizeDigits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit >= "۰" ? 0x06f0 : 0x0660)));
}

export function SignIn({ staff, groupId, invite, setup, season, t, onSignIn }: {
  staff: boolean; groupId?: string; invite?: string; setup?: string; season: Season; t: Translate; onSignIn: (principal: Principal) => void;
}) {
  const [mode, setMode] = useState<Mode>(setup ? "activate" : "login");
  const [grades, setGrades] = useState<Grade[]>([]);
  const [names, setNames] = useState<Name[]>([]);
  const [gradeId, setGradeId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [lookup, setLookup] = useState<"loading" | "ready" | "error">("loading");
  const [nameLookup, setNameLookup] = useState<"loading" | "ready" | "error">("ready");
  const [retry, setRetry] = useState(0);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [credential, setCredential] = useState("");
  const [confirm, setConfirm] = useState("");
  const [credentialChecked, setCredentialChecked] = useState(false);
  const [confirmationChecked, setConfirmationChecked] = useState(false);
  const activating = mode === "activate";
  const validPin = /^[0-9]{6}$/.test(credential);
  const validStaffCredential = credential.length >= 12;
  const credentialInvalid = staff ? !validStaffCredential : !validPin;
  const confirmationInvalid = activating && confirm !== credential;

  function normalizeCredential(value: string) {
    return !staff || /^[0-9٠-٩۰-۹]{6}$/.test(value) ? normalizeDigits(value) : value;
  }

  useEffect(() => {
    if (staff) return;
    const controller = new AbortController();
    api<Grade[]>(`/auth/grades${groupGradeQuery(groupId, invite)}`, { signal: controller.signal }).then((grades) => {
      setGrades(grades);
      setLookup("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setLookup("error");
    });
    return () => controller.abort();
  }, [staff, groupId, invite, retry]);

  useEffect(() => {
    if (!gradeId) return;
    const controller = new AbortController();
    api<Name[]>(`/auth/grades/${gradeId}/students${groupGradeQuery(groupId, invite)}`, { signal: controller.signal }).then((names) => {
      setNames(names);
      setNameLookup("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setNameLookup("error");
    });
    return () => controller.abort();
  }, [gradeId, groupId, invite, retry]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCredentialChecked(true);
    setConfirmationChecked(activating);
    if (credentialInvalid || confirmationInvalid) return;
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const request = staff
      ? { username: String(form.get("username")).trim(), password: normalizeCredential(credential),
          ...(activating ? { setupCode: String(form.get("activationCode")).trim() } : {}) }
      : { gradeId, studentId, pin: credential, groupId, invite,
          ...(activating ? { activationCode: String(form.get("activationCode")).trim() } : {}) };
    try {
      const principal = await api<Principal>(`/auth/${staff ? (activating ? "staff-setup" : "staff-login") : mode}`, json("POST", request));
      onSignIn(principal);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  const action = activating
    ? staff ? t("Save and sign in", "حفظ وتسجيل الدخول") : t("Activate account", "تفعيل الحساب")
    : t("Sign in", "تسجيل الدخول");
  const credentialHint = staff ? t("Use at least 12 characters.", "استخدم ١٢ حرفًا على الأقل.")
    : t("Enter exactly six digits.", "أدخل ستة أرقام بالضبط.");
  return <main id="main-content" className="entry sign-in-entry">
    <section className="welcome sign-in-welcome">
      <h1>{staff ? t("Your quiz workspace", "مساحة الاختبارات") : t("Ready to take your quiz?", "هل أنت مستعد للاختبار؟")}</h1>
      <p>{staff ? t("Manage questions, invitations, and results in one place.", "أدر الأسئلة والدعوات والنتائج في مكان واحد.")
        : t("Use the invitation from your organizer to find your cohort.", "استخدم دعوة المنظّم للعثور على مجموعتك.")}</p>
      <SeasonArt season={season}/>
    </section>

    <section className="entry-card" aria-labelledby="entry-heading">
      <div className="entry-modes" aria-label={staff ? t("Staff account", "حساب المنظّم") : t("Participant account", "حساب المشارك")}>
        {(["login", "activate"] as const).map((value) => <button key={value} type="button" aria-pressed={mode === value} disabled={busy} onClick={() => {
          setMode(value);
          setShow(false);
          setError(null);
          setCredential("");
          setConfirm("");
          setCredentialChecked(false);
          setConfirmationChecked(false);
        }}>{value === "login" ? t("Sign in", "تسجيل الدخول") : staff ? t("Accept invitation", "قبول الدعوة") : t("First time?", "أول مرة؟")}</button>)}
      </div>
      <h2 id="entry-heading">{staff ? (activating ? t("Accept your workspace invitation", "اقبل دعوة مساحة العمل") : t("Staff sign in", "تسجيل دخول المنظّمين")) : activating ? t("Activate your account", "فعّل حسابك") : t("Welcome back", "مرحبًا بعودتك")}</h2>
      <p className="entry-description">{staff
        ? activating ? t("Enter the one-time setup code from your workspace owner.", "أدخل رمز الإعداد الذي أرسله مالك مساحة العمل.")
          : t("Use your email address and password.", "استخدم بريدك الإلكتروني وكلمة المرور.")
        : activating
          ? t("Use the one-time password given to you by your organizer.", "استخدم كلمة المرور لمرة واحدة التي أعطاها لك المنظّم.")
          : t("Choose your cohort and name, then enter your six-digit PIN.", "اختر مجموعتك واسمك، ثم أدخل رمزك المكوّن من ستة أرقام.")}</p>
      <form className="form-stack" key={mode} onSubmit={submit}>
        {staff ? <label>{t("Email address", "البريد الإلكتروني")}<input name="username" type="email" autoComplete="email" autoCapitalize="none" dir="auto" required disabled={busy} /></label> : <>
          <label>{t("Cohort", "المجموعة")}
            <div className="select-wrap"><select value={gradeId} onChange={(event) => {
              const value = event.target.value;
              setGradeId(value);
              setStudentId("");
              setNames([]);
              setError(null);
              setNameLookup(value ? "loading" : "ready");
            }} required disabled={lookup !== "ready" || grades.length === 0 || busy}>
              <option value="">{lookup === "loading" ? t("Loading cohorts…", "جارٍ تحميل المجموعات…") : grades.length === 0
                ? t("No cohorts available", "لا توجد صفوف متاحة") : t("Choose your cohort", "اختر صفك الدراسي")}</option>
              {grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.name}</option>)}
            </select><Icon name="down" size={17}/></div>
          </label>
          {lookup === "ready" && grades.length === 0 && <p className="note" role="status">
            {t("Participant sign-in is unavailable here. Check with your organizer.", "دخول المشاركون غير متاح هنا. تواصل مع المنظّم.")}
          </p>}
          <label>{t("Your name", "اسمك")}
            <div className="select-wrap"><select value={studentId} onChange={(event) => { setStudentId(event.target.value); setError(null); }} required disabled={!gradeId || nameLookup !== "ready" || busy}>
              <option value="">{nameLookup === "loading" ? t("Loading names…", "جارٍ تحميل الأسماء…") : t("Choose your name", "اختر اسمك")}</option>
              {names.map((name) => <option key={name.id} value={name.id}>{name.displayLabel}</option>)}
            </select><Icon name="down" size={17}/></div>
          </label>
          {(lookup === "error" || nameLookup === "error") && <div role="alert" className="notice error">
            {t("Could not load the school roster.", "تعذر تحميل قائمة المشاركين.")}{" "}
            <button className="link-button" type="button" onClick={() => {
              if (lookup === "error") setLookup("loading");
              if (nameLookup === "error") setNameLookup("loading");
              setRetry((value) => value + 1);
            }}>{t("Try again", "حاول مجددًا")}</button>
          </div>}
          {gradeId && nameLookup === "ready" && names.length === 0 && <p className="note">{t("This cohort has no names to display. Check with your organizer.", "لا توجد أسماء في هذا المجموعة. تواصل مع المنظّم.")}</p>}
        </>}
        {activating && <label>{staff ? t("One-time setup code", "رمز الإعداد لمرة واحدة") : t("One-time password", "كلمة المرور لمرة واحدة")}<input name="activationCode" defaultValue={staff ? setup : undefined} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} required disabled={busy} dir="ltr" /></label>}
        <label htmlFor="entry-password">{staff ? t("Password", "الرمز أو كلمة المرور") : activating ? t("Choose a 6-digit PIN", "اختر رمزًا من ٦ أرقام") : t("6-digit PIN", "الرمز المكوّن من ٦ أرقام")}</label>
        <div className="password-wrap">
          <input id="entry-password" name={staff ? "password" : "pin"} type={show ? "text" : "password"} inputMode={staff ? undefined : "numeric"}
            maxLength={128} autoComplete={activating ? "new-password" : "current-password"}
            value={credential} onChange={event => {
              setCredential(staff && !activating ? event.target.value : normalizeCredential(event.target.value));
              setError(null);
            }}
            onBlur={() => setCredentialChecked(true)} aria-invalid={credentialChecked && credentialInvalid}
            aria-describedby={credentialChecked && credentialInvalid ? "credential-error" : undefined}
            required disabled={busy} dir="ltr" />
          <button type="button" aria-label={show ? t("Hide password", "أخفِ كلمة المرور") : t("Show password", "أظهر كلمة المرور")} onClick={() => setShow(!show)}><Icon name={show ? "hide" : "eye"} size={19}/></button>
        </div>
        {credentialChecked && credentialInvalid && <p id="credential-error" className="notice error" role="alert">{credentialHint}</p>}
        {activating && <label>{staff ? t("Confirm Password", "أكّد الرمز أو كلمة المرور") : t("Confirm PIN", "أكّد الرمز")}
          <input name="confirmCredential" type={show ? "text" : "password"} inputMode={staff ? undefined : "numeric"} maxLength={128}
            autoComplete="new-password" dir="ltr" value={confirm}
            onChange={event => setConfirm(normalizeCredential(event.target.value))}
            onBlur={() => setConfirmationChecked(true)} aria-invalid={confirmationChecked && confirmationInvalid}
            aria-describedby={confirmationChecked && confirmationInvalid ? "credential-mismatch" : undefined} required disabled={busy}/>
        </label>}
        {confirmationChecked && confirmationInvalid && <p id="credential-mismatch" className="notice error" role="alert">{t("The two entries don’t match.", "القيمتان غير متطابقتين.")}</p>}
        {error ? <p role="alert" className="notice error">{errorText(error, t, true)}</p> : null}
        <button className="button primary entry-submit" disabled={busy || (!staff && !studentId)}>
          {busy ? t("Please wait…", "يرجى الانتظار…") : action}<span className="directional"><Icon name="arrow" size={19}/></span>
        </button>
      </form>
      {!staff && <p className="entry-help">{activating ? t("Need a one-time password? Ask your organizer.", "تحتاج كلمة مرور لمرة واحدة؟ اسأل المنظّم.") : t("Forgot your PIN? Ask your organizer to reset it.", "نسيت الرمز؟ اطلب من المنظّم إعادة ضبطه.")}</p>}
      {staff && <p className="entry-help">{activating ? t("Need a new setup code? Ask your workspace owner.", "تحتاج رمز إعداد جديدًا؟ اطلبه من مالك مساحة العمل.") : t("Forgot your password? Contact your workspace owner for access help.", "نسيت الرمز أو كلمة المرور؟ اطلب رمز إعداد من مالك مساحة العمل.")}</p>}
      {staff && <Link className="entry-help" href="/">{t("Back to participant sign in", "العودة إلى تسجيل دخول المشاركين")}</Link>}
    </section>
  </main>;
}
