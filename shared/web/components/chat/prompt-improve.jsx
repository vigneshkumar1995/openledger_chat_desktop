/**
 * Prompt Improve — rewrite the typed prompt into 3–4 alternatives.
 * ------------------------------------------------------------------
 * `usePromptImprove()` owns the state + actions; `PromptImproveButton`
 * and `PromptImproveOverlay` are the two presentational pieces the
 * composer places separately (button in the top-right cluster, overlay
 * above the input). Text stays owned by the composer runtime.
 */

"use client";

import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Loader2, Sparkles, X } from "lucide-react";
import { useAui, useAuiState } from "@assistant-ui/react";
import { useSendGate } from "@/lib/chat/send-gate";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";

export function usePromptImprove() {
  const composer = useAui().composer;
  const { blockIfSignedOut } = useSendGate();
  const apiKey = useSelector((s) => s.auth.userApiKey?.apiKey);
  const text = useAuiState((s) => s.composer.text) || "";
  const isRunning = useAuiState((s) => s.thread.isRunning);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [error, setError] = useState(null);

  const close = useCallback(() => {
    setOpen(false);
    setLoading(false);
    setSuggestions([]);
    setError(null);
  }, []);

  const improve = useCallback(async () => {
    const prompt = composer.getState().text.trim();
    if (!prompt) return;

    setOpen(true);
    setLoading(true);
    setError(null);
    setSuggestions([]);

    try {
      const res = await fetch("/api/improve-prompt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt, apiKey: apiKey || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || tx("chat:promptImprove.requestFailed", "Request failed ({{status}})", { status: res.status }));
      const list = Array.isArray(data.suggestions) ? data.suggestions.filter(Boolean) : [];
      if (list.length === 0) throw new Error(tx("chat:promptImprove.noSuggestions", "No suggestions available. Try rephrasing your prompt."));
      setSuggestions(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : tx("chat:promptImprove.failed", "We couldn’t improve this prompt. Please try again."));
    } finally {
      setLoading(false);
    }
  }, [composer, apiKey]);

  const choose = useCallback(
    (suggestion) => {
      composer.setText(suggestion);
      if (blockIfSignedOut(suggestion)) return;
      composer.send();
      close();
    },
    [composer, close, blockIfSignedOut],
  );

  // Sending the original prompt (or any send) closes the overlay.
  useEffect(() => {
    if (isRunning && open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      close();
    }
  }, [isRunning, open, close]);

  const hasText = text.trim().length > 0;
  const disabled = !hasText || loading || open;

  return { open, loading, suggestions, error, disabled, improve, choose, retry: improve, close };
}

export function PromptImproveButton({ state }) {
  // return (
  //   <button
  //     type="button"
  //     onClick={state.improve}
  //     disabled={state.disabled}
  //     aria-label="Improve prompt"
  //     title="Improve prompt"
  //     className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-selected hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
  //   >
  //     {state.loading ? (
  //       <Loader2 className="h-4 w-4 animate-spin" />
  //     ) : (
  //       <Wand2 className="h-4 w-4" />
  //     )}
  //   </button>
  // );
}

export function PromptImproveOverlay({ state }) {
  const { t } = useTranslation("chat");
  if (!state.open) return null;

  return (
    <div className="absolute bottom-full left-0 right-0 z-40 mb-2 flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <Sparkles className="h-3.5 w-3.5 text-accent" />
          {t("promptImprove.title", "Suggested Prompts")}
        </span>
        <button
          type="button"
          onClick={state.close}
          aria-label={t("promptImprove.close", "Close suggestions")}
          className="grid h-6 w-6 place-items-center rounded-full text-muted transition hover:bg-sunken hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex max-h-[280px] flex-col gap-1.5 overflow-y-auto p-2">
        {state.loading ? (
          <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("promptImprove.loading", "Improving your prompt…")}
          </div>
        ) : state.error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
            <p className="text-sm text-muted">{state.error}</p>
            <button
              type="button"
              onClick={state.retry}
              className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink transition hover:bg-sunken"
            >
              {t("promptImprove.retry", "Try Again")}
            </button>
          </div>
        ) : (
          state.suggestions.map((s, i) => (
            <button
              key={i}
              type="button"
              onClick={() => state.choose(s)}
              className="rounded-xl border border-transparent px-3 py-2.5 text-left text-[13.5px] leading-relaxed text-ink transition-colors hover:border-[#434343] hover:bg-sunken/50"
            >
              {s}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
