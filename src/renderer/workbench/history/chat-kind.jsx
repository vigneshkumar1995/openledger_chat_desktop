/** The kinds of chat in the history, and how each one looks. */
import { Bot, Columns2, MessageSquare } from "lucide-react";
import { KIND_AGENTIC, KIND_COMPARE, KIND_QUICK } from "@/lib/chat/unified-history";

const KINDS = { [KIND_QUICK]: ["Quick", MessageSquare], [KIND_AGENTIC]: ["Agentic", Bot], [KIND_COMPARE]: ["Compare", Columns2] };
/** Agent chats are left out: agents are switched off on the web too. */
export const isShownKind = (kind) => Object.hasOwn(KINDS, kind);
export const kindName = (kind) => KINDS[kind][0];
export const kindIcon = (kind) => KINDS[kind][1];
export function KindIcon({ kind }) {
  const Icon = kindIcon(kind);
  return <Icon aria-hidden />;
}
