/** "Are you sure?" is asked by the operating system, like every other confirmation in the app. */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

export function ConfirmDialog({ open, title, message, confirmLabel, onConfirm, onCancel, tone = "danger" }) {
  const { t } = useTranslation("chat");
  const latest = useRef(null);
  latest.current = { onConfirm, onCancel };
  useEffect(() => {
    if (!open) return undefined;
    let wanted = true; // the screen may close, or withdraw the question, before it is answered
    window.heyopen
      .confirm({ message: title, detail: typeof message === "string" ? message : "", confirm: confirmLabel ?? t("common:actions.delete", "Delete"), danger: tone === "danger" })
      .catch(() => false)
      .then((yes) => wanted && (yes ? latest.current.onConfirm : latest.current.onCancel)?.());
    return () => {
      wanted = false;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- one question each time it opens
  return null;
}
