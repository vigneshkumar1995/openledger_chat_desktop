/**
 * The video player, the same one wherever a video plays: chats, tools, the
 * Library, the feed and the viewer. Takes what a <video controls> takes.
 */
import { useEffect, useRef, useState } from "react";
import { Gauge, Maximize, Minimize, Pause, PictureInPicture2, Play, Repeat, Volume1, Volume2, VolumeX } from "lucide-react";
import { clock } from "./geometry";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const IDLE_MS = 2200;
const VOLUME_KEY = "heyopen:volume";
const savedVolume = () => {
  const v = Number(localStorage.getItem(VOLUME_KEY) ?? 1);
  return v >= 0 && v <= 1 ? v : 1;
};
/** Keys that belong to the control they are pressed on: the arrows on a slider, Space on a button. */
const takenBy = (el, key) => (el.matches("input[type=range]") ? /^(Arrow|Home|End|Page)/.test(key) : key === " " && el.matches("button"));

/** The keys of a player. Returns true when it used the key. `arrows: false` leaves ← → to the viewer around it. */
export function playerKey(e, video, { arrows = true } = {}) {
  if (!video || e.metaKey || e.ctrlKey || e.altKey) return false;
  const seek = (by) => (video.currentTime = Math.min(video.duration || 0, Math.max(0, video.currentTime + by)));
  const louder = (by) => {
    video.muted = false;
    video.volume = Math.min(1, Math.max(0, video.volume + by));
  };
  const act = {
    " ": () => (video.paused ? void video.play() : video.pause()), k: () => (video.paused ? void video.play() : video.pause()),
    j: () => seek(-10), l: () => seek(10), m: () => (video.muted = !video.muted), r: () => (video.loop = !video.loop),
    ArrowUp: () => louder(0.1), ArrowDown: () => louder(-0.1), Home: () => seek(-Infinity), End: () => seek(video.duration || 0),
    ...(arrows ? { ArrowLeft: () => seek(-5), ArrowRight: () => seek(5) } : {}),
  }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!act) return false;
  act();
  return true;
}

export function VideoPlayer({ src, className = "", ref, loop: startLoop = false, autoPlay, controls: _controls, controlsList: _list, disablePictureInPicture: _pip, stage = false, onLoadedMetadata, onLoadedData, ...rest }) {
  const box = useRef(null);
  const own = useRef(null);
  const timer = useRef(null);
  const [state, setState] = useState({ ready: false, paused: true, time: 0, length: 0, buffered: 0, volume: 1, muted: false, rate: 1, loop: startLoop, waiting: false });
  const [idle, setIdle] = useState(false);
  const [full, setFull] = useState(false);
  const video = () => own.current;

  const read = () => {
    const v = video();
    if (!v) return;
    const { buffered } = v;
    setState((s) => ({ ...s, paused: v.paused, time: v.currentTime, length: v.duration || 0, buffered: buffered.length ? buffered.end(buffered.length - 1) : 0, volume: v.volume, muted: v.muted, rate: v.playbackRate, loop: v.loop }));
  };
  const wake = () => {
    setIdle(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => !video()?.paused && setIdle(true), IDLE_MS);
  };
  useEffect(() => {
    video().volume = savedVolume();
    const onFull = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onFull);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("fullscreenchange", onFull);
    };
  }, []);

  const toggle = () => playerKey({ key: "k" }, video());
  const fullscreen = () => void (document.fullscreenElement ? document.exitFullscreen() : box.current.requestFullscreen()).catch(() => {});
  const speed = async () => {
    const id = await window.heyopen.menu(SPEEDS.map((s) => ({ id: String(s), label: s === 1 ? "Normal speed" : `${s}×`, checked: s === state.rate })));
    if (id && video()) video().playbackRate = Number(id);
  };
  const pip = () => void (document.pictureInPictureElement ? document.exitPictureInPicture() : video().requestPictureInPicture()).catch(() => {});
  const Volume = state.muted || !state.volume ? VolumeX : state.volume < 0.5 ? Volume1 : Volume2;
  const share = (part) => `${state.length ? Math.min(100, (part / state.length) * 100) : 0}%`;

  return (
    <div
      ref={box}
      className="kit-player"
      data-testid="video-player"
      data-ready={state.ready || undefined}
      data-idle={(idle && !state.paused) || undefined}
      data-stage={stage || undefined}
      onPointerMove={wake}
      onPointerLeave={() => !state.paused && setIdle(true)}
      onKeyDown={(e) => {
        wake();
        if (takenBy(e.target, e.key)) return;
        if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey) fullscreen();
        else if (!playerKey(e, video(), { arrows: !stage })) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {/* Clicking the picture is a convenience; the play button is the control. */}
      <video
        ref={(el) => {
          own.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        src={src}
        className={className}
        playsInline
        loop={startLoop}
        autoPlay={autoPlay}
        tabIndex={state.ready ? 0 : -1}
        onClick={toggle}
        onDoubleClick={fullscreen}
        onPlay={read}
        onPause={read}
        onTimeUpdate={read}
        onProgress={read}
        onDurationChange={read}
        onSeeked={read}
        onRateChange={read}
        onWaiting={() => setState((s) => ({ ...s, waiting: true }))}
        onPlaying={() => setState((s) => ({ ...s, waiting: false }))}
        onVolumeChange={() => {
          read();
          localStorage.setItem(VOLUME_KEY, String(video().volume));
        }}
        onLoadedMetadata={(e) => {
          setState((s) => ({ ...s, ready: true }));
          read();
          onLoadedMetadata?.(e);
        }}
        onLoadedData={onLoadedData}
        {...rest}
      />
      {state.ready ? (
        <>
          {state.paused ? <button type="button" tabIndex={-1} aria-hidden className="kit-play" onClick={toggle}><Play /></button> : null}
          <div className="kit-bar" role="group" aria-label="Video controls">
            <input type="range" aria-label="Position" aria-valuetext={`${clock(state.time)} of ${clock(state.length)}`} className="kit-range kit-seek" min={0} max={state.length || 1} step="any" value={state.time} style={{ "--at": share(state.time), "--loaded": share(state.buffered) }} onChange={(e) => {
              video().currentTime = Number(e.target.value);
              read();
            }} />
            <div>
              <button type="button" className="wb-icon" aria-label={state.paused ? "Play" : "Pause"} title={state.paused ? "Play (Space)" : "Pause (Space)"} onClick={toggle}>{state.paused ? <Play /> : <Pause />}</button>
              <button type="button" className="wb-icon" aria-label={state.muted ? "Unmute" : "Mute"} title={`${state.muted ? "Unmute" : "Mute"} (M)`} onClick={() => (video().muted = !video().muted)}><Volume /></button>
              <input type="range" aria-label="Volume" className="kit-range kit-volume" min={0} max={1} step={0.05} value={state.muted ? 0 : state.volume} style={{ "--at": `${(state.muted ? 0 : state.volume) * 100}%` }} onChange={(e) => {
                video().muted = false;
                video().volume = Number(e.target.value);
              }} />
              <span className="kit-time">{clock(state.time)} / {clock(state.length)}</span>
              <span className="flex-1" />
              <button type="button" className="wb-icon" aria-label="Speed" title="Speed" aria-pressed={state.rate !== 1} onClick={speed}>{state.rate === 1 ? <Gauge /> : <b>{state.rate}×</b>}</button>
              <button type="button" className="wb-icon kit-wide-only" aria-label="Repeat" title="Repeat (R)" aria-pressed={state.loop} onClick={() => {
                video().loop = !video().loop;
                read();
              }}><Repeat /></button>
              {document.pictureInPictureEnabled ? <button type="button" className="wb-icon kit-wide-only" aria-label="Picture in picture" title="Picture in picture" onClick={pip}><PictureInPicture2 /></button> : null}
              <button type="button" className="wb-icon" aria-label={full ? "Leave full screen" : "Full screen"} title={`${full ? "Leave full screen" : "Full screen"} (F)`} onClick={fullscreen}>{full ? <Minimize /> : <Maximize />}</button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
