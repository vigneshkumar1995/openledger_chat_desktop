/**
 * The families' names and blurbs (FAMILIES in lib/tools-hub/contract.js) in
 * the reader's language, for the AI Tools pages. The English here must stay
 * the same as the contract's; the contract keeps the English for the
 * server, search and structured data that read it directly.
 */
import { msg, tm } from "@/lib/i18n/msg";

const TEXT = Object.freeze({
  writing: { name: msg("tools:families.writing.name", "Write"), blurb: msg("tools:families.writing.blurb", "Drafts, rewrites, stories and emails") },
  image: { name: msg("tools:families.image.name", "Create images"), blurb: msg("tools:families.image.blurb", "Pictures, logos, art and designs") },
  photo: { name: msg("tools:families.photo.name", "Edit photos"), blurb: msg("tools:families.photo.blurb", "Remove, fix, upscale and restyle") },
  video: { name: msg("tools:families.video.name", "Video"), blurb: msg("tools:families.video.blurb", "Clips from text or a photo") },
  audio: { name: msg("tools:families.audio.name", "Audio"), blurb: msg("tools:families.audio.blurb", "Voices, podcasts, music and notes") },
  study: { name: msg("tools:families.study.name", "Study"), blurb: msg("tools:families.study.blurb", "Answers, solvers and PDFs") },
  business: { name: msg("tools:families.business.name", "Business"), blurb: msg("tools:families.business.blurb", "Slides, plans, charts and code") },
  life: { name: msg("tools:families.life.name", "Everyday life"), blurb: msg("tools:families.life.blurb", "Plans, trips and routines") },
  fun: { name: msg("tools:families.fun.name", "Fun and characters"), blurb: msg("tools:families.fun.blurb", "Names, roleplay and fortunes") },
  uncensored: { name: msg("tools:families.uncensored.name", "Uncensored AI"), blurb: msg("tools:families.uncensored.blurb", "Creative tools with fewer refusals") },
});

/** A family's name, translated; its English name when the id is unknown. */
export const familyName = (t, family) => (TEXT[family?.id] ? tm(t, TEXT[family.id].name) : (family?.name ?? ""));

/** A family's one-line blurb, translated. */
export const familyBlurb = (t, family) => (TEXT[family?.id] ? tm(t, TEXT[family.id].blurb) : (family?.blurb ?? ""));
