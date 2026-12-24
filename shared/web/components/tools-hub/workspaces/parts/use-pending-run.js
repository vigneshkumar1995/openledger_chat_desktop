"use client";

import { useEffect, useState } from "react";
import { holdSignInReturn } from "@/lib/auth/return-here";
import { claimRun, loadRunUploads, parkRun, peekRun } from "@/lib/tools-hub/client/pending-run";
import { msg } from "@/lib/i18n/msg";

export const FILES_DROPPED = msg("tools:workspace.filesDropped", "Your files were too large to keep while you signed in. Attach them again, then press Generate.");
export const FILES_DROPPED_MESSAGE = FILES_DROPPED.defaultValue;

/**
 * A guest's Generate, resumed after sign-in (lib/tools-hub/client/pending-run.js).
 *
 * - `park(fields, values)` keeps it when a guest presses Generate.
 * - On load, a kept one puts its files and masks back in the form (`fillUploads`).
 * - While one is kept and the reader is signed out, a provider sign-in (Google, Apple,
 *   Discord, X) comes back to this page instead of /agentic-chat (lib/auth/return-here.js).
 * - Once signed in, it is claimed (once, ever) and the form is submitted for them, so the
 *   normal submit path runs it with whatever is in the form now.
 *
 * Nothing runs while signed out, so a refresh or a cancelled sign-in only restores.
 */
export function usePendingRun({ slug, mounted, signedIn, busy, formRef, fillUploads, onFilesDropped }) {
  const [pending, setPending] = useState(null);
  const [ready, setReady] = useState(false);

  // A run kept before a page change (provider sign-in, refresh): restore its files.
  useEffect(() => {
    if (!mounted) return undefined;
    const record = peekRun(slug);
    if (!record) return undefined;
    let live = true;
    loadRunUploads(record).then((uploads) => {
      if (!live) return;
      if (Object.keys(uploads).length) fillUploads(uploads);
      if (record.filesDropped) onFilesDropped?.();
      setPending(record);
      setReady(true);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page and tool
  }, [mounted, slug]);

  // While it waits for a sign-in, a provider sign-in finishes back here.
  useEffect(() => (pending && !signedIn ? holdSignInReturn() : undefined), [pending, signedIn]);

  // Signed in with a run waiting: claim it (true once) and submit the form.
  useEffect(() => {
    if (!ready || !pending || !signedIn || busy) return;
    const mine = claimRun(slug, pending.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the claim is spent; clear it in the same pass as the submit
    setPending(null);
    setReady(false);
    if (mine) formRef.current?.requestSubmit();
  }, [ready, pending, signedIn, busy, slug, formRef]);

  const park = async (fields, values) => {
    const record = await parkRun({ slug, fields, values });
    setPending(record);
    setReady(Boolean(record));
  };

  return { park, waiting: Boolean(pending) };
}
