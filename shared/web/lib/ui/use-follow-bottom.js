/**
 * Keep a scrolling box at its bottom while content streams into it — the
 * chat's follow behaviour, for boxes that are not a chat thread.
 *
 * ⚠️ THE CHAT'S OWN PRIMITIVES, NOT A SECOND IMPLEMENTATION. Classic and
 * Agentic Chat follow a streaming answer through assistant-ui's
 * ThreadPrimitive.Viewport, whose hook is tied to a thread runtime and
 * cannot drive a plain element. It is built on three helpers that
 * `@assistant-ui/store/client` exports, and this uses exactly those:
 *
 *   observeContentResize  every change to what is inside (each token)
 *   isViewportAtBottom    "is the reader at the bottom" (1px tolerance)
 *   isUserScrollUp        a scroll UP the reader made, as opposed to the
 *                         position moving because the content grew
 *
 * Behaviour, as in the chat:
 *   - a run starting pins the box to its bottom;
 *   - while pinned, every content change jumps to the bottom (instant —
 *     smooth scrolling per token stutters);
 *   - scrolling up (or a wheel/trackpad gesture upward) stops following,
 *     so a reader is never pulled away from what they are reading;
 *   - reaching the bottom again resumes following.
 *
 * A box that does not overflow (the stacked phone layout, where the card
 * grows with its content) is untouched: setting scrollTop there is a no-op
 * and the page itself is never scrolled.
 *
 * ⚠️ A TEXTAREA NEEDS `text` (2026-12-17). Dictated words are written into
 * the message box's value, which neither adds nor resizes anything once
 * the box is at its max-height, so observeContentResize never fires and
 * the browser does not follow a value it did not type. Passing the box's
 * text follows each change while `running` (dictating) and only then:
 * typing and editing are never moved. With `text`, a finger swipe that
 * scrolls the box up also stops following (phones have no wheel). Without
 * it (the Tools result panel) nothing here changes.
 */
"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { isUserScrollUp, isViewportAtBottom, observeContentResize } from "@assistant-ui/store/client";

const metricsOf = (el) => ({ scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight });

/**
 * @param {{ current: HTMLElement | null }} ref - the scrolling element
 * @param {{ running?: boolean, text?: string }} [options] - running: true
 *   while a run streams (or the user dictates); a change to true re-pins the
 *   box. text: a textarea's value, followed while running (see above)
 */
export function useFollowBottom(ref, { running = false, text } = {}) {
  const following = useRef(true);
  const last = useRef(null);
  const followsText = typeof text === "string";
  /** Read by the content observer, which is set up once. */
  const runningRef = useRef(running);
  useLayoutEffect(() => {
    runningRef.current = running;
  }, [running]);

  // A textarea's new words: after the box has resized itself (layout effects of the input run first).
  useLayoutEffect(() => {
    if (!followsText || !running || !following.current) return;
    const el = ref.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    last.current = metricsOf(el);
  }, [followsText, running, text, ref]);

  // A new run starts at the bottom, like the chat's scrollToBottomOnRunStart.
  useEffect(() => {
    if (!running) return;
    following.current = true;
    const el = ref.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    last.current = metricsOf(el);
  }, [running, ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    last.current = metricsOf(el);

    const onScroll = () => {
      const current = metricsOf(el);
      const previous = last.current;
      last.current = current;
      if (isViewportAtBottom(current)) following.current = true;
      else if (previous && isUserScrollUp(previous, current)) following.current = false;
    };
    /*
     * ⚠️ A WHEEL UP STOPS FOLLOWING EVEN MID-GROWTH. isUserScrollUp only
     * counts a move made while the height stood still; a reader scrolling
     * up during a burst of tokens would otherwise be pulled back down by
     * the next one. The gesture itself is the intent.
     */
    const onWheel = (e) => {
      if (e.deltaY < 0) following.current = false;
    };
    // The same intent by finger: dragging down scrolls the box up.
    let touchY = null;
    const onTouchStart = (e) => {
      touchY = e.touches?.[0]?.clientY ?? null;
    };
    const onTouchMove = (e) => {
      const y = e.touches?.[0]?.clientY;
      if (touchY != null && y != null && y - touchY > 4) following.current = false;
    };
    /*
     * ⚠️ A TEXTAREA'S OBSERVER FIRES ON TYPING. React mirrors a controlled
     * textarea's value into its text node, which this sees as a content
     * change; following then would pull the box down mid-edit. With `text`
     * it follows only while running (dictating).
     */
    const stop = observeContentResize(el, () => {
      if (following.current && (!followsText || runningRef.current)) el.scrollTop = el.scrollHeight;
      last.current = metricsOf(el);
    });

    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: true });
    if (followsText) {
      el.addEventListener("touchstart", onTouchStart, { passive: true });
      el.addEventListener("touchmove", onTouchMove, { passive: true });
    }
    return () => {
      stop();
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
    };
  }, [ref, followsText]);
}
