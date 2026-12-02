"use client";

import { useState } from "react";
import { api, errorText, json, type Translate } from "../api";
import { DeleteConfirmation } from "./delete-confirmation";

export function RecordLifecycle({ record, path, kind, canDelete = true, disabled, onChange, t }: {
  record: { name: string; archivedAt?: string | null };
  path: string;
  kind: "grade" | "group";
  canDelete?: boolean;
  disabled?: boolean;
  onChange: (action: "archive" | "restore" | "delete") => void;
  t: Translate;
}) {
  const [confirming, setConfirming] = useState<"archive" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const isGrade = kind === "grade";
  const archive = isGrade ? t("Archive cohort", "أرشفة المجموعة") : t("Archive group", "أرشفة المجموعة");
  const restore = isGrade ? t("Restore cohort", "استعادة المجموعة") : t("Restore group", "استعادة المجموعة");
  const remove = isGrade ? t("Delete cohort", "حذف المجموعة") : t("Delete group", "حذف المجموعة");

  async function change(action: "archive" | "restore") {
    setError(null);
    setBusy(true);
    try {
      await api(`${path}/${action}`, json("POST"));
      setConfirming(null);
      onChange(action);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  return <div className="form-stack">
    <div className="record-actions">
      <span className="status" data-status={record.archivedAt ? "ARCHIVED" : "ACTIVE"}>
        {record.archivedAt ? t("Archived", "مؤرشف") : t("Active", "نشط")}
      </span>
      {record.archivedAt
        ? <button type="button" className="button" disabled={disabled || busy} onClick={() => change("restore")}>{restore}</button>
        : <button type="button" className="button" disabled={disabled || busy} aria-expanded={confirming === "archive"} onClick={() => { setConfirming("archive"); setError(null); }}>{archive}</button>}
      {canDelete && <button type="button" className="button danger" disabled={disabled || busy} onClick={() => setConfirming("delete")}>{remove}</button>}
    </div>
    {confirming === "archive" && <div className="submit-confirm">
      <p>{t("Participant entry closes and published standings stay visible. Close any linked open or scheduled quizzes first.", "سيُغلق دخول المشاركون وتبقى لوحات الترتيب المنشورة متاحة. أغلق المسابقات المرتبطة المفتوحة أو المجدولة أولاً.")}</p>
      <div className="record-actions">
        <button type="button" className="button primary" disabled={disabled || busy} onClick={() => change("archive")}>{t("Confirm archive", "تأكيد الأرشفة")}</button>
        <button type="button" className="button" disabled={busy} onClick={() => { setConfirming(null); setError(null); }}>{t("Cancel", "إلغاء")}</button>
      </div>
    </div>}
    {error ? <p className="notice error" role="alert">{errorText(error, t)}</p> : null}
    {confirming === "delete" && <DeleteConfirmation title={remove} name={record.name} path={path} t={t}
      consequence={t("Only empty records can be deleted. Use Archive to keep linked records and standings.", "يمكن حذف السجلات الفارغة فقط. استخدم الأرشفة للاحتفاظ بالسجلات المرتبطة ولوحات الترتيب.")}
      onCancel={() => setConfirming(null)} onDeleted={() => { setConfirming(null); onChange("delete"); }}/>}
  </div>;
}
