import { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Minus, Plus, AlignJustify } from "lucide-react";

// Use the bundled worker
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
  pdfUrl: string;   // /manus-storage/{key} path stored in DB
  storageKey?: string; // raw key for pdf-proxy endpoint
  highlights: HighlightData[];
  onTextSelect: (selection: SelectionInfo) => void;
  onPageChange?: (page: number, total: number) => void;
  onTextExtracted?: (text: string, pageCount: number) => void;
  initialPage?: number; // restore last reading position
}

const HIGHLIGHT_COLORS: Record<string, string> = {
  yellow: "rgba(255, 230, 0, 0.35)",
  blue:   "rgba(100, 160, 255, 0.35)",
  green:  "rgba(80, 200, 120, 0.35)",
  rose:   "rgba(255, 100, 120, 0.35)",
};

export default function PDFViewer({ pdfUrl, storageKey, highlights, onTextSelect, onPageChange, onTextExtracted, initialPage = 1 }: PDFViewerProps) {
  // Build the actual fetch URL: use /api/pdf-proxy?key= when we have a storageKey
  // to avoid the CloudFront CORS/credentials conflict. Fall back to pdfUrl directly.
  const effectivePdfUrl = storageKey
    ? `/api/pdf-proxy?key=${encodeURIComponent(storageKey)}`
    : pdfUrl;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const highlightLayerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [currentPage, setCurrentPage] = useState(initialPage);
  const [totalPages, setTotalPages] = useState(0);
  const [scale, setScale] = useState(1.2);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageInput, setPageInput] = useState(String(initialPage));
  const [viewport, setViewport] = useState<pdfjsLib.PageViewport | null>(null);

  // Load PDF
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    // Fetch the PDF bytes ourselves first, then pass the ArrayBuffer to PDF.js.
    // This avoids all CORS issues:
    //  - For presigned CloudFront URLs: fetch without credentials (URL is self-auth)
    //  - For /manus-storage/ paths: fetch with credentials (same-origin)
    // By passing data: ArrayBuffer, PDF.js never makes its own network request.
    const isPresigned = effectivePdfUrl.includes("cloudfront.net") ||
      effectivePdfUrl.includes("Signature=") ||
      effectivePdfUrl.includes("X-Amz-Signature");

    (async () => {
      let pdfData: ArrayBuffer;
      try {
        const fetchResp = await fetch(effectivePdfUrl, {
          credentials: isPresigned ? "omit" : "include",
        });
        if (!fetchResp.ok) throw new Error(`HTTP ${fetchResp.status}`);
        pdfData = await fetchResp.arrayBuffer();
      } catch (fetchErr: any) {
        if (!cancelled) setError("Failed to fetch PDF: " + (fetchErr as Error).message);
        if (!cancelled) setLoading(false);
        return;
      }

      pdfjsLib.getDocument({ data: pdfData }).promise
      .then(async (pdf) => {
        if (cancelled) return;
        pdfRef.current = pdf;
        setTotalPages(pdf.numPages);
        onPageChange?.(1, pdf.numPages);

        // Extract all text for AI context
        if (onTextExtracted) {
          const texts: string[] = [];
          for (let i = 1; i <= Math.min(pdf.numPages, 100); i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const pageText = content.items.map((item: any) => item.str).join(" ");
            texts.push(`[Page ${i}]\n${pageText}`);
          }
          onTextExtracted(texts.join("\n\n"), pdf.numPages);
        }
      })
      .catch((err) => {
        if (!cancelled) setError("Failed to load PDF: " + err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    })(); // end async IIFE

    return () => { cancelled = true; };
  }, [effectivePdfUrl]);

  // Render page
  const renderPage = useCallback(async (pageNum: number, sc: number) => {
    if (!pdfRef.current || !canvasRef.current) return;

    // Cancel any ongoing render
    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }

    try {
      const page = await pdfRef.current.getPage(pageNum);
      const vp = page.getViewport({ scale: sc });
      setViewport(vp);

      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      canvas.width = vp.width;
      canvas.height = vp.height;

      const renderTask = page.render({ canvasContext: ctx, viewport: vp, canvas });
      renderTaskRef.current = renderTask;
      await renderTask.promise;
      renderTaskRef.current = null;

      // Render text layer for selection
      if (textLayerRef.current) {
        textLayerRef.current.innerHTML = "";
        textLayerRef.current.style.width = `${vp.width}px`;
        textLayerRef.current.style.height = `${vp.height}px`;

        const textContent = await page.getTextContent();
        const textItems = textContent.items as any[];

        textItems.forEach((item) => {
          if (!item.str?.trim()) return;
          const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
          const span = document.createElement("span");
          span.textContent = item.str;
          const angle = Math.atan2(tx[1], tx[0]);
          const fontHeight = Math.sqrt(tx[2] * tx[2] + tx[3] * tx[3]);
          const left = tx[4];
          const top = tx[5] - fontHeight;
          span.style.cssText = `
            position: absolute;
            left: ${left}px;
            top: ${top}px;
            font-size: ${fontHeight}px;
            font-family: sans-serif;
            transform-origin: 0% 0%;
            transform: rotate(${angle}rad);
            white-space: pre;
            color: transparent;
            cursor: text;
            user-select: text;
          `;
          textLayerRef.current!.appendChild(span);
        });
      }
    } catch (err: any) {
      if (err?.name !== "RenderingCancelledException") {
        console.error("Render error:", err);
      }
    }
  }, []);

  useEffect(() => {
    if (!loading && pdfRef.current) {
      renderPage(currentPage, scale);
      setPageInput(String(currentPage));
      onPageChange?.(currentPage, totalPages);
    }
  }, [currentPage, scale, loading, renderPage, totalPages]);

  // Render highlight overlay
  useEffect(() => {
    if (!highlightLayerRef.current || !viewport) return;
    const layer = highlightLayerRef.current;
    layer.innerHTML = "";
    layer.style.width = `${viewport.width}px`;
    layer.style.height = `${viewport.height}px`;

    const pageHighlights = highlights.filter((h) => h.pageNumber === currentPage);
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
  }, [highlights, currentPage, viewport]);

  // Text selection handler
  const handleMouseUp = useCallback(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.toString().trim()) return;
    if (!textLayerRef.current || !canvasRef.current) return;

    const text = selection.toString().trim();
    const range = selection.getRangeAt(0);
    const canvasRect = canvasRef.current.getBoundingClientRect();
    const clientRects = Array.from(range.getClientRects());

    const rects: HighlightRect[] = clientRects.map((r) => ({
      x: r.left - canvasRect.left,
      y: r.top - canvasRect.top,
      width: r.width,
      height: r.height,
      pageIndex: currentPage - 1,
    }));

    const lastRect = clientRects[clientRects.length - 1];
    onTextSelect({
      text,
      pageNumber: currentPage,
      rects,
      clientX: lastRect?.right ?? 0,
      clientY: lastRect?.bottom ?? 0,
    });
  }, [currentPage, onTextSelect]);

  const goToPage = (p: number) => {
    const clamped = Math.max(1, Math.min(p, totalPages));
    setCurrentPage(clamped);
  };

  return (
    <div className="flex flex-col h-full" style={{ background: "var(--color-cream-dark)" }}>
      {/* Toolbar */}
      <div
        className="flex items-center justify-between px-4 py-2 border-b"
        style={{ borderColor: "var(--color-cream-border)", background: "var(--color-cream)", minHeight: "44px" }}
      >
        {/* Page navigation */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] disabled:opacity-30 transition-colors"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => goToPage(parseInt(pageInput) || 1)}
              onKeyDown={(e) => e.key === "Enter" && goToPage(parseInt(pageInput) || 1)}
              className="w-12 text-center text-sm border border-[var(--color-cream-border)] rounded-sm px-1 py-0.5 bg-transparent focus:outline-none focus:border-[var(--color-ink-faint)]"
              style={{ fontFamily: "var(--font-sans)" }}
            />
            <span className="text-label text-[var(--color-ink-faint)]">/ {totalPages}</span>
          </div>
          <button
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage >= totalPages}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] disabled:opacity-30 transition-colors"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Zoom controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setScale((s) => Math.max(0.5, s - 0.15))}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors"
          >
            <Minus size={14} />
          </button>
          <span className="text-label w-12 text-center">{Math.round(scale * 100)}%</span>
          <button
            onClick={() => setScale((s) => Math.min(3, s + 0.15))}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors"
          >
            <Plus size={14} />
          </button>
          <button
            onClick={() => {
              if (containerRef.current && canvasRef.current) {
                const containerWidth = containerRef.current.clientWidth - 48;
                const canvas = canvasRef.current;
                const naturalWidth = canvas.width / scale;
                setScale(containerWidth / naturalWidth);
              }
            }}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors"
            title="Fit to width"
          >
            <AlignJustify size={14} />
          </button>
        </div>
      </div>

      {/* PDF canvas area */}
      <div ref={containerRef} className="flex-1 overflow-auto flex justify-center py-6 px-4">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-4 mt-20">
            <div className="text-label">Loading PDF…</div>
            <div className="w-16 h-0.5 bg-[var(--color-gold)] animate-pulse" />
          </div>
        )}
        {error && (
          <div className="flex items-center justify-center mt-20">
            <p className="text-sm text-red-500" style={{ fontFamily: "var(--font-sans)" }}>{error}</p>
          </div>
        )}
        {!loading && !error && (
          <div className="pdf-page-wrapper" onMouseUp={handleMouseUp}>
            <canvas ref={canvasRef} />
            <div
              ref={textLayerRef}
              className="absolute inset-0 overflow-hidden"
              style={{ pointerEvents: "auto" }}
            />
            <div
              ref={highlightLayerRef}
              className="absolute inset-0 overflow-hidden"
              style={{ pointerEvents: "none" }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
