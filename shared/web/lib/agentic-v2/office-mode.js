/**
 * Editing the agent's documents, decks and sheets in place is off until the
 * editors have been tested: the Docs, Slides and Sheets pages show a
 * view-only preview, and changes go through the agent (which re-renders
 * from the stored spec). NEXT_PUBLIC_AGENTIC_OFFICE_EDITING=1 brings the
 * editors back.
 */
export const officeEditingEnabled = (flag = process.env.NEXT_PUBLIC_AGENTIC_OFFICE_EDITING) => flag === "1" || flag === "true";
