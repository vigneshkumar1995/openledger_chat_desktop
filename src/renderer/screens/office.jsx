/** Documents, sheets and slides made in Agentic Chat: editors, or viewers when editing is off. */
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { DocsEditor } from "@/components/agentic-v2/office/docs-editor";
import { DocsViewer } from "@/components/agentic-v2/office/docs-viewer";
import { SheetEditor } from "@/components/agentic-v2/office/sheet-editor";
import { SheetViewer } from "@/components/agentic-v2/office/sheet-viewer";
import { SlidesEditor } from "@/components/agentic-v2/office/slides-editor";
import { SlidesViewer } from "@/components/agentic-v2/office/slides-viewer";
import { V2Page } from "@/components/agentic-v2/v2-page";
import { isDocumentId } from "@/lib/agentic-v2/documents";
import { officeEditingEnabled } from "@/lib/agentic-v2/office-mode";
import { notFound } from "next/navigation";

const checked = (id) => (isDocumentId(id) ? id : notFound());

export function DocsScreen({ params }) {
  const id = checked(params.id);
  return officeEditingEnabled() ? <DocsEditor id={id} /> : <DocsViewer id={id} />;
}
export function SlidesScreen({ params }) {
  const id = checked(params.id);
  return officeEditingEnabled() ? <SlidesEditor id={id} /> : <SlidesViewer id={id} />;
}
export function SheetScreen({ params }) {
  const id = checked(params.id);
  const { t } = useTranslation("agents");
  const follow = useCallback((next) => window.history.replaceState(window.history.state, "", `/agentic-chat/sheets/${next}`), []);
  return (
    <V2Page title={t("office.sheet.title", "Sheets")} testId="sheet-page">
      {officeEditingEnabled() ? <SheetEditor id={id} onNavigate={follow} /> : <SheetViewer id={id} />}
    </V2Page>
  );
}
