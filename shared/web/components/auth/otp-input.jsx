/**
 * Six-box one-time-code entry.
 * ------------------------------------------------------------------
 * One <input> per digit, because that is what the design asks for and
 * what mobile keyboards handle best.
 *
 * ⚠️ PASTE IS THE PRIMARY INPUT METHOD, NOT AN EDGE CASE. People copy
 * the whole code out of the email. Six single-character inputs handle
 * that badly by default — the paste lands entirely in the focused box
 * and five stay empty — so the paste handler reads the clipboard text,
 * strips non-digits, and fills across. Getting this wrong makes the
 * control feel broken for the most common way it is used.
 *
 * ⚠️ autoComplete="one-time-code" GOES ON EVERY BOX. iOS offers the
 * emailed code above the keyboard only when it sees that attribute, and
 * it fills the FOCUSED field — so putting it on the first box alone
 * means the suggestion does nothing once focus has moved.
 */

"use client";

import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

const BOX_CLS =
  "h-12 w-full rounded-lg border border-line bg-canvas text-center text-lg " +
  "font-semibold text-ink transition focus:border-[#757575] focus:outline-none " +
  "disabled:cursor-not-allowed disabled:opacity-60";

/**
 * @param {object} props
 * @param {string} props.value      the code so far, "" to `length` digits
 * @param {(next: string) => void} props.onChange
 * @param {(code: string) => void} [props.onComplete] fired once the last
 *   digit lands, so the caller can submit without a second button press
 * @param {boolean} [props.disabled]
 * @param {number} [props.length]
 * @param {string} [props.className] the row of boxes; defaults to the
 *   app's layout. The landing passes "" and styles it with MUI instead,
 *   because the marketing site does not load Tailwind.
 * @param {string} [props.boxClassName] each box; same reason.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  length = 6,
  className = "flex gap-2",
  boxClassName = BOX_CLS,
}) {
  const { t } = useTranslation("auth");
  const refs = useRef([]);
  const digits = value.padEnd(length, " ").slice(0, length).split("");

  /* Focus the first empty box when the step opens, so the reader can
     type immediately rather than hunting for where to start. */
  useEffect(() => {
    if (disabled) return;
    const first = Math.min(value.length, length - 1);
    refs.current[first]?.focus();
    // Only on mount / when it becomes enabled — re-focusing on every
    // keystroke would fight the caret.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  const commit = useCallback(
    (next) => {
      const clean = next.replace(/\D/g, "").slice(0, length);
      onChange(clean);
      if (clean.length === length) onComplete?.(clean);
      return clean;
    },
    [length, onChange, onComplete],
  );

  const onBoxChange = (index, raw) => {
    // A box can receive more than one character (autofill, fast typing),
    // so treat whatever arrives as a run starting at this index.
    const typed = raw.replace(/\D/g, "");
    if (!typed) return;
    const next = (value.slice(0, index) + typed).slice(0, length);
    const clean = commit(next);
    const focus = Math.min(clean.length, length - 1);
    refs.current[focus]?.focus();
  };

  const onKeyDown = (index, event) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (digits[index]?.trim()) {
        // Clear this box in place.
        commit(value.slice(0, index) + value.slice(index + 1));
        refs.current[index]?.focus();
      } else if (index > 0) {
        // Already empty — step back and clear that one instead, which
        // is what every OTP field people have used does.
        commit(value.slice(0, index - 1));
        refs.current[index - 1]?.focus();
      }
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      refs.current[index - 1]?.focus();
    }
    if (event.key === "ArrowRight" && index < length - 1) {
      event.preventDefault();
      refs.current[index + 1]?.focus();
    }
  };

  const onPaste = (event) => {
    const text = event.clipboardData?.getData("text") || "";
    if (!/\d/.test(text)) return;
    event.preventDefault();
    const clean = commit(text);
    refs.current[Math.min(clean.length, length - 1)]?.focus();
  };

  return (
    <div className={className} onPaste={onPaste}>
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            refs.current[index] = el;
          }}
          value={digit.trim()}
          onChange={(e) => onBoxChange(index, e.target.value)}
          onKeyDown={(e) => onKeyDown(index, e)}
          disabled={disabled}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label={t("otp.digit", "Digit {{index}} of {{length}}", { index: index + 1, length })}
          maxLength={length}
          className={boxClassName}
        />
      ))}
    </div>
  );
}
