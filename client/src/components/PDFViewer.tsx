/**
 * PDFViewer — continuous-scroll multi-page PDF renderer
 *
 * Renders all pages as stacked canvases in a single scrollable container.
 * Uses the official pdfjs-dist TextLayer class for native text selection
 * (no font-size tricks that cause browser zoom on selection).
 * IntersectionObserver tracks the current visible page for progress saving.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { TextLayer } from "pdfjs-dist";
import { Minus, Plus, AlignJustify } from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.mjs",
  import.meta.url
).toString();

export interface HighlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
  pageIndex: number;
}

export interface HighlightData {
  id: number;
  pageNumber: number;
  selectedText: string;
  color: string;
  rects?: string;
}

interface SelectionInfo {
  text: string;
  pageNumber: number;
  rects: HighlightRect[];
  clientX: number;
  clientY: number;
}

interface PDFViewerProps {
  pdfUrl?: string;
  highlights: HighlightData[];
  onTextSelect: (selection: SelectionInfo) => void;
  onPageChange?: (page: number, total: number) => void;
  onTextExtracted?: (text: string, pageCount: number) => void;
  onCoverGenerated?: (dataUrl: string) => void;
  initialPage?: number;
  storageKey?: string; // kept for compat, unused
}

const HIGHLIGHT_COLORS: Record<string, string> = {
  yellow: "rgba(255, 220, 0, 0.38)",
  blue:   "rgba(100, 160, 255, 0.38)",
  green:  "rgba(80, 200, 120, 0.38)",
  rose:   "rgba(255, 100, 120, 0.38)",
};

// Per-page component handles its own canvas + text layer + highlight layer
interface PageProps {
  pdf: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  highlights: HighlightData[];
  onVisible: (pageNumber: number) => void;
  onTextSelect: (sel: SelectionInfo) => void;
}

function PDFPage({ pdf, pageNumber, scale, highlights, onVisible, onTextSelect }: PageProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const highlightLayerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const textLayerInstanceRef = useRef<TextLayer | null>(null);
  const [rendered, setRendered] = useState(false);
  const [viewport, setViewport] = useState<pdfjsLib.PageViewport | null>(null);

  // IntersectionObserver: report when this page is >50% visible
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) onVisible(pageNumber); },
      { threshold: 0.3 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [pageNumber, onVisible]);

  // Render canvas + text layer
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;

      const vp = page.getViewport({ scale });
      setViewport(vp);

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = vp.width;
      canvas.height = vp.height;

      // Cancel previous render
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }

      // Note: 'canvas' property was removed from RenderParameters in pdfjs-dist v4
      const task = page.render({ canvasContext: ctx, viewport: vp });
      renderTaskRef.current = task;

      try {
        await task.promise;
      } catch (e: any) {
        if (e?.name === "RenderingCancelledException") return;
        console.error("Render error page", pageNumber, e);
        return;
      }
      if (cancelled) return;
      renderTaskRef.current = null;

      // Text layer — use official pdfjs-dist TextLayer class (v3+)
      const textLayerEl = textLayerRef.current;
      if (textLayerEl) {
        // Clean up previous instance
        if (textLayerInstanceRef.current) {
          try { textLayerInstanceRef.current.cancel(); } catch {}
          textLayerInstanceRef.current = null;
        }
        textLayerEl.innerHTML = "";
        textLayerEl.style.width = `${vp.width}px`;
        textLayerEl.style.height = `${vp.height}px`;

        try {
          const textContent = await page.getTextContent();
          if (cancelled) return;

          const textLayer = new TextLayer({
            textContentSource: textContent,
            container: textLayerEl,
            viewport: vp,
          });
          textLayerInstanceRef.current = textLayer;
          await textLayer.render();
        } catch (e: any) {
          if (e?.name !== "RenderingCancelledException") {
            // Fallback: manual span approach without font-size (avoids zoom)
            const textContent = await page.getTextContent().catch(() => null);
            if (!textContent || cancelled) return;
            textLayerEl.innerHTML = "";
            (textContent.items as any[]).forEach((item) => {
              if (!item.str?.trim()) return;
              const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
              const span = document.createElement("span");
              span.textContent = item.str + (item.hasEOL ? " " : "");
              const angle = Math.atan2(tx[1], tx[0]);
              const scaleX = Math.sqrt(tx[0] * tx[0] + tx[1] * tx[1]);
              const scaleY = Math.sqrt(tx[2] * tx[2] + tx[3] * tx[3]);
              span.style.cssText = `
                position: absolute;
                left: ${tx[4]}px;
                top: ${tx[5] - scaleY}px;
                transform: rotate(${angle}rad) scaleX(${item.width ? (item.width * vp.scale) / (item.str.length * scaleX * 0.6) : 1});
                transform-origin: 0 0;
                font-size: 1px;
                line-height: ${scaleY}px;
                padding-top: ${scaleY - 1}px;
                white-space: pre;
                color: transparent;
                cursor: text;
                user-select: text;
                -webkit-user-select: text;
              `;
              textLayerEl.appendChild(span);
            });
          }
        }
      }

      setRendered(true);
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
      if (textLayerInstanceRef.current) {
        try { textLayerInstanceRef.current.cancel(); } catch {}
        textLayerInstanceRef.current = null;
      }
    };
  }, [pdf, pageNumber, scale]);

  // Highlight overlay
  useEffect(() => {
    const layer = highlightLayerRef.current;
    if (!layer || !viewport) return;
    layer.innerHTML = "";
    layer.style.width = `${viewport.width}px`;
    layer.style.height = `${viewport.height}px`;

    const pageHighlights = highlights.filter((h) => h.pageNumber === pageNumber);
    pageHighlights.forEach((h) => {
      if (!h.rects) return;
      try {
        const rects: HighlightRect[] = JSON.parse(h.rects);
        rects.forEach((r) => {
          const div = document.createElement("div");
          div.style.cssText = `
            position: absolute;
            left: ${r.x}px;
            top: ${r.y}px;
            width: ${r.width}px;
            height: ${r.height}px;
            background: ${HIGHLIGHT_COLORS[h.color] ?? HIGHLIGHT_COLORS.yellow};
            pointer-events: none;
            border-radius: 1px;
          `;
          layer.appendChild(div);
        });
      } catch {}
    });
  }, [highlights, pageNumber, viewport]);

  // Text selection handler
  const handleMouseUp = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.toString().trim()) return;

    const text = selection.toString().trim();
    const range = selection.getRangeAt(0);
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;

    const canvasRect = canvasEl.getBoundingClientRect();
    const clientRects = Array.from(range.getClientRects());

    const rects: HighlightRect[] = clientRects.map((r) => ({
      x: r.left - canvasRect.left,
      y: r.top - canvasRect.top,
      width: r.width,
      height: r.height,
      pageIndex: pageNumber - 1,
    }));

    const lastRect = clientRects[clientRects.length - 1];
    onTextSelect({
      text,
      pageNumber,
      rects,
      clientX: lastRect?.right ?? 0,
      clientY: lastRect?.bottom ?? 0,
    });
  }, [pageNumber, onTextSelect]);

  const width = viewport?.width ?? 0;
  const height = viewport?.height ?? 0;

  return (
    <div
      ref={wrapperRef}
      className="pdf-page-wrapper mb-4 shadow-sm"
      style={{ width: width || "auto", minHeight: height || 200 }}
      onMouseUp={handleMouseUp}
    >
      <canvas ref={canvasRef} style={{ display: "block" }} />
      <div
        ref={textLayerRef}
        className="absolute inset-0 overflow-hidden textLayer"
        style={{ pointerEvents: "auto", userSelect: "text" }}
      />
      <div
        ref={highlightLayerRef}
        className="absolute inset-0 overflow-hidden"
        style={{ pointerEvents: "none" }}
      />
      {!rendered && (
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ background: "var(--color-cream-dark)" }}
        >
          <div className="w-8 h-0.5 bg-[var(--color-gold)] animate-pulse" />
        </div>
      )}
    </div>
  );
}

export default function PDFViewer({
  pdfUrl,
  highlights,
  onTextSelect,
  onPageChange,
  onTextExtracted,
  onCoverGenerated,
  initialPage = 1,
}: PDFViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdf, setPdf] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [scale, setScale] = useState(1.2);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const didScrollRef = useRef(false);
  const coverGeneratedRef = useRef(false);

  // Load PDF
  useEffect(() => {
    if (!pdfUrl) {
      setLoading(false);
      setError("No PDF loaded. Open a book from your library.");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPdf(null);
    didScrollRef.current = false;
    coverGeneratedRef.current = false;

    (async () => {
      try {
        const resp = await fetch(pdfUrl);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.arrayBuffer();
        if (cancelled) return;

        const doc = await pdfjsLib.getDocument({ data }).promise;
        if (cancelled) return;

        pdfRef.current = doc;
        setTotalPages(doc.numPages);
        setPdf(doc);
        setLoading(false);

        // Generate cover thumbnail from page 1 at low scale
        if (onCoverGenerated && !coverGeneratedRef.current) {
          try {
            const page1 = await doc.getPage(1);
            const vp = page1.getViewport({ scale: 0.3 });
            const offscreen = document.createElement("canvas");
            offscreen.width = vp.width;
            offscreen.height = vp.height;
            const ctx = offscreen.getContext("2d");
            if (ctx) {
              await page1.render({ canvasContext: ctx, viewport: vp }).promise;
              const dataUrl = offscreen.toDataURL("image/jpeg", 0.7);
              coverGeneratedRef.current = true;
              onCoverGenerated(dataUrl);
            }
          } catch (coverErr) {
            console.warn("Cover generation failed:", coverErr);
          }
        }

        // Extract text for AI context
        if (onTextExtracted) {
          const texts: string[] = [];
          for (let i = 1; i <= Math.min(doc.numPages, 120); i++) {
            const page = await doc.getPage(i);
            const content = await page.getTextContent();
            const text = (content.items as any[]).map((it) => it.str).join(" ");
            texts.push(`[Page ${i}]\n${text}`);
          }
          if (!cancelled) onTextExtracted(texts.join("\n\n"), doc.numPages);
        }
      } catch (e: any) {
        if (!cancelled) {
          setError("Failed to load PDF: " + e.message);
          setLoading(false);
        }
      }
    })();

    return () => { cancelled = true; };
  }, [pdfUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll to initial page once pages are rendered
  useEffect(() => {
    if (!pdf || didScrollRef.current || initialPage <= 1) return;
    // Small delay to let pages render
    const t = setTimeout(() => {
      const el = document.getElementById(`pdf-page-${initialPage}`);
      if (el) {
        el.scrollIntoView({ behavior: "instant" });
        didScrollRef.current = true;
      }
    }, 600);
    return () => clearTimeout(t);
  }, [pdf, initialPage]);

  const handlePageVisible = useCallback((pageNumber: number) => {
    setCurrentPage(pageNumber);
    onPageChange?.(pageNumber, totalPages);
  }, [onPageChange, totalPages]);

  const fitToWidth = useCallback(() => {
    if (!containerRef.current) return;
    const containerWidth = containerRef.current.clientWidth - 48;
    // Estimate natural page width at scale=1 from a typical A4 PDF
    const naturalWidth = 595; // pt
    setScale(containerWidth / naturalWidth);
  }, []);

  const scrollToPage = useCallback((pageNum: number) => {
    const el = document.getElementById(`pdf-page-${pageNum}`);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  }, []);

  return (
    <div className="flex flex-col h-full" style={{ background: "var(--color-cream-dark)" }}>
      {/* Toolbar */}
      <div
        className="flex items-center justify-between px-4 py-2 border-b flex-shrink-0"
        style={{ borderColor: "var(--color-cream-border)", background: "var(--color-cream)", minHeight: "44px" }}
      >
        {/* Page indicator */}
        <div className="flex items-center gap-3">
          <span className="text-label text-[var(--color-ink-faint)]">
            Page <span className="text-[var(--color-ink)]">{currentPage}</span> of {totalPages || "—"}
          </span>
          {totalPages > 0 && (
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                max={totalPages}
                defaultValue={currentPage}
                key={currentPage}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const val = parseInt((e.target as HTMLInputElement).value);
                    if (val >= 1 && val <= totalPages) scrollToPage(val);
                  }
                }}
                className="w-12 text-center text-xs border border-[var(--color-cream-border)] rounded-sm px-1 py-0.5 bg-transparent focus:outline-none focus:border-[var(--color-ink-faint)]"
                style={{ fontFamily: "var(--font-sans)" }}
                title="Jump to page (press Enter)"
              />
            </div>
          )}
        </div>

        {/* Zoom controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setScale((s) => Math.max(0.5, +(s - 0.15).toFixed(2)))}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors"
            title="Zoom out"
          >
            <Minus size={14} />
          </button>
          <span className="text-label w-12 text-center">{Math.round(scale * 100)}%</span>
          <button
            onClick={() => setScale((s) => Math.min(3, +(s + 0.15).toFixed(2)))}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors"
            title="Zoom in"
          >
            <Plus size={14} />
          </button>
          <button
            onClick={fitToWidth}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors"
            title="Fit to width"
          >
            <AlignJustify size={14} />
          </button>
        </div>
      </div>

      {/* Scrollable pages container */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto overflow-x-auto py-6 px-4 flex flex-col items-center"
        style={{ minHeight: 0 }}
      >
        {loading && (
          <div className="flex flex-col items-center justify-center gap-4 mt-20">
            <div className="text-label">Loading PDF…</div>
            <div className="w-16 h-0.5 bg-[var(--color-gold)] animate-pulse" />
          </div>
        )}
        {error && (
          <div className="flex items-center justify-center mt-20 px-8 text-center">
            <p className="text-sm text-red-500" style={{ fontFamily: "var(--font-sans)" }}>{error}</p>
          </div>
        )}
        {pdf && !loading && !error && (
          <div className="flex flex-col items-center w-full">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
              <div key={pageNum} id={`pdf-page-${pageNum}`}>
                <PDFPage
                  pdf={pdf}
                  pageNumber={pageNum}
                  scale={scale}
                  highlights={highlights}
                  onVisible={handlePageVisible}
                  onTextSelect={onTextSelect}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
