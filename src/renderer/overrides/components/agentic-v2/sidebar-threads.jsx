/** The web sidebar's thread list is not used here; other screens only need its "something changed" signal. */
import { agenticHistory } from "@desktop/workbench/history/agentic-history";

export const invalidateAgenticV2Threads = () => agenticHistory.refresh();
