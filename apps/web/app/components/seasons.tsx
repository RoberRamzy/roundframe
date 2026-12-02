"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { api, errorText, json, seasons, type Season, type Translate } from "../api";

const labels = {
  autumn: ["Autumn", "الخريف"],
  winter: ["Winter", "الشتاء"],
  spring: ["Spring", "الربيع"],
  summer: ["Summer", "الصيف"],
} as const;

export function SeasonArt({ season }: { season: Season }) {
  return <div className="season-art" data-art={season} aria-hidden="true"/>;
}

export function Snowfall({ enabled }: { enabled: boolean }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const update = () => setHidden(document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [enabled]);
  if (!enabled) return null;
  return <div className="snowfall" data-paused={hidden} aria-hidden="true">
      {Array.from({ length: 24 }, (_, index) => <span key={index} style={{
        "--x": `${(index * 37 + 11) % 100}%`,
        "--size": `${4 + (index * 13 % 9)}px`,
        "--duration": `${11 + (index * 17 % 11)}s`,
        "--delay": `-${index * 1.71}s`,
        "--drift": `${index % 2 ? 32 : -28}px`,
      } as CSSProperties}/>)}
    </div>;
}

export function EffectsToggle({ enabled, onChange, t }: {
  enabled: boolean; onChange: (enabled: boolean) => void; t: Translate;
}) {
  return <button className="utility effects-control" type="button" aria-pressed={enabled} onClick={() => {
      const next = !enabled;
      document.cookie = `roundframe-effects=${next ? "on" : "off"}; Path=/; Max-Age=31536000; SameSite=Lax`;
      onChange(next);
    }}>{t("Seasonal effects", "المؤثرات الموسمية")} <span aria-hidden="true">{enabled ? t("On", "مفعّلة") : t("Off", "متوقفة")}</span></button>;
}

export function SeasonPicker({ saved, onSave, t }: {
  saved: Season; onSave: (season: Season) => void; t: Translate;
}) {
  const [selected, setSelected] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);

  return <form className="appearance-panel form-stack" onSubmit={async event => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const { season } = await api<{ season: Season }>("/admin/appearance", json("PATCH", { season: selected }));
      onSave(season);
      setNotice(t("Season saved.", "تم حفظ الموسم."));
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }}>
    <fieldset disabled={busy}>
      <legend>{t("Appearance", "المظهر")}</legend>
      <p className="subtle">{t("Choose a season for your workspace and its shared links.", "اختر موسمًا لمساحة عملك وروابطها المشتركة.")}</p>
      <div className="season-options">
        {seasons.map(season => <label key={season} className="season-option">
          <SeasonArt season={season}/>
          <span><input type="radio" name="season" checked={selected === season} onChange={() => {
            setSelected(season);
            setNotice("");
          }}/>{t(labels[season][0], labels[season][1])}</span>
        </label>)}
      </div>
    </fieldset>
    <div><button className="button primary" disabled={busy || selected === saved}>{t("Save season", "احفظ الموسم")}</button></div>
    {notice && <p role="status" className="notice success">{notice}</p>}
    {Boolean(error) && <p role="alert" className="notice error">{errorText(error, t)}</p>}
  </form>;
}
