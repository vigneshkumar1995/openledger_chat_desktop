"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Code2, Download, Eye } from "lucide-react";
import { useTranslation } from "react-i18next";
import { extractCode } from "@/lib/tools-hub/client/code";
import { PREVIEW_FRAME_URL, PREVIEW_HTML, PREVIEW_READY, withPreviewPolicy } from "@/lib/tools-hub/client/html-preview";
import { withPixelSize } from "@/lib/tools-hub/client/svg-size";
import { CopyButton, DownloadTextButton, downloadBlob } from "../parts/actions";
import { Markdown } from "../parts/markdown";
import { ResultBar } from "../parts/result-bar";
import { renderMermaid } from "@/lib/chat/widgets/mermaid-render";
import { tx } from "@/lib/i18n/translate";

function svgToPng(rawSvg, toast) {
  const failed = () => toast?.(tx("tools:result.pngFailed", "PNG export failed. Try the SVG download."));
  const { svg, width, height } = withPixelSize(rawSvg);
  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, (width ?? img.naturalWidth) * scale);
    canvas.height = Math.max(1, (height ?? img.naturalHeight) * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    try {
      canvas.toBlob((blob) => (blob ? downloadBlob(blob, "diagram.png") : failed()), "image/png");
    } catch {
      failed();
    }
  };
  img.onerror = failed;
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function CodeToggle({ showCode, onToggle }) {
  const { t } = useTranslation("tools");
  return (
    <button type="button" className="ws-btn ws-btn-sm" aria-pressed={showCode} onClick={onToggle}>
      {showCode ? <Eye className="h-4 w-4" aria-hidden /> : <Code2 className="h-4 w-4" aria-hidden />}
      {showCode ? t("tools:result.showPreview", "Show preview") : t("tools:result.showCode", "Show code")}
    </button>
  );
}

function Mermaid({ code, toast }) {
  const { t } = useTranslation("tools");
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [drawn, setDrawn] = useState({ code: null, svg: null, failed: false });
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { svg } = await renderMermaid(`ws${id}`, code, { theme: "neutral", htmlLabels: false, flowchart: { htmlLabels: false } });
        if (!cancelled) setDrawn({ code, svg, failed: false });
      } catch {
        if (!cancelled) setDrawn({ code, svg: null, failed: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, id]);

  const current = drawn.code === code ? drawn : { svg: null, failed: false };
  const codeView = showCode || current.failed;
  return (
    <div className="ws-result">
      {current.failed ? <p className="ws-note">{t("tools:result.diagramFailed", "This diagram couldn't be drawn. The code is below, so you can fix it or run again.")}</p> : null}
      {codeView ? (
        <pre className="ws-code">
          <code>{code}</code>
        </pre>
      ) : current.svg ? (
        // mermaid ran with securityLevel "strict", which sanitises the SVG it returns
        <div className="ws-diagram" role="img" aria-label={t("tools:result.diagramAria", "Diagram")} dangerouslySetInnerHTML={{ __html: current.svg }} />
      ) : (
        <p className="ws-note" role="status">
          {t("tools:result.drawing", "Drawing…")}
        </p>
      )}
      <ResultBar>
        {!current.failed ? <CodeToggle showCode={showCode} onToggle={() => setShowCode((v) => !v)} /> : null}
        <CopyButton text={code} toast={toast} label={t("tools:result.copyCode", "Copy code")} />
        <button type="button" className="ws-btn ws-btn-sm" disabled={!current.svg} onClick={() => downloadBlob(new Blob([current.svg], { type: "image/svg+xml" }), "diagram.svg")}>
          {/* eslint-disable-next-line i18n/no-hardcoded-text -- a file format name */}
          <Download className="h-4 w-4" aria-hidden /> SVG
        </button>
        <button type="button" className="ws-btn ws-btn-sm" disabled={!current.svg} onClick={() => svgToPng(current.svg, toast)}>
          {/* eslint-disable-next-line i18n/no-hardcoded-text -- a file format name */}
          <Download className="h-4 w-4" aria-hidden /> PNG
        </button>
      </ResultBar>
    </div>
  );
}

/** Mermaid diagrams and charts: drawn once the code has finished streaming. */
export function MermaidOutput({ run, toast }) {
  const text = run.texts[0] ?? "";
  if (!text.trim()) return null;
  const code = extractCode(text, ["mermaid"]);
  return (
    <>
      {run.phase === "running" ? (
        <div className="ws-result">
          <pre className="ws-code">
            <code>{code}</code>
          </pre>
          <ResultBar />
        </div>
      ) : (
        <Mermaid code={code} toast={toast} />
      )}
    </>
  );
}

function HtmlPreview({ code, toast, tool }) {
  const { t } = useTranslation("tools");
  const [showCode, setShowCode] = useState(false);
  const frameRef = useRef(null);
  const html = useMemo(() => withPreviewPolicy(code), [code]);
  useEffect(() => {
    const onMessage = (event) => {
      const target = frameRef.current?.contentWindow;
      if (!target || event.source !== target || event.data?.type !== PREVIEW_READY) return;
      // The sandboxed frame's origin is opaque, so "*" is the only target that reaches it.
      target.postMessage({ type: PREVIEW_HTML, html }, "*");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [html]);
  return (
    <div className="ws-result">
      {showCode ? (
        <pre className="ws-code">
          <code>{code}</code>
        </pre>
      ) : (
        <iframe key={html} ref={frameRef} className="ws-html-frame" title={t("tools:result.previewTitle", "{{name}} preview", { name: tool.name })} sandbox="allow-scripts" src={PREVIEW_FRAME_URL} referrerPolicy="no-referrer" />
      )}
      <ResultBar>
        <CodeToggle showCode={showCode} onToggle={() => setShowCode((v) => !v)} />
        <CopyButton text={code} toast={toast} label={t("tools:result.copyCode", "Copy code")} />
        <DownloadTextButton text={code} name={`${tool.slug}.html`} mime="text/html" label={t("tools:result.downloadHtml", "Download .html")} />
      </ResultBar>
    </div>
  );
}

/** Generated HTML: code while streaming, then a sandboxed live preview (scripts only, never same-origin). */
export function HtmlOutput({ run, tool, toast }) {
  const text = run.texts[0] ?? "";
  if (!text.trim()) return null;
  const code = extractCode(text, ["html"]);
  return (
    <>
      {run.phase === "running" ? (
        <div className="ws-result">
          <pre className="ws-code">
            <code>{code}</code>
          </pre>
          <ResultBar />
        </div>
      ) : (
        <HtmlPreview code={code} tool={tool} toast={toast} />
      )}
    </>
  );
}

/** Code answers through the chat's renderer (highlighted blocks), with copy for the code itself. */
export function CodeOutput({ run, toast }) {
  const { t } = useTranslation("tools");
  const text = run.texts[0] ?? "";
  if (!text.trim()) return null;
  const running = run.phase === "running";
  return (
    <div className="ws-result">
      <Markdown text={text} running={running} />
      <ResultBar>{!running ? <CopyButton text={extractCode(text)} toast={toast} label={t("tools:result.copyCode", "Copy code")} /> : null}</ResultBar>
    </div>
  );
}
