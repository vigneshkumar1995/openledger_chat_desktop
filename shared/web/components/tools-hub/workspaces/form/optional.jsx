"use client";

import { useTranslation } from "react-i18next";

/** " (optional)" after a field's label. */
export function Optional() {
  const { t } = useTranslation("tools");
  return <span className="ws-optional"> {t("tools:form.optional", "(optional)")}</span>;
}
