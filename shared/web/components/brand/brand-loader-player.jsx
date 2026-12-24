/**
 * The player half of BrandLoader. DO NOT IMPORT DIRECTLY — import
 * `./brand-loader`, which loads this module lazily so lottie-web and the
 * 188 KB animation land in one chunk that only these pages fetch.
 * Same split as components/chat/gen-loader-lottie-player.jsx.
 */

"use client";

import { Lottie } from "lottie-react";
import pixelBuild from "@/lib/auth/heyopen-pixel-build.lottie.json";

/* Read at load time and compared by identity: frozen at module scope so
   a re-render never reloads the animation. */
const FIT = { preserveAspectRatio: "xMidYMid meet" };
/* Frame 100 sits in the hold, where all 185 pixels are fully built. */
const STILL = [100, 101];

export default function BrandLoaderPlayer({ still = false }) {
  return (
    <Lottie
      src={pixelBuild}
      loop={!still}
      autoplay={!still}
      segment={still ? STILL : undefined}
      className="h-full w-full"
      rendererSettings={FIT}
    />
  );
}
