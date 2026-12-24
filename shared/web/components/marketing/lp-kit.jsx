/**
 * The landing design (components/landing/landing.css) as Tailwind classes,
 * for the marketing pages that are not the landing itself: /memory,
 * /private, /help, /privacy-policy and /terms. They sit in
 * app/(marketing)/layout.js like "/" and "/models", and these pieces give
 * them the landing's page layout and type:
 *
 *   page    #FBFAF8, Inter 15px, ink #0B0B0C
 *   wrap    1240px content width, 24px gutters (.wrap)
 *   section clamp(48px, 5.6vw, 80px) top and bottom (.sec)
 *   eyebrow 12px caps in #C2560F behind a pinging orange dot (.eb)
 *   heads   Inter Tight at light weights, tight tracking (.hero h1, .sec h2)
 *   buttons 44px pills: ink, ghost (white with the soft lift), orange (.btn)
 *   cards   white, 22px corners, the lift shadow
 *
 * Always light: the app's colour tokens follow its dark mode, so the
 * landing's literal colours are used here. Plain constants and server-safe
 * components, usable from client and server files alike.
 */
import "./lp-kit.css";

/* ---- colours ---------------------------------------------------- */
export const INK = "text-[#0B0B0C]";
export const INK2 = "text-[#55524E]";
export const INK3 = "text-[#8A857F]";
export const ACC = "text-[#F97316]";
export const ACCD = "text-[#C2560F]";
export const LINE = "border-[rgba(11,11,12,.08)]";
export const LINE2 = "border-[rgba(11,11,12,.14)]";
export const STONE = "bg-[#F3F1EE]";
export const LIFT = "shadow-[0_0_0_.5px_rgba(0,0,0,.12),0_1px_2px_rgba(0,0,0,.04),0_10px_24px_-14px_rgba(0,0,0,.14)]";

/* ---- frame ------------------------------------------------------ */
/** The page's <main>: put fontVariables beside it. */
export const PAGE = "relative overflow-x-clip bg-[#FBFAF8] font-(family-name:--lp-font-inter) text-[15px] leading-[1.55] text-[#0B0B0C] antialiased selection:bg-[rgba(249,115,22,.22)]";
export const WRAP = "mx-auto w-[min(1240px,calc(100%-48px))]";
export const SEC = "relative scroll-mt-20 py-[clamp(48px,5.6vw,80px)]";
/** First section under the fixed header. */
export const HERO = "relative pt-[clamp(48px,5.6vw,80px)] pb-[clamp(48px,5.6vw,80px)]";

/* ---- type ------------------------------------------------------- */
export const DISPLAY = "font-(family-name:--lp-font-tight)";
/** H1 without a size, for pages that set their own (help, legal). */
export const H1_BASE = `${DISPLAY} font-[330] leading-[0.98] tracking-[-0.045em] [text-wrap:balance]`;
export const H1 = `${H1_BASE} text-[clamp(42px,6.4vw,84px)]`;
export const H2 = `${DISPLAY} font-[350] text-[clamp(32px,4.3vw,56px)] leading-[1.03] tracking-[-0.038em] [text-wrap:balance]`;
export const H3 = `${DISPLAY} font-normal text-[clamp(21px,1.9vw,25px)] leading-[1.12] tracking-[-0.025em] [text-wrap:balance]`;
export const H4 = `${DISPLAY} font-normal text-[19px] leading-[1.2] tracking-[-0.02em]`;
export const LEAD = `max-w-[620px] mt-5 ${INK2} text-[clamp(16px,1.35vw,18px)] leading-[1.6] [text-wrap:balance]`;
export const SUB = `max-w-[560px] mt-3.5 ${INK2} text-[16.5px] leading-[1.6] [text-wrap:pretty]`;
export const BODY = `${INK2} text-[14.5px] leading-[1.6]`;
/* Document pages (help, privacy policy, terms): the same type, a reading scale.
   A smaller title than a marketing hero, section headings in the home h2 style,
   and body one step above the home 15px for long reading. */
export const DOC_H1 = `${H1_BASE} text-[clamp(40px,5vw,64px)]`;
export const DOC_H2 = `${DISPLAY} font-[350] text-[clamp(26px,2.6vw,34px)] leading-[1.1] tracking-[-0.038em] text-[#0B0B0C] [text-wrap:balance]`;
export const DOC_BODY = `${INK2} text-[16px] leading-[1.7]`;
export const CAPS = "text-xs font-semibold uppercase tracking-[.1em]";

/* ---- buttons ---------------------------------------------------- */
const BTN = "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-[14.5px] font-medium no-underline transition-[background,color,box-shadow,transform] duration-200 active:scale-[.98]";
export const BTN_INK = `${BTN} bg-[#0B0B0C] text-white hover:bg-[#2A2A2E] hover:shadow-[0_12px_24px_-12px_rgba(0,0,0,.5)]`;
export const BTN_GHOST = `${BTN} bg-white ${INK} ${LIFT} hover:bg-[#F3F1EE]`;
export const BTN_ACC = `${BTN} bg-[linear-gradient(135deg,#F97316,#FF9A4D)] text-white shadow-[0_12px_26px_-12px_rgba(249,115,22,.7)] hover:shadow-[0_16px_30px_-12px_rgba(249,115,22,.85)]`;

/* ---- surfaces --------------------------------------------------- */
export const CARD = `rounded-[22px] bg-white ${LIFT}`;
export const PILL = `inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[12.5px] font-medium ${INK2} ${LIFT}`;
export const TAG = "inline-flex items-center rounded-full bg-[#F97316] px-2.5 py-0.5 text-[11.5px] font-semibold text-white";

/** The landing's eyebrow (.eb): caps in the dark orange behind a pinging dot. */
export function Eyebrow({ children, className = "" }) {
  return (
    <p className={`mb-3.5 inline-flex items-center gap-2 ${CAPS} ${ACCD} ${className}`}>
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-[#F97316] animate-[lpk-ping_2.4s_infinite] motion-reduce:animate-none" />
      {children}
    </p>
  );
}

/** A section head (.sh): eyebrow, h2 and sub, left or centred. */
export function SectionHead({ eyebrow, title, sub, center = false, aside = null, className = "" }) {
  return (
    <div
      className={`mb-[clamp(24px,3vw,36px)] flex flex-wrap gap-x-10 gap-y-5 ${
        center ? "flex-col items-center text-center" : "items-end justify-between"
      } ${className}`}
    >
      <div className={center ? "flex flex-col items-center" : "max-w-[760px]"}>
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <h2 className={H2}>{title}</h2>
        {sub ? <p className={`${SUB} ${center ? "mx-auto" : ""}`}>{sub}</p> : null}
      </div>
      {aside}
    </div>
  );
}

/** A hairline between sections. */
export function Hairline({ className = "" }) {
  return <div aria-hidden="true" className={`h-px w-full bg-[rgba(11,11,12,.08)] ${className}`} />;
}
