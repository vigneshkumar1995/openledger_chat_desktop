"use client";

import { Fragment } from "react";
import { Field } from "./field";
import { Examples } from "./run-controls";

/**
 * Every field of a useToolForm() form, with `examples` (if any) under its main one.
 * `disabled` (a run in progress) locks the whole form: the fieldset disables every
 * native control, and drop, paste and the mask brush check it themselves.
 */
/** `only`: show just the fields it accepts (the wide layout splits the form into two columns). */
export function FormFields({ form, slug, toast, examples, tags, disabled = false, needed = [], only = null }) {
  /* `needed`: fields a run can't start without even though none is `required`
     (a solver's question-or-photo, the meme's picture). They drop "(optional)"
     (user, 2026-12-15); a field nothing needs keeps it. Label only. */
  return (
    <fieldset className="ws-fields" disabled={disabled} aria-busy={disabled || undefined}>
      {(only ? form.fields.filter(only) : form.fields).map((f) => (
        <Fragment key={f.id}>
          <Field field={!f.required && needed.includes(f.id) ? { ...f, hideOptional: true } : f} value={form.values[f.id]} values={form.values} onChange={(v) => form.setValue(f, v)} error={form.errors[f.id]} slug={slug} toast={toast} disabled={disabled} />
          {f.id === form.main?.id ? <Examples examples={examples} tags={tags} onPick={form.fillMain} disabled={disabled} /> : null}
        </Fragment>
      ))}
    </fieldset>
  );
}
