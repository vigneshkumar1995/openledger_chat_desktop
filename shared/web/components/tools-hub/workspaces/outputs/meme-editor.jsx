"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { downloadBlob } from "../parts/actions";

const MAX_EDGE = 1600;

/** Splits a caption into lines that fit `width` at the context's current font. */
export function wrapCaption(ctx, text, width) {
  return text.split(/\s+/).filter(Boolean).reduce((lines, word) => {
    const last = lines[lines.length - 1];
    const candidate = last ? `${last} ${word}` : word;
    if (!last || ctx.measureText(candidate).width <= width) return [...lines.slice(0, -1), candidate];
    return [...lines, word];
  }, []);
}

function drawMeme(canvas, img, top, bottom) {
  if (!img) return;
  const ctx = canvas?.getContext?.("2d");
  if (!ctx) return;
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const size = Math.max(18, Math.round(canvas.width / 11));
  ctx.font = `900 ${size}px Impact, "Anton", "Arial Black", sans-serif`;
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#000000";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, size / 7);
  const pad = size * 0.3;
  const width = canvas.width - pad * 2;
  const paint = (line, y) => {
    ctx.strokeText(line, canvas.width / 2, y);
    ctx.fillText(line, canvas.width / 2, y);
  };
  ctx.textBaseline = "top";
  wrapCaption(ctx, top.toUpperCase(), width).forEach((line, i) => paint(line, pad + i * size * 1.05));
  ctx.textBaseline = "bottom";
  const lines = wrapCaption(ctx, bottom.toUpperCase(), width);
  lines.forEach((line, i) => paint(line, canvas.height - pad - (lines.length - 1 - i) * size * 1.05));
}

/**
 * Top and bottom caption over a picture, editable at any time, downloaded as
 * PNG. Pass `captions` when the form already has caption fields (they drive
 * it live); otherwise the editor shows its own caption inputs.
 */
export function MemeEditor({ src, toast, captions = null }) {
  const { t } = useTranslation("tools");
  const [ownTop, setTop] = useState("");
  const [ownBottom, setBottom] = useState("");
  const top = captions ? captions.top : ownTop;
  const bottom = captions ? captions.bottom : ownBottom;
  const [img, setImg] = useState(null);
  const canvas = useRef(null);

  useEffect(() => {
    if (!src) return undefined;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => setImg(image);
    image.src = src;
    return () => {
      image.onload = null;
    };
  }, [src]);

  useEffect(() => {
    drawMeme(canvas.current, img, top, bottom);
  }, [img, top, bottom]);

  const save = () => {
    try {
      canvas.current.toBlob((blob) => (blob ? downloadBlob(blob, "meme.png") : toast?.(t("tools:meme.saveFailed", "This picture can't be saved from here. Right-click it to save."))), "image/png");
    } catch {
      toast?.(t("tools:meme.saveFailed", "This picture can't be saved from here. Right-click it to save."));
    }
  };

  return (
    <div className="ws-meme">
      <canvas ref={canvas} className="ws-meme-canvas" role="img" aria-label={top || bottom ? t("tools:meme.previewWith", "Meme preview: {{captions}}", { captions: [top, bottom].filter(Boolean).join(" / ") }) : t("tools:meme.preview", "Meme preview")} />
      {captions ? (
        <p className="ws-help">{t("tools:meme.inForm", "Edit the captions in the form. The picture updates as you type.")}</p>
      ) : (
        <div className="ws-meme-fields">
          <label className="ws-field">
            <span className="ws-lbl">{t("tools:meme.top", "Top text")}</span>
            <input className="ws-fld" value={top} maxLength={120} onChange={(e) => setTop(e.target.value)} />
          </label>
          <label className="ws-field">
            <span className="ws-lbl">{t("tools:meme.bottom", "Bottom text")}</span>
            <input className="ws-fld" value={bottom} maxLength={120} onChange={(e) => setBottom(e.target.value)} />
          </label>
        </div>
      )}
      <div className="ws-actions">
        <button type="button" className="ws-btn ws-btn-dk ws-btn-sm" onClick={save} disabled={!img}>
          <Download className="h-4 w-4" aria-hidden /> {t("tools:meme.download", "Download PNG")}
        </button>
      </div>
    </div>
  );
}
