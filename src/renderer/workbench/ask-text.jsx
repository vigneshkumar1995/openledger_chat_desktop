/** Asks for one short text in a small dialog. askText() resolves to the text, or null when cancelled. */
import { useEffect, useRef, useState } from "react";

let show = null;
export const askText = (question) => new Promise((resolve) => (show ? show({ ...question, resolve }) : resolve(null)));

export function AskTextHost() {
  const [question, setQuestion] = useState(null);
  const dialog = useRef(null);
  useEffect(() => {
    show = setQuestion;
    return () => {
      show = null;
    };
  }, []);
  useEffect(() => {
    if (question && !dialog.current.open) dialog.current.showModal();
  }, [question]);
  if (!question) return null;
  const finish = (value) => {
    question.resolve(value);
    setQuestion(null);
  };
  return (
    <dialog ref={dialog} className="wb-dialog w-[360px]" aria-labelledby="ask-title" onCancel={() => finish(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          finish(new FormData(e.currentTarget).get("text").trim() || null);
        }}
      >
        <h2 id="ask-title" className="text-sm font-semibold text-ink">{question.title}</h2>
        <label className="mt-3 block text-xs text-muted">
          {question.label}
          <input name="text" autoFocus defaultValue={question.value} maxLength={60} className="wb-input mt-1 w-full" />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="wb-button" onClick={() => finish(null)}>Cancel</button>
          <button type="submit" className="wb-button wb-primary">{question.confirm}</button>
        </div>
      </form>
    </dialog>
  );
}
