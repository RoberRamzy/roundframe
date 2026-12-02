"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, groupHome, json, type Language, type Principal, type Season, type Theme, type Translate } from "../api";
import { Icon } from "./ui-icon";
import { SignIn } from "./sign-in";
import { Staff } from "./staff";
import { Student } from "./student";
import { SiteBrand } from "./site-brand";
import { EffectsToggle, SeasonArt, Snowfall } from "./seasons";

export function Portal({ staffEntry = false, competitionId, groupId, guestEntry = false, invite, setup,
  initialLanguage, initialTheme, initialPrincipal, initialSeason, initialEffects }: {
  staffEntry?: boolean; competitionId?: string; groupId?: string; guestEntry?: boolean; invite?: string; setup?: string;
  initialLanguage: Language; initialTheme: Theme; initialPrincipal: Principal | null; initialSeason: Season; initialEffects: boolean;
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const [session, setSession] = useState(initialPrincipal);
  const [theme, setTheme] = useState(initialTheme);
  const [season, setSeason] = useState(initialSeason);
  const [effects, setEffects] = useState(initialEffects);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const t: Translate = (en, ar) => language === "ar" ? ar : en;
  const principal = staffEntry ? (session?.role !== "STUDENT" ? session : null)
    : session?.role === "STUDENT" && session.groupId === groupId ? session : null;

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);

  async function logout() {
    setBusy(true);
    setError(null);
    try {
      await api(guestEntry ? "/auth/guest-logout" : "/auth/logout", json("POST"));
      setSession(null);
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    setBusy(true);
    setError(null);
    try {
      setSession(await api<Principal>(`/auth/guest/${competitionId}`, json("POST", { displayName })));
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }

  return <div className="site" data-theme={theme} data-season={season} data-guest-quiz={guestEntry ? competitionId : undefined} dir={language === "ar" ? "rtl" : "ltr"} lang={language}>
    <a className="skip-link" href="#main-content">{t("Skip to content", "انتقل إلى المحتوى")}</a>
    <header className="site-header"><div className="header-inner">
      <SiteBrand/>
      <nav aria-label={t("Site", "الموقع")}>
        <button className="utility language" type="button" onClick={() => {
          const next = language === "en" ? "ar" : "en";
          document.cookie = `roundframe-language=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
          setLanguage(next);
        }}><Icon name="globe" size={17}/>{t("العربية", "English")}</button>
        <button className="utility" type="button" onClick={() => {
          const next = theme === "light" ? "dark" : "light";
          document.cookie = `roundframe-theme=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
          setTheme(next);
        }}>{theme === "light" ? t("Dark", "داكن") : t("Light", "فاتح")}</button>
        {principal ? <button className="utility" type="button" onClick={logout} disabled={busy}>{t("Sign out", "تسجيل الخروج")}</button>
          : !staffEntry && <Link className="utility" href="/staff">{t("Organizer sign in", "دخول المنظّم")}</Link>}
      </nav>
    </div></header>
    {error ? <p className="site-notice notice error" role="alert">{errorText(error, t)}</p> : null}
    {staffEntry && (setup || !principal) ? <SignIn staff setup={setup} t={t} season={season} onSignIn={next => {
      setSession(next);
      window.location.replace(`/staff?group=${next.groupId}`);
    }}/>
      : staffEntry && principal && principal.groupId ? <Staff principal={principal} groupId={principal.groupId} language={language} season={season} onSeasonChange={setSeason}/>
      : principal && groupId ? <Student principal={principal} t={t} language={language} competitionId={competitionId} season={season}/>
      : guestEntry ? <main id="main-content" className="entry guest-entry">
        <section className="entry-card"><h1>{t("Join this quiz", "انضم إلى هذا الاختبار")}</h1>
          <p className="entry-description">{t("Choose the name that will appear on the leaderboard. Use this browser to resume.", "اختر الاسم الذي سيظهر على لوحة الترتيب. استخدم هذا المتصفح للمتابعة.")}</p>
          <form className="form-stack" onSubmit={join}>
            <label>{t("Display name", "الاسم المعروض")}<input name="name" dir="auto" required maxLength={60}/></label>
            <button className="button primary" disabled={busy}>{t("Join quiz", "انضم إلى الاختبار")}</button>
          </form>
        </section>
        <SeasonArt season={season}/>
      </main>
      : groupId ? <SignIn staff={false} groupId={groupId} invite={invite} t={t} season={season} onSignIn={setSession}/>
      : <main id="main-content" className="entry product-entry">
        <section className="welcome"><h1>{t("Bring everyone together for a quiz.", "اجمع الجميع على اختبار ممتع.")}</h1>
          <p>{t("Build timed quizzes for teams, classes, and events. Invite a roster or share a guest link, then publish the standings when you’re ready.", "أنشئ اختبارات مؤقتة للفرق والمجموعات والفعاليات. ادعُ المشاركين أو شارك رابط الضيوف، ثم انشر الترتيب حين تكون مستعدًا.")}</p>
          <div className="record-actions"><Link className="button primary" href="/staff">{t("Open organizer dashboard", "افتح لوحة المنظّم")}</Link></div>
          <p className="note">{t("Joining a quiz? Open the link from your organizer.", "هل تشارك في اختبار؟ افتح الرابط الذي أرسله المنظّم.")}</p>
        </section><SeasonArt season={season}/>
      </main>}
    {season === "winter" && <Snowfall enabled={effects}/>}
    <footer className="site-footer"><bdi>Roundframe</bdi>{season === "winter" && <EffectsToggle enabled={effects} onChange={setEffects} t={t}/>}</footer>
  </div>;
}
