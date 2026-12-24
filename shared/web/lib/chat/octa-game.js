/**
 * Octa: Ink & Vanish — the arcade loader for image and video generation.
 * ------------------------------------------------------------------
 * Ported from the supplied reference: first reff/octa-loader.zip
 * (2026-12-12), then its redesign reff/prethvi/octa-loader.zip
 * (2026-12-15) — system font, a "HeyOpen creates. You play!" idle screen,
 * a notice card, pill HUD counters, a rounded orange Play button, rounded
 * walls and a smaller searchlight eye — then reff/octa-loader_1.zip
 * (2026-12-15, later): progress runs around the card's EDGE instead of a
 * top bar and header, and the full-ink power is a SHIELD (an orange ring
 * and speed lines; Octa stays solid) instead of an ink cloud. A
 * self-contained <canvas> game with no dependencies: Octa swims right to
 * left, hold to dive, collect three ink drops, double tap (or X) for a
 * shield that breaks a wall and gets past an eye.
 *
 * 2026-12-16 — reff/prethvi/octa-loader.zip (the third redesign): a
 * GREYSCALE interface (the Play button, progress bar and notice card
 * take the text colour, the card is neutral), violet ink drops and a
 * cyan shield, everything smaller (15px title, 92×28 Play button, a
 * 68-unit centred notice card), and progress back as a short bar at the
 * top of the idle screen instead of the line around the edge. The box
 * is a 1:1 square of at most 400px (OCTA_BOX in gen-loader-octa.jsx).
 *
 * ⚠️ WHAT WAS LEFT OUT OF THE REFERENCE, ON PURPOSE (owner decisions,
 * 2026-12-12, reaffirmed for the redesign 2026-12-15):
 *
 *   • THE IMAGE REVEAL. The reference owns the finished picture
 *     (`setImage` → a "View your image · 3" countdown → a circular
 *     wipe). Here the result is rendered by the chat's own media
 *     components, and the owner chose an INSTANT swap: the card that
 *     holds this game unmounts the moment the media part lands. So
 *     there is no `setImage`, no countdown, no wipe.
 *   • THE FAILED STATE AND ITS "Try again" BUTTON. MediaProgressCard
 *     draws its own failed panel, and nothing here could re-run a
 *     generation.
 *   • (The notice wording follows the reference again since 2026-12-15:
 *     "Keep this window open …". The caller still supplies it —
 *     `notice`, `noticeTitle`, `noticeBody` — so it is translated.)
 *   • THE TIMED FAKE PROGRESS (`expectedSeconds` / est()). See
 *     frameBar() below.
 *   • THE COLLAPSIBLE NOTICE CHIP. The reference defines one but never
 *     draws it (its idle screen always shows the full card), so only the
 *     card was ported.
 *
 * ⚠️ WHAT CHANGED VISUALLY: the reference's amber shard colour
 * (#ffc23d) is the brand orange (amber is banned app-wide); backgrounds
 * and ink follow the app's surface/text tokens, light and dark.
 *
 * Every visible string comes from the caller (`opts.strings`) so it can
 * be translated.
 *
 * @param {HTMLElement} root - sized by the caller; the canvas covers it.
 * @param {{ strings: OctaStrings }} opts
 * @returns {{ setStrings(s: OctaStrings): void, setProgress(p?: number): void,
 *   setMeta(text?: string): void, setTheme(t?: "light"|"dark"|"auto"): void,
 *   destroy(): void }}
 *
 * @typedef {object} OctaStrings
 * @property {string} title - "HeyOpen creates. You play!"
 * @property {string} subtitle
 * @property {string} play
 * @property {string} again
 * @property {string} noticeTitle - the idle card's heading
 * @property {string} noticeBody - the idle card's text
 * @property {string} notice - the one-line notice while playing
 * @property {string} spotted
 * @property {string} newBest
 * @property {(m: number) => string} deepest
 * @property {(m: number, best: number) => string} score
 * @property {(m: number) => string} metres
 * @property {string} vanish - "Ink full! Double tap for a shield"
 * @property {string} hint - "Hold to dive · Release to rise"
 * @property {string} aria
 */

/* The supplied Octa sprite (110×111 PNG, body on top, legs strip below). */
const OCTA = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAG4AAABvCAYAAAANB/VeAAAMA0lEQVR42u1dvW7bSBAeEiyEXJcyB7jUE6gyVbi4OvATGAcXRqBKlZBHCFSpMgIVxsFPELi+woXpik+g0sBdme4CdbpC2s3ucn9mf2ZJKSIgIFYkkbuz883/DMD5Ol/nK99VHNsDv3x8v8txn/r2Borr1WD3pzomou2+zXf1bJ3lXkt4hN23+W6oxCvOBHNfr//+KM6EC4DCRbsdxLMtJyP+7+nT9+KXJtzu21wiVAxniRuLvcRDsZyM0IdkORlBfXvzcyMzQ2pxjBDY3N8BbJ5pHmp8Bc3DozenN/d3WYnXq3LCNsiHm+rbGzqiAQBsnqGeXuz/3W7O5oAow3xlFimHIbnPV+ZSc2CVU441D4/ORWuJ1AfRVO6TTIW33pWmLBx3+eHdDiXsNZs05KtebXozJUpqTjtVojF0cGmyqtZ8FBxnk2dcnaaEwfGV1rygkJnNy5sVOlPLvIKK00zyrLm/yyO3DEQjVXgOyoxu3cvJKKnRXuSSaVk4zCB/2L3VTW3mYxoItXBfKplXUntC+EZOL/Jph+MribPYvevpxU+OFz7XvLx1XuJvhEQWTLIvVXSjTM1pKjwtJyOyky1BlLDZku2FMC0W7bbzqmdrmXiHe9SrzZ6bbYQ9HBId8RbtNgnxSnLIyqAt1rM1LNqtlyfGpDCJmqJIPHYPyafq4EpK4pWptEedXJNgKbEMUWVYCoOYyWDReczupzMBMH5WE/EGwXFW7ZEAFlN5LEwcqr6v3k8irCAnTRCqHoRBEE6njHBVO1IZcckUxgnqxoh/i9yi/t353mwN9WrDCbWcjDprqGdrLaex79SztVa5Ublu0W5h922+e/n4fhdipBckaj9WrrHFqQQ22GDst1WY1Kn4GIOY3VfnuhLXwf5fNCtEKDTdS90Lk4ssxDgvU3KaGlzEGMg6Ic82RlUW2OaIMKxuGOdCVfVHGN/N/R1/iRuu3r++vdm/Dp8RObSZj+XPR5gVkCM6wE8XFh6Fz9WztWQyiBuklaGb5/0GO2QR+5zt3pj369sbgHbdUUh+/vZG0qDr6QWP5TUPj/z9Zj52enTICaduWohXpLm/44toXt46EKsuUOIUMeRi2wyfZxpf6T+/eYZmPubczA/I5pm/J8owSY6qYiORE6IMhUnd6bbC4mrTURRg86yFFXETGFw28zE0D4/ybzCjWCBaiN3I7+fY1Hp6sYfg+Zhzj4oOKnRSXWWowRvCnS7MZ7+rk5NM21ONYEkxCTRBGDEgINDKZfCB6Dat1fScIdBZ5sgkljQr9pAHLtQqFwon6uWKAk99pTcoUXKbKWFDp8sP73aXH97tsPtbpIhko0wAixxyqfS5IwspQjuu/bBFzzERhCjC+W6oau9I3xcIe6wR8VRpD+SECwmKig+swptI2OCIApHdFKWteiJQHsL5LkB5YJVAOrMgVfoAEKSkx0C4ieswhCuj0r1DHlhQPHQcEgyRCZ3P4OFcx4R3ji7Ly0vL9IVD4VWvNtBnNY/oWOYRdKJah2iojFYgDpAZAreYfEYYQOoeal0aWYeByv5qBw5uJF+XVAhnpfZgYCA59FDCKVWk/lQ6NniFYXxJ9zwAAJtX5yGqZ2syG7SKKYlyYXn0A1vyFI1E+/J1UIdu0W5hCY/J7dIqJsyvBhV134l5YNuJlsquOKEv81FkfAnNvbxW0wFbtFtobq+Scl2Vq74tRXmTJPhzEslCPH7IvlzC8vMnI/E4bDoO8j7j+Ue8VhlbOM85w4PzbFrjYIjmWsMff6ILXHSuQFfbjiJXtwOUhmUr0jgCYknPbOG+jsfIoi2b8lFKW/gmpVFryn7yhaRjueovX+lSFE0yzsVpxiQcR9H7ot0CtOuuA5lpj6t1vvzMY+Hch0eemCVyXuFbo20VsJrcfWOyrCEqMHT1PhVsSrJfdbwfEqE6QWYBNisM0dBGJMtTFFPboEsUniB04Dwxi4o6A7gv2ARFWeHhqyk4M8vA5WQ2qrIxoQuENqmt8DlChSRnK5EyR9DQWCvNPPwnopA4teqEPtYSU3YEiRJqtA9yDHkkiYz1lM7u0glzhBtL5nk5cZjMHh1wCVxKTY5MZipRglyyuTzJE6tRv+vZGmDzmvw+qmJFcZ9fhnAqpzX//BfdUhHTMrH557+96ZQhjaICOH15UZ/guqohZP5iIttRXJFBri7aLcDvv0myj1LW9Q+Vv4o5cJZx5+tMOCBsuk1sEpymOfD3X3ovkOb92Puo3pBcEY0qqLQ2pqNCj8QjC5gm9pToGsZ5cVzz8BiVF68+kLZuvDel6BWaz5+8jOXm86f9dzKYMK6UxAqrSnuVPbHiPqH2bWh+SW4kt2sA8CyNJlb1dQFUADkCXqk56ykShHScNpRpHdzGGowSc6VN2fBOFiquV4U2lIOBTNZ+UIRBR3vAvvMhoSdXHIlyUlyvCjWNgUOfZcNFTrPlnVC2kYAj86k2t/YaCFOrqMrXdWRq++QzWOFoCvF7iL2x3s3Tpx8ATyt/5cQUO7P5/pJyEpNDmWDN9OxatPB9ps2rUTkLhc+CYqSKd2qfoSqH1JgVAqC25nGdCiVf+1BTjmVrjIrtpOeEyunT9yIl8aw5KZCx+H58yc0AVgqF6cFCmQ3w+u+PorheQTKXV2y/fJZ05DK4tRtEqLrb2ieagrJUXWh9xUwR05/S1Aw0OOfSUshI6cISK2t0nVyDckkMFatix8CYQRJorVKHu6ZOQ2gvieoLtWmahN4KEQ4pD81yMkrmQUraIZa1kGcdVEMzn3VcW8/WUP/xJ4mvsP7yNY1GLPg/ddyW0jdbpGikbdKaUALawG22LkFDTU831cTpFByXgZ1lto6tq55vz39sZapYA869Oj0QkyGAq3F3SC8TcsK5pldhcN3kTcH258rOhYh2GTZui9XUixxTrLy4TgOdNuKxjenD/+msI7y90YqRFOPIilxz42KhM3dnvFjXWWqZRqKcqA/jGq+Jhc+OvSemQyRqA5+8fb8wRKn3iY0Yl5f4YJjPxyouQ+FA0c/pUzcfS8TCBXs+Hmyshz2UmJIGqSFk7kuUybZ2F1hk8JF/BVVUgBfoR0KaiZhD6NlMwfVYSC1CiCZuJmrwkGczNTjVJFkkEumSg5yEMxHN1TjbZCynGsp3TMTpZGmZMuQiphgX6HYZHtDkAyGnSlgpOItI09DtmQ02K0w3IcocEbY4NZB57IRMsWf1bA0vH9/vdJxXoRQM357J04t9f0YlYKjzJJiUDfb9IRT5SxMgFWjTRjICiMb2DKsLVNR1bxJBfOa2ifPlDHkq2XI0Lb+tJVLos3h8rwz6IbFNu63JDNUUDt3v9ND7P8XMcshVSty8vMkp0y2i86mhO17M0Im+CKUm+WDbF3cagrdxXdLLFAbnot3y6cHSgD/GmQbcjhnFwuarZpd/rO2+snat5+aARqZ94z08SQnnMQJl0W45wSjmhKfUOFPAlutw2Z43dC2Vc1HsBqt1ss2NGqSg6dIg1TWEttSIdKHtczPfwggSUEBaYTZfp/KGGs7Bck0nX0PVb6Fej68R3rzgmyGGaN6Ecg/rkO7z/TKEe0zKiDoHW5sUSzFiLOAgqPNW1b9RCpLlvrbOg7r3fYnecXnZjGQV6lT/pASBSpvfWCiy+UK9f9vWddx34KCwThGhJBQIiJB4lVlNn74X8LRyRrBRdp/OAE882XAQJVvCOqU2vZZEX1M+io4WXlBpioEtJyN7sDOxdqbO+E4iL/uoR9fsiy1kg8kOKGLyTYzDHVJwgIPTQmeoumbPSTN7EnGyes8UmV4lSTeDSM4zcRoT+KFEwxi73kpKwD1T/H5JVh4bNNHjyqo9xg6SNcUaKXq8MK8JVXiqoMyj9Bnujm0EGjLCWncYRLiyKWOh0O9Knx9EJjM2R6XDMRG5KM4hFh5ztjEHEHMIJU9TQDpCL7UDPiloWKzHeGdsXSB8Ng+7BpvG55N7OrgU9JTZxXyES+QUYp+THmzDOq7Y6hxSwsUSz5gGgBy/meqkp56blzL1nCx1obheFaaCR0yQki1SrHgVF67KU1PNduwaUnDecjIiIRoJx5nS2DEltVSLpFS8ckFjVsKdyqWrdw9pdnC+zhf8D5Jw09+AariaAAAAAElFTkSuQmCC";

/** Brand orange (`--color-brand`): only the one shard colour that was amber. */
export const OCTA_BRAND = "#f16622";

/** The ink drops and the full-ink counter (violet), and the shield (cyan). */
export const OCTA_INK = "#7c5cff";
export const OCTA_SHIELD = "#22c7e8";
const SHIELD_RGBA = (a) => `rgba(34,199,232,${a})`;

/* Shard colours: violet ink, cyan, pink — and brand orange where the
   reference has amber (#ffc23d), which is banned app-wide. */
const COLORS = [OCTA_INK, OCTA_SHIELD, "#ff6fa5", OCTA_BRAND];

/* Backgrounds and ink follow the app tokens (app/globals.css):
   light surface #fff → sunken #f1f1f1, text #262626;
   dark surface #18181b → canvas #09090b, text #dcdcdc.
   card/line are the 2026-12-16 reference's neutral notice card and HUD
   pills (no orange tint any more). */
const THEMES = {
  light: { top: [255, 255, 255], low: [241, 241, 241], deep: [160, 159, 156], ink: "#262626", halo: "#fff", dim: "rgba(0,0,0,.18)", track: "rgba(0,0,0,.08)", veil: "rgba(255,255,255,.78)", bar: "#111", edge: "#111", stripe: "#555", faint: "rgba(0,0,0,.05)", cloud: "rgba(20,20,30,.22)", card: "rgba(0,0,0,.04)", line: "rgba(0,0,0,.14)", sub: "#5d626d", c0: "rgba(0,0,0,.17)", c1: "rgba(0,0,0,0)", eye: "#fff" },
  dark: { top: [24, 24, 27], low: [15, 15, 17], deep: [4, 4, 5], ink: "#dcdcdc", halo: "#18181b", dim: "rgba(255,255,255,.2)", track: "rgba(255,255,255,.1)", veil: "rgba(9,9,11,.8)", bar: "#000", edge: "#8b8b93", stripe: "#4a4a52", faint: "rgba(255,232,170,.07)", cloud: "rgba(220,220,225,.18)", card: "rgba(255,255,255,.06)", line: "rgba(255,255,255,.14)", sub: "#a3a8b5", c0: "rgba(255,232,170,.26)", c1: "rgba(255,232,170,0)", eye: "#eceef5" },
};

const SANS = "system-ui,-apple-system,Segoe UI,sans-serif";

/** Namespaced so it cannot collide with anything else in storage. */
export const OCTA_BEST_KEY = "heyopen-octa-best";

/** What a mount gets when there is no 2D canvas to draw on. */
const INERT = Object.freeze({ setStrings() {}, setProgress() {}, setMeta() {}, setTheme() {}, destroy() {} });

const media = (q) => (typeof matchMedia === "function" ? matchMedia(q) : { matches: false });

export function createOctaGame(root, opts = {}) {
  const cv = document.createElement("canvas");
  /* ⚠️ NO CONTEXT, NO GAME — AND NO CRASH. getContext can return null
     (a lost GPU context, too many live canvases, jsdom in the tests), and
     a throw here would take the whole generation card down with it. The
     card's own status text still says what is happening. */
  let c = null;
  try { c = cv.getContext("2d"); } catch { c = null; }
  if (!c) return INERT;
  cv.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;user-select:none;-webkit-user-select:none;outline:none;border-radius:inherit";
  cv.tabIndex = 0;
  cv.setAttribute("role", "application");
  cv.dataset.octaGame = "";
  /* ⚠️ NO BROWSER FOCUS OUTLINE — IT WAS THE BLACK BORDER (2026-12-12,
     reported with a recording). Pressing Play focuses the canvas so
     Space/X reach it, and the browser then drew its default outline: a
     thick black SQUARE inside a ROUNDED card, which left a gap at every
     corner. The outline is off; keyboard users get this ring instead —
     rounded with the card (border-radius: inherit) and shown only when
     focus arrived from the keyboard, never from a click or tap. */
  const ring = document.createElement("div");
  ring.style.cssText =
    "position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:inset 0 0 0 2px currentColor;opacity:0;transition:opacity .15s";
  ring.dataset.octaRing = "";
  root.append(cv, ring);

  const sprite = new Image();
  sprite.src = OCTA;
  const still = media("(prefers-reduced-motion: reduce)").matches;
  const scheme = media("(prefers-color-scheme: dark)");

  let L = opts.strings;
  let mode = "auto";
  let T = THEMES.light;
  let shown = "";
  let meta = "";

  /* "auto" follows the app's <html class="dark">, then the system. Read
     every frame, so a theme toggle mid-game repaints at once. */
  function applyTheme() {
    let m = mode;
    if (m === "auto") {
      const h = document.documentElement;
      m = h.classList.contains("dark") ? "dark"
        : h.dataset.theme === "light" || h.dataset.theme === "dark" ? h.dataset.theme
        : scheme.matches ? "dark" : "light";
    }
    if (m === shown) return;
    shown = m;
    T = THEMES[m] || THEMES.light;
    cv.dataset.octaTheme = m;
    ring.style.color = T.ink; // the keyboard focus ring is greyscale too
  }

  let best = 0;
  try { best = +localStorage.getItem(OCTA_BEST_KEY) || 0; } catch { /* storage blocked */ }

  let W = 320, H = 320, S = 1, dpr = 1;
  let state = "idle", clock = 0, run, hold = false, lastTap = -1, progress, visible = true, raf, prev = 0;
  /* The drawn fill eases towards the real reading instead of jumping. It
     only ever chases `progress`; with no reading it is not used at all. */
  let pv = 0;

  function reset() {
    run = { t: 0, y: H / 2, vy: 0, ink: 0, ghost: 0, next: 20, n: 0, m: 0, items: [], bits: [], dist: 0 };
  }
  function resize() {
    const w = root.clientWidth || 320, h = root.clientHeight || 320;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    S = Math.min(w, h) / 320; W = w / S; H = h / S;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    if (run) run.y = Math.min(run.y, H - 40);
  }

  const ramp = () => Math.min(1, run.t / 30);

  function spawn() {
    const x = W + 40, safe = run.t < 1;
    run.n++;
    if (safe || run.n % 4 === 0) {
      for (let i = 0; i < (safe ? 1 : 2); i++) run.items.push({ k: "drop", x: x + i * 30, y: 60 + Math.random() * (H - 120) });
      run.next = safe ? 90 : 110;
      return;
    }
    run.m++;
    const k = ramp();
    const high = run.m === 1 ? false : run.m === 2 ? true : Math.random() < 0.5;
    if (run.t < 12 || Math.random() < 0.55) {
      const h = H * (0.18 + Math.random() * (0.06 + 0.2 * k) + 0.06 * k);
      run.items.push({ k: "bar", x, y: high ? 0 : H - h, w: 26, h });
    } else {
      run.items.push({ k: "eye", x, y: high ? 52 : H - 30, dir: high ? 1.5708 : -1.5708, ph: Math.random() * 6 });
    }
    run.next = 380 - 180 * k;
  }

  const coneAngle = (e) => e.dir + Math.sin(run.t * Math.min(2.6, 1.3 + run.t / 40) + e.ph) * 0.6;
  const coneLen = () => H * 0.5;

  function shatter(x, y, h) {
    for (let i = 0; i < 26; i++) run.bits.push({ x: x + Math.random() * 26, y: y + Math.random() * h, vx: -40 + Math.random() * 200, vy: -120 + Math.random() * 240, life: 1, col: COLORS[i % 4], s: 4 + (i % 3) * 2 });
  }

  function step(dt) {
    clock += dt;
    if (typeof progress === "number") pv += (progress - pv) * Math.min(1, dt * 4);
    if (state !== "playing") return;
    const ox = W * 0.22, speed = 130 + 130 * ramp();
    run.t += dt;
    run.vy = Math.max(-170, Math.min(170, run.vy + (hold ? 620 : -520) * dt));
    run.y += run.vy * dt;
    if (run.y < 28 || run.y > H - 28) { run.y = Math.max(28, Math.min(H - 28, run.y)); run.vy = 0; }
    run.ghost = Math.max(0, run.ghost - dt);
    run.dist += speed * dt;
    run.next -= speed * dt;
    if (run.next <= 0) spawn();

    for (const it of run.items) {
      it.x -= speed * dt;
      if (it.k === "drop") {
        if (!it.gone && Math.hypot(it.x - ox, it.y - run.y) < 28) { it.gone = true; run.ink = Math.min(3, run.ink + 1); }
        continue;
      }
      if (it.k === "bar") {
        const nx = Math.max(it.x, Math.min(ox, it.x + it.w)), ny = Math.max(it.y, Math.min(run.y, it.y + it.h));
        if (!it.gone && Math.hypot(nx - ox, ny - run.y) < 12 + 7 * ramp()) {
          if (run.ghost > 0) { it.gone = true; shatter(it.x, it.y, it.h); } else return caught();
        }
      } else if (run.ghost <= 0) {
        /* The redesign's smaller eye has a smaller body and a narrower beam. */
        const d = Math.hypot(ox - it.x, run.y - it.y);
        let a = Math.atan2(run.y - it.y, ox - it.x) - coneAngle(it);
        a = Math.atan2(Math.sin(a), Math.cos(a));
        if (d < 20 || (d < coneLen() + 10 && Math.abs(a) < 0.22)) return caught();
      }
    }
    run.items = run.items.filter((i) => !i.gone && i.x > -140);
    for (const b of run.bits) { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; }
    run.bits = run.bits.filter((b) => b.life > 0);
  }

  const metres = () => Math.floor(run.dist / 20);
  function caught() {
    state = "spotted"; hold = false;
    run.record = metres() > best;
    if (run.record) { best = metres(); try { localStorage.setItem(OCTA_BEST_KEY, String(best)); } catch { /* storage blocked */ } }
    run.at = clock;
    cv.dataset.octaState = state;
  }

  /* `maxWidth` keeps long translations inside the card: canvas narrows
     the glyphs rather than letting a line run off the edge. */
  function text(s, y, size = 13, weight = 400, col = T.ink) {
    c.font = `${weight} ${size}px ${SANS}`;
    c.textAlign = "center";
    c.lineWidth = 4; c.strokeStyle = T.halo; c.lineJoin = "round";
    c.strokeText(s, W / 2, y, W - 24); c.fillStyle = col; c.fillText(s, W / 2, y, W - 24);
  }
  /** Word-wrap for the subtitle and the notice body (measured in the current font). */
  function wrap(str, maxW) {
    const out = [];
    let line = "";
    for (const w of String(str || "").split(" ")) {
      /* A "word" wider than the line (Japanese and Chinese have no
         spaces) breaks between characters instead of being squeezed. */
      if (c.measureText(w).width > maxW) {
        for (const ch of (line ? " " : "") + w) {
          if (c.measureText(line + ch).width > maxW && line) { out.push(line); line = ch.trim(); } else line += ch;
        }
        continue;
      }
      const t = line ? line + " " + w : w;
      if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
    return out;
  }
  function drop(x, y, r) {
    c.beginPath(); c.moveTo(x, y - r * 1.7);
    c.quadraticCurveTo(x + r, y - r * 0.6, x + r, y);
    c.arc(x, y, r, 0, Math.PI);
    c.quadraticCurveTo(x - r, y - r * 0.6, x, y - r * 1.7);
    c.fill();
  }
  function octa(x, y, tilt, alpha) {
    c.save(); c.translate(x, y); c.rotate(tilt); c.globalAlpha = alpha; c.imageSmoothingEnabled = false;
    const legs = still ? 0 : Math.sin(clock * (hold ? 14 : 6)) * 2;
    if (sprite.complete) {
      c.drawImage(sprite, 0, 86, 110, 25, -27 - legs / 2, 15, 54 + legs, 12 - legs / 2);
      c.drawImage(sprite, 0, 0, 110, 87, -27, -27, 54, 43);
    }
    c.restore();
  }

  /* roundRect is missing before Safari 16 / Chrome 99: square corners then. */
  function rrect(x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
  }

  /**
   * The notice card on the idle screen, as the 2026-12-16 reference draws
   * it: neutral, centred, a title and a wrapped body (at most three
   * lines). The words are the caller's.
   */
  function card() {
    const x = 16, w = W - 32, top = H - 78;
    c.fillStyle = T.card; c.strokeStyle = T.line; c.lineWidth = 1;
    rrect(x, top, w, 68, 12); c.fill(); c.stroke();
    c.textAlign = "center"; c.fillStyle = T.ink; c.font = `600 10.5px ${SANS}`;
    c.fillText(L.noticeTitle, W / 2, top + 20, w - 24);
    c.font = `9px ${SANS}`; c.fillStyle = T.sub; c.globalAlpha = 0.85;
    wrap(L.noticeBody, w - 24).slice(0, 3).forEach((l, i) => c.fillText(l, W / 2, top + 36 + i * 12, w - 24));
    c.globalAlpha = 1;
  }

  /** The one-line notice while playing or spotted. */
  function notice() {
    c.font = `10px ${SANS}`; c.textAlign = "center"; c.lineJoin = "round";
    c.lineWidth = 4; c.strokeStyle = T.halo; c.strokeText(L.notice, W / 2, H - 10, W - 24);
    c.globalAlpha = 0.65; c.fillStyle = T.ink; c.fillText(L.notice, W / 2, H - 10, W - 24); c.globalAlpha = 1;
  }

  /* The reference's 92×28 pill in the text colour (92 for "Play", wider
     for "Play again" — measured here, so a longer translation still fits). */
  const PB = { w: 92, h: 28, x: 0, y: 0 };
  function playBtn(y, label) {
    c.font = `700 12px ${SANS}`;
    PB.w = Math.max(92, Math.ceil(c.measureText(label).width) + 52);
    const x = W / 2 - PB.w / 2, y0 = y - PB.h / 2, p = still ? 0 : Math.sin(clock * 3) * 1;
    PB.x = x; PB.y = y0;
    c.save(); c.shadowColor = "rgba(0,0,0,.28)"; c.shadowBlur = 10 + p * 3; c.shadowOffsetY = 3;
    c.fillStyle = T.ink; rrect(x - p / 2, y0 - p / 2, PB.w + p, PB.h + p, 14); c.fill(); c.restore();
    c.fillStyle = T.halo;
    c.beginPath(); c.moveTo(x + 18, y - 5); c.lineTo(x + 18, y + 5); c.lineTo(x + 26, y); c.fill();
    c.font = `700 12px ${SANS}`; c.textAlign = "left"; c.fillText(label, x + 34, y + 4);
  }

  /**
   * Progress as the reference's short bar at the top of the idle screen
   * (2026-12-16): 120 × 4, in the text colour, with a moving sheen.
   *
   * ⚠️ PROGRESS IS NEVER INVENTED. The reference paces a fake fill on a
   * timer (`expectedSeconds`, ~20 s) when nothing is reported. Image jobs
   * report nothing, so that would be a made-up number on every image.
   * With a real reading the bar fills to it; with none, a short segment
   * slides back and forth and no number is drawn anywhere.
   */
  function frameBar() {
    const w = 120, h = 4, x = W / 2 - w / 2, y = 14;
    c.save();
    c.fillStyle = T.track; rrect(x, y, w, h, 2); c.fill();
    const known = typeof progress === "number";
    if (!known && still) { c.restore(); return; }
    const seg = w * 0.3;
    const fx = known ? x : x + (0.5 - 0.5 * Math.cos(clock * 2)) * (w - seg);
    const fw = known ? Math.max(h, w * Math.min(1, pv)) : seg;
    rrect(fx, y, fw, h, 2); c.clip();
    c.fillStyle = T.ink; c.fillRect(fx, y, fw, h);
    if (known && !still) {
      const sx = x + ((clock * 80) % (fw + 40)) - 40, g = c.createLinearGradient(sx, 0, sx + 40, 0);
      g.addColorStop(0, "rgba(128,134,150,0)"); g.addColorStop(0.5, "rgba(128,134,150,.75)"); g.addColorStop(1, "rgba(128,134,150,0)");
      c.fillStyle = g; c.fillRect(sx, y, 40, h);
    }
    c.restore();
  }

  /** The caller's real reading ("42% · ~8m remaining") above the idle title; nothing when there is none. */
  function metaLine() {
    if (!meta) return;
    c.font = `600 11px ${SANS}`; c.fillStyle = T.sub; c.textAlign = "center";
    c.fillText(meta, W / 2, 34, W - 32);
  }

  function scene() {
    const depth = state === "idle" ? 0 : Math.min(1, run.t / 60);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `rgb(${T.top})`);
    g.addColorStop(1, `rgb(${T.low.map((v, i) => Math.round(v + (T.deep[i] - v) * depth))})`);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = T.dim; c.lineWidth = 1.5;
    const flow = still ? 0 : clock;
    for (let i = 0; i < 9; i++) {
      const x = (((i * 97 - (run.dist || flow * 14) * 0.3) % (W + 40)) + W + 40) % (W + 40) - 20;
      const y = H - (((flow * (12 + (i % 3) * 7) + i * 53) % (H + 20)));
      c.beginPath(); c.arc(x, y, 2 + (i % 3), 0, 7); c.stroke();
    }

    if (state !== "idle") {
      for (const it of run.items) {
        if (it.k === "drop") { c.fillStyle = OCTA_INK; drop(it.x, it.y, 7); }
        else if (it.k === "bar") {
          c.fillStyle = T.bar; rrect(it.x, it.y, it.w, it.h, 7); c.fill();
          c.strokeStyle = T.edge; c.lineWidth = 1; c.stroke();
          c.fillStyle = T.stripe;
          for (let y = it.y + 8; y < it.y + it.h - 6; y += 12) { rrect(it.x + 6, y, it.w - 12, 3, 1.5); c.fill(); }
        } else {
          const a = coneAngle(it), len = coneLen();
          const cg = c.createRadialGradient(it.x, it.y, 6, it.x, it.y, len);
          cg.addColorStop(0, T.c0); cg.addColorStop(1, T.c1);
          c.globalAlpha = run.ghost > 0 ? 0.3 : 1; c.fillStyle = cg;
          c.beginPath(); c.moveTo(it.x, it.y); c.arc(it.x, it.y, len, a - 0.22, a + 0.22); c.fill(); c.globalAlpha = 1;
          c.fillStyle = T.eye; c.strokeStyle = T.edge; c.lineWidth = 1.5;
          c.beginPath(); c.ellipse(it.x, it.y, 11, 7, 0, 0, 7); c.fill(); c.stroke();
          c.fillStyle = "#1a1c22"; c.beginPath(); c.arc(it.x + Math.cos(a) * 3, it.y + Math.sin(a) * 2, 3.6, 0, 7); c.fill();
          c.fillStyle = "#fff"; c.beginPath(); c.arc(it.x + Math.cos(a) * 3 - 1, it.y + Math.sin(a) * 2 - 1, 1, 0, 7); c.fill();
        }
      }
      for (const b of run.bits) { c.globalAlpha = Math.max(0, b.life); c.fillStyle = b.col; c.fillRect(b.x, b.y, b.s, b.s); }
      c.globalAlpha = 1;
      const ox = W * 0.22;
      /* The shield: speed lines behind Octa while it is up, and a cyan
         ring that blinks in its last 0.8 s. Octa stays solid. */
      const sh = run.ghost > 0 && !(run.ghost < 0.8 && Math.floor(clock * 10) % 2);
      if (run.ghost > 0) {
        c.save(); c.lineCap = "round"; c.lineWidth = 3; c.strokeStyle = SHIELD_RGBA(0.65);
        for (let k = 0; k < 4; k++) {
          const ly = run.y - 18 + k * 12, off = (clock * 160 + k * 37) % 50;
          c.beginPath(); c.moveTo(ox - 40 - off, ly); c.lineTo(ox - 40 - off - 18, ly); c.stroke();
        }
        c.restore();
      }
      if (sh) {
        const bg = c.createRadialGradient(ox, run.y, 8, ox, run.y, 40);
        bg.addColorStop(0, SHIELD_RGBA(0)); bg.addColorStop(0.75, SHIELD_RGBA(0.12)); bg.addColorStop(1, SHIELD_RGBA(0.42));
        c.fillStyle = bg; c.beginPath(); c.arc(ox, run.y, 40, 0, 7); c.fill();
      }
      octa(ox, run.y, run.vy / 800, 1);
      if (sh) {
        c.strokeStyle = OCTA_SHIELD; c.lineWidth = 2; c.beginPath(); c.arc(ox, run.y, 40, 0, 7); c.stroke();
        c.strokeStyle = "rgba(255,255,255,.85)"; c.lineWidth = 2.5; c.lineCap = "round";
        c.beginPath(); c.arc(ox, run.y, 33, Math.PI * 1.15, Math.PI * 1.4); c.stroke();
      }
    }

    if (state === "idle") {
      const oy = (H - 320) / 2;
      /* The bar is the idle screen's alone, as in the reference: while
         playing, the HUD pills sit where it would be. */
      frameBar();
      metaLine();
      c.textAlign = "center"; c.font = `800 15px ${SANS}`; c.fillStyle = T.ink; c.fillText(L.title, W / 2, 62, W - 32);
      c.font = `11px ${SANS}`; c.fillStyle = T.sub;
      wrap(L.subtitle, W - 72).slice(0, 2).forEach((l, i) => c.fillText(l, W / 2, 84 + i * 14, W - 32));
      octa(W / 2, 144 + oy + (still ? 0 : Math.sin(clock * 2) * 5), 0, 1);
      if (!still) playBtn(188 + oy, L.play);
      card();
      return;
    }
    if (state === "spotted") {
      c.fillStyle = T.veil; c.fillRect(0, 4, W, H);
      text(run.record ? L.newBest : L.spotted, H / 2 - 14, 17, 800);
      text(run.record ? L.deepest(metres()) : L.score(metres(), best), H / 2 + 10, 11, 400, T.sub);
      playBtn(H / 2 + 50, L.again);
      if (meta) text(meta, 33, 11, 400, T.sub);
      notice();
      return;
    }
    /* Playing: the ink and distance pills, the meta between them. */
    c.fillStyle = T.card; c.strokeStyle = T.line; c.lineWidth = 1;
    rrect(16, 17, 62, 24, 12); c.fill(); c.stroke();
    rrect(W - 16 - 58, 17, 58, 24, 12); c.fill(); c.stroke();
    for (let i = 0; i < 3; i++) { c.fillStyle = i < run.ink ? OCTA_INK : T.dim; drop(32 + i * 16, 31, 5); }
    c.font = `700 11px ${SANS}`; c.textAlign = "center"; c.fillStyle = T.ink; c.fillText(L.metres(metres()), W - 16 - 29, 33, 50);
    if (meta) { c.font = `11px ${SANS}`; c.fillStyle = T.sub; c.fillText(meta, W / 2, 33, W - 32 - 62 - 58 - 16); }
    if (run.ink >= 3) text(L.vanish, H - 16, 11, 700);
    else if (run.t < 4) text(L.hint, H - 16, 11, 600, T.sub);
    else notice();
  }

  function draw() {
    applyTheme();
    c.setTransform(dpr * S, 0, 0, dpr * S, 0, 0);
    c.clearRect(0, 0, W, H);
    scene();
  }

  function vanish() { if (state === "playing" && run.ink >= 3) { run.ink = 0; run.ghost = 3; } }
  function press() {
    if (still) return;
    if (state === "spotted" && clock - run.at < 0.35) return;
    if (state === "idle" || state === "spotted") { reset(); state = "playing"; cv.dataset.octaState = state; }
    if (clock - lastTap < 0.28) vanish();
    lastTap = clock; hold = true;
  }
  const release = () => { hold = false; };
  /* Where focus came from, for the ring above. `viaPointer` is only
     true for the duration of our own focus() call: the focus event fires
     synchronously inside it. */
  let viaPointer = false;
  const markFocus = (keyboard) => {
    if (keyboard) cv.dataset.octaFocus = "keyboard"; else cv.dataset.octaFocus = "pointer";
    ring.style.opacity = keyboard ? "1" : "0";
  };
  const onFocus = () => markFocus(!viaPointer);
  const onBlur = () => { delete cv.dataset.octaFocus; ring.style.opacity = "0"; };
  const down = (e) => {
    e.preventDefault();
    viaPointer = true;
    if (document.activeElement === cv) markFocus(false);
    cv.focus({ preventScroll: true });
    viaPointer = false;
    if (state === "idle") {
      const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / S, y = (e.clientY - r.top) / S;
      if (!(x >= PB.x - 8 && x <= PB.x + PB.w + 8 && y >= PB.y - 8 && y <= PB.y + PB.h + 8)) return;
    }
    press();
  };
  const keydown = (e) => {
    if (e.code === "Space" || e.code === "ArrowDown" || e.code === "Enter") { e.preventDefault(); if (!e.repeat) press(); }
    if (e.code === "KeyX") vanish();
  };
  cv.addEventListener("pointerdown", down);
  cv.addEventListener("keydown", keydown);
  cv.addEventListener("keyup", release);
  cv.addEventListener("blur", release);
  cv.addEventListener("focus", onFocus);
  cv.addEventListener("blur", onBlur);
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);

  /* Both observers are optional: without them the game still runs,
     sized once and always "visible" — failing towards a working loader
     beats failing towards a blank card. */
  const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { resize(); draw(); });
  ro?.observe(root);
  /* Off-screen cards (a long thread, a 4-image grid scrolled past) stop
     simulating and drawing, so several games cost almost nothing. */
  const io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((e) => { visible = e[0].isIntersecting; });
  io?.observe(root);

  function loop(now) {
    const dt = Math.min(0.033, (now - prev) / 1000 || 0); prev = now;
    if (visible && !document.hidden) { step(dt); draw(); }
    raf = requestAnimationFrame(loop);
  }

  const api = {
    setStrings(s) { if (s) { L = s; cv.setAttribute("aria-label", s.aria || ""); } },
    setProgress(p) {
      const next = typeof p === "number" && Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : undefined;
      /* A first reading starts the fill there rather than easing up from 0. */
      if (next !== undefined && progress === undefined) pv = next;
      progress = next;
    },
    setMeta(t) { meta = t || ""; },
    setTheme(t) { mode = t || "auto"; shown = ""; draw(); },
    destroy() {
      cancelAnimationFrame(raf); ro?.disconnect(); io?.disconnect();
      window.removeEventListener("pointerup", release); window.removeEventListener("pointercancel", release);
      cv.removeEventListener("pointerdown", down); cv.removeEventListener("keydown", keydown);
      cv.removeEventListener("keyup", release); cv.removeEventListener("blur", release);
      cv.removeEventListener("focus", onFocus); cv.removeEventListener("blur", onBlur);
      cv.remove(); ring.remove();
    },
  };
  api.setStrings(L);
  cv.dataset.octaState = state;
  resize(); reset(); raf = requestAnimationFrame(loop);
  return api;
}
