/**
 * The arcade loader's canvas host — client only, loaded lazily by
 * gen-loader-octa.jsx. Owns one game instance per mount and feeds it the
 * translated strings, the progress reading and the status line.
 *
 * ⚠️ THE GAME IS CREATED ONCE PER MOUNT, NOT PER RENDER. Strings, progress
 * and meta are pushed into the running instance by their own effects, so
 * a language switch or a new percentage never restarts a game in play.
 */

"use client";

import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { createOctaGame } from "@/lib/chat/octa-game";

/**
 * @param {object} props
 * @param {"image"|"video"} props.kind
 * @param {number|null} [props.progress] - 0–100, or null when not reported
 * @param {string} [props.meta] - e.g. "42% · ~8m remaining"
 */
export default function GenLoaderOctaCanvas({ kind, progress = null, meta = "" }) {
  const { t } = useTranslation("chat");
  const boxRef = useRef(null);
  const gameRef = useRef(null);

  /* ⚠️ EVERY KEY IS WRITTEN OUT LITERALLY, image and video both, so the
     extractor can see it. A key built from `kind` would never reach the
     locale files. */
  const strings = useMemo(() => {
    const video = kind === "video";
    return {
      title: t("chat:loader.octa.title", "HeyOpen creates. You play!"),
      subtitle: video
        ? t("chat:loader.octa.video.subtitle", "Enjoy a quick game while HeyOpen brings your Creative to life.")
        : t("chat:loader.octa.image.subtitle", "Enjoy a quick game while HeyOpen brings your Creative to life."),
      /* The reference's wording (reff/prethvi/octa-loader.zip, owner
         2026-12-16): "your Creative", "Your request" — the same text for
         image and video. Only the "HeyOpen" casing is ours (the reference
         writes "Heyopen"). The keys stay per kind so either can diverge
         again without new keys. */
      noticeTitle: video
        ? t("chat:loader.octa.video.noticeTitle", "Keep this window open")
        : t("chat:loader.octa.image.noticeTitle", "Keep this window open"),
      noticeBody: video
        ? t("chat:loader.octa.video.noticeBody", "Your request is being generated. Closing this window may interrupt generation, and used credits will not be refunded.")
        : t("chat:loader.octa.image.noticeBody", "Your request is being generated. Closing this window may interrupt generation, and used credits will not be refunded."),
      notice: video
        ? t("chat:loader.octa.video.notice", "Keep this window open. Closing may interrupt generation.")
        : t("chat:loader.octa.image.notice", "Keep this window open. Closing may interrupt generation."),
      aria: video
        ? t("chat:loader.octa.video.aria", "HeyOpen creates. You play! Keep this window open. Your request is being generated. Closing this window may interrupt generation, and used credits will not be refunded. Optional game: press Play, hold space to dive, press X for a shield.")
        : t("chat:loader.octa.image.aria", "HeyOpen creates. You play! Keep this window open. Your request is being generated. Closing this window may interrupt generation, and used credits will not be refunded. Optional game: press Play, hold space to dive, press X for a shield."),
      play: t("chat:loader.octa.play", "Play"),
      again: t("chat:loader.octa.playAgain", "Play again"),
      spotted: t("chat:loader.octa.spottedTitle", "Spotted!"),
      newBest: t("chat:loader.octa.newBest", "New best!"),
      vanish: t("chat:loader.octa.inkFull", "Ink full! Double tap for a shield"),
      hint: t("chat:loader.octa.hint", "Hold to dive · Release to rise"),
      deepest: (m) => t("chat:loader.octa.recordDive", "You dove {{metres}} m. Nobody saw you.", { metres: m }),
      score: (m, best) => t("chat:loader.octa.scoreDive", "You dove {{metres}} m · Best {{best}} m", { metres: m, best }),
      metres: (m) => t("chat:loader.octa.metres", "{{metres}} m", { metres: m }),
    };
  }, [t, kind]);

  /* The latest strings, for the create effect below without making it
     depend on them (a dependency would restart the game on a language
     switch). Written in an effect, never during render. */
  const stringsRef = useRef(strings);
  useEffect(() => {
    stringsRef.current = strings;
    gameRef.current?.setStrings(strings);
  }, [strings]);

  useEffect(() => {
    const game = createOctaGame(boxRef.current, { strings: stringsRef.current });
    gameRef.current = game;
    return () => {
      game.destroy();
      gameRef.current = null;
    };
  }, []);

  useEffect(() => {
    gameRef.current?.setProgress(
      typeof progress === "number" && Number.isFinite(progress) ? progress / 100 : undefined,
    );
  }, [progress]);

  useEffect(() => {
    gameRef.current?.setMeta(meta);
  }, [meta]);

  /* rounded-[inherit]: the game is clipped on the card's own curve, so
     no square corner of the canvas shows inside a rounded card. */
  return <div ref={boxRef} className="relative h-full w-full overflow-hidden rounded-[inherit]" data-octa-kind={kind} />;
}
