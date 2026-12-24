"use client";

import { useLayoutEffect, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { fromOption, isTooLong } from "@/lib/tools-hub/client/fields";
import { charCount, tooLongMessage } from "@/lib/tools-hub/text-input";
import { ImageField } from "./image-field";
import { MaskPainter } from "./mask-painter";
import { MediaField } from "./media-field";
import { Optional } from "./optional";

export const fieldDomId = (slug, id) => `ws-${slug}-${id}`;

/** The browser counts maxLength in UTF-16 units; the limit itself is checked in characters on Run. */
const MAX_UTF16_UNITS_PER_CHAR = 2;

const describedBy = (domId, field, error) => [field.help ? `${domId}-help` : null, error ? `${domId}-error` : null].filter(Boolean).join(" ") || undefined;

function FieldError({ domId, error }) {
  return error ? (
    <p id={`${domId}-error`} className="ws-field-error">
      {error}
    </p>
  ) : null;
}

function Hint({ domId, field, error }) {
  return (
    <>
      {field.help ? (
        <p id={`${domId}-help`} className="ws-help">
          {field.help}
        </p>
      ) : null}
      <FieldError domId={domId} error={error} />
    </>
  );
}

/* "(optional)" only where a field can be left empty: a text box or link. A
   dropdown or number always holds a value, so the word meant nothing there
   (user, 2026-12-15); photo and file fields add their own. */
const CAN_BE_EMPTY = new Set(["text", "textarea", "url"]);

function Label({ domId, field }) {
  return (
    <label htmlFor={domId} className="ws-lbl">
      {field.label}
      {field.required || field.hideOptional || !CAN_BE_EMPTY.has(field.type) ? null : <Optional />}
    </label>
  );
}

/**
 * Over the limit shows its error as the person types, with the counter, not only on Run.
 * A textarea puts that error and its counter on one row under the box.
 */
function TextInput({ field, value, onChange, domId, error: submitError, type }) {
  const { t } = useTranslation("tools");
  const length = typeof value === "string" ? charCount(value) : 0;
  const error = submitError ?? (isTooLong(field, value) ? tooLongMessage(field.label, field.max_length, t) : null);
  const common = {
    id: domId,
    value: value ?? "",
    onChange: (e) => onChange(e.target.value),
    placeholder: field.placeholder ?? (type === "url" ? "https://" : undefined),
    maxLength: field.max_length * MAX_UTF16_UNITS_PER_CHAR,
    "aria-required": field.required || undefined,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy(domId, field, error),
  };
  return (
    <div className="ws-field">
      <Label domId={domId} field={field} />
      {type === "textarea" ? (
        <>
          <textarea {...common} rows={field.rows ?? 6} className="ws-fld ws-ta" />
          <div className="ws-field-foot">
            <FieldError domId={domId} error={error} />
            <p className={`ws-counter ${length > field.max_length * 0.9 ? "ws-counter-near" : ""} ${length > field.max_length ? "ws-counter-over" : ""}`} aria-hidden>
              {length.toLocaleString("en-US")} / {field.max_length.toLocaleString("en-US")}
            </p>
          </div>
          <Hint domId={domId} field={field} error={null} />
        </>
      ) : (
        <>
          <input {...common} type={type === "url" ? "url" : "text"} inputMode={type === "url" ? "url" : undefined} className="ws-fld" />
          <Hint domId={domId} field={field} error={error} />
        </>
      )}
    </div>
  );
}

function NumberInput({ field, value, onChange, domId, error }) {
  return (
    <div className="ws-field">
      <Label domId={domId} field={field} />
      <input
        id={domId}
        type="number"
        className="ws-fld ws-fld-num"
        min={field.min}
        max={field.max}
        step={field.step}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(domId, field, error)}
      />
      <Hint domId={domId} field={field} error={error} />
    </div>
  );
}

function SelectInput({ field, value, onChange, domId, error }) {
  return (
    <div className="ws-field">
      <Label domId={domId} field={field} />
      <div className="ws-select">
        <select id={domId} className="ws-fld" value={String(value)} onChange={(e) => onChange(fromOption(field, e.target.value))} aria-describedby={describedBy(domId, field, error)}>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="ws-select-icon" aria-hidden="true" />
      </div>
      <Hint domId={domId} field={field} error={error} />
    </div>
  );
}

/** Rows of tiles shown before the grid scrolls (where the CSS lets it: the wide layout's right column). */
const VISIBLE_TILE_ROWS = 3;

/**
 * Measures where the row after VISIBLE_TILE_ROWS starts and hands it to CSS as --ws-tiles-max, so
 * exactly that many whole rows show at any width (the tiles, and two-line labels, change a row's
 * height). Measured again whenever the grid resizes. A choice below the visible rows (one restored
 * from History, say) is scrolled into the grid's view; the page itself stays put.
 */
function useTileRowsHeight(value) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const grid = ref.current;
    const tile = grid?.querySelector("input:checked")?.closest(".ws-tile");
    if (!grid || !tile || grid.scrollHeight <= grid.clientHeight) return;
    if (tile.offsetTop < grid.scrollTop) grid.scrollTop = tile.offsetTop;
    else if (tile.offsetTop + tile.offsetHeight > grid.scrollTop + grid.clientHeight) grid.scrollTop = tile.offsetTop + tile.offsetHeight - grid.clientHeight;
  }, [value]);
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => {
      const tops = [...new Set([...grid.children].map((tile) => tile.offsetTop))].sort((a, b) => a - b);
      const next = tops[VISIBLE_TILE_ROWS];
      if (next === undefined) {
        grid.style.removeProperty("--ws-tiles-max");
        return;
      }
      const style = getComputedStyle(grid);
      const gap = parseFloat(style.rowGap) || 0;
      grid.style.setProperty("--ws-tiles-max", `${next - gap + (parseFloat(style.paddingBottom) || 0)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);
  return ref;
}

/** A select shown as picture cards (display: "tiles"): a radio group, one card per option, with its image and label. */
function Tiles({ field, value, onChange, domId, error }) {
  const grid = useTileRowsHeight(value);
  return (
    <fieldset className="ws-field" aria-describedby={describedBy(domId, field, error)}>
      <legend className="ws-lbl">{field.label}</legend>
      <div ref={grid} className="ws-tiles">
        {field.options.map((o, i) => (
          <label key={o.value} className="ws-tile">
            <input
              id={i === 0 ? domId : undefined}
              type="radio"
              name={domId}
              value={o.value}
              checked={String(value) === o.value}
              onChange={() => onChange(fromOption(field, o.value))}
              className="sr-only"
            />
            {/* The label names the option, so the picture is decorative. */}
            <img src={o.image} alt="" width={800} height={600} loading="lazy" decoding="async" className="ws-tile-img" />
            <span className="ws-tile-label">{o.label}</span>
          </label>
        ))}
      </div>
      <Hint domId={domId} field={field} error={error} />
    </fieldset>
  );
}

function Segmented({ field, value, onChange, domId, error }) {
  return (
    <fieldset className="ws-field" aria-describedby={describedBy(domId, field, error)}>
      <legend className="ws-lbl">{field.label}</legend>
      <div className="ws-seg">
        {field.options.map((o, i) => (
          <label key={o.value} className="ws-seg-opt">
            <input
              id={i === 0 ? domId : undefined}
              type="radio"
              name={domId}
              value={o.value}
              checked={String(value) === o.value}
              onChange={() => onChange(fromOption(field, o.value))}
              className="sr-only"
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      <Hint domId={domId} field={field} error={error} />
    </fieldset>
  );
}

function Toggle({ field, value, onChange, domId, error }) {
  const checkbox = field.variant === "checkbox";
  return (
    <div className="ws-field">
      <label htmlFor={domId} className={checkbox ? "ws-check" : "ws-toggle"}>
        <input
          id={domId}
          type="checkbox"
          role={checkbox ? undefined : "switch"}
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          aria-required={field.required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(domId, field, error)}
          className={checkbox ? "ws-checkbox" : "ws-sw"}
        />
        <span>{field.label}</span>
      </label>
      <Hint domId={domId} field={field} error={error} />
    </div>
  );
}

/** One input for any InputFieldSchema type (plus the workspace's own controls, which use the same shapes). */
export function Field({ field, value, values, onChange, error, slug, toast, disabled = false }) {
  const domId = fieldDomId(slug, field.id);
  const props = { field, value, onChange, domId, error };
  switch (field.type) {
    case "text":
    case "textarea":
    case "url":
      return <TextInput {...props} type={field.type} />;
    case "number":
      return <NumberInput {...props} />;
    case "select":
      return field.display === "tiles" ? <Tiles {...props} /> : <SelectInput {...props} />;
    case "segmented":
      return <Segmented {...props} />;
    case "toggle":
      return <Toggle {...props} />;
    case "image":
      return <ImageField {...props} toast={toast} disabled={disabled} />;
    case "mask":
      return <MaskPainter {...props} image={values[field.of]?.[0] ?? null} disabled={disabled} />;
    default:
      return <MediaField {...props} disabled={disabled} />;
  }
}
