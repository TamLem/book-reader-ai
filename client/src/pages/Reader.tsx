import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import AIChatPanel from "@/components/AIChatPanel";
import NotesPanel from "@/components/NotesPanel";
import PDFViewer, { HighlightData } from "@/components/PDFViewer";
import SelectionToolbar from "@/components/SelectionToolbar";
import AISettingsPanel from "@/components/AISettingsPanel";
import {
  ResizableHandle,
  ResizablePanelGroup,
  ResizablePanel,
} from "@/components/ui/resizable";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileText,
  FolderOpen,
  LogIn,
  MessageSquare,
  PanelRight,
  Settings2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { toast } from "sonner";
import {
  pickPDFFile,
  reopenFile,
  supportsFileSystemAccess,
  saveHandle,
} from "@/hooks/useFileHandle";

type BottomPanel = "notes" | "none";
type RightPanel = "chat" | "none";

interface SelectionState {
  text: string;
  pageNumber: number;
  rects: any[];
  clientX: number;
  clientY: number;
}

export default function Reader() {
  const { bookId: bookIdStr } = useParams<{ bookId: string }>();
  const bookId = parseInt(bookIdStr ?? "0");
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [, navigate] = useLocation();

  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [quotedText, setQuotedText] = useState<string>("");
  const [bottomPanel, setBottomPanel] = useState<BottomPanel>("none");
  const [rightPanel, setRightPanel] = useState<RightPanel>("chat");
  const [showSettings, setShowSettings] = useState(false);
  const [bookContext, setBookContext] = useState("");
  const [noteSelectedText, setNoteSelectedText] = useState<string>("");
  const [noteSelectedPage, setNoteSelectedPage] = useState<number | undefined>();
  const [noteHighlightId, setNoteHighlightId] = useState<number | undefined>();
  const [localPdfUrl, setLocalPdfUrl] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    const bookIdNum = parseInt(new URL(window.location.href).pathname.split("/").pop() ?? "0");
    return sessionStorage.getItem(`pdf-url-${bookIdNum}`) ?? undefined;
  });
  const [reopening, setReopening] = useState(false);

  const utils = trpc.useUtils();

  const { data: book, isLoading: bookLoading } = trpc.books.get.useQuery(
    { bookId },
    { enabled: isAuthenticated && bookId > 0 }
  );

  const { data: highlights } = trpc.highlights.list.useQuery(
    { bookId },
    { enabled: isAuthenticated && bookId > 0 }
  );

  const createHighlightMutation = trpc.highlights.create.useMutation({
    onSuccess: () => {
      utils.highlights.list.invalidate({ bookId });
      toast.success("Highlight saved");
    },
    onError: () => toast.error("Failed to save highlight"),
  });

  const updateTextMutation = trpc.books.updateText.useMutation();
  const updateProgressMutation = trpc.books.updateProgress.useMutation();
  const updateCoverMutation = trpc.books.updateCover.useMutation();

  // Debounced progress save — fires 2s after page change
  const progressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlePageChange = useCallback(
    (page: number, _total: number) => {
      if (progressTimerRef.current) clearTimeout(progressTimerRef.current);
      progressTimerRef.current = setTimeout(() => {
        updateProgressMutation.mutate({ bookId, page });
      }, 2000);
    },
    [bookId, updateProgressMutation]
  );

  const handleTextExtracted = useCallback(
    (text: string, pageCount: number) => {
      setBookContext(text);
      if (book && !book.extractedText) {
        updateTextMutation.mutate({ bookId, extractedText: text, pageCount });
      }
    },
    [book, bookId, updateTextMutation]
  );

  const handleCoverGenerated = useCallback(
    (dataUrl: string) => {
      if (book && !book.coverDataUrl) {
        updateCoverMutation.mutate({ bookId, coverDataUrl: dataUrl });
      }
    },
    [book, bookId, updateCoverMutation]
  );

  const handleTextSelect = useCallback((sel: SelectionState) => {
    setSelection(sel);
  }, []);

  const handleHighlight = useCallback(
    (color: "yellow" | "blue" | "green" | "rose") => {
      if (!selection) return;
      createHighlightMutation.mutate({
        bookId,
        pageNumber: selection.pageNumber,
        selectedText: selection.text,
        color,
        rects: JSON.stringify(selection.rects),
      });
      setSelection(null);
      window.getSelection()?.removeAllRanges();
    },
    [selection, bookId, createHighlightMutation]
  );

  const handleAskAI = useCallback(() => {
    if (!selection) return;
    setQuotedText(selection.text);
    setRightPanel("chat");
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  }, [selection]);

  const handleCreateNote = useCallback(() => {
    if (!selection) return;
    setNoteSelectedText(selection.text);
    setNoteSelectedPage(selection.pageNumber);
    setNoteHighlightId(undefined);
    setBottomPanel("notes");
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  }, [selection]);

  // Jump to a specific page (for highlight-to-note linking)
  const handleJumpToHighlight = useCallback((highlightId: number, pageNumber: number) => {
    const el = document.getElementById(`pdf-page-${pageNumber}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  }, []);

  // Re-open file when navigating directly to /reader/:id without sessionStorage URL
  const handleReopenFile = useCallback(async () => {
    setReopening(true);
    try {
      if (supportsFileSystemAccess()) {
        const file = await reopenFile(bookId);
        if (file) {
          const objectUrl = URL.createObjectURL(file);
          sessionStorage.setItem(`pdf-url-${bookId}`, objectUrl);
          setLocalPdfUrl(objectUrl);
          return;
        }
      }
      // Fallback: show file picker
      const picked = await pickPDFFile(bookId);
      if (!picked) return;
      const { file, handle } = picked;
      if (handle) await saveHandle(bookId, handle, file.name).catch(() => {});
      const objectUrl = URL.createObjectURL(file);
      sessionStorage.setItem(`pdf-url-${bookId}`, objectUrl);
      setLocalPdfUrl(objectUrl);
    } catch (err: any) {
      if (err?.name !== "AbortError" && err?.message !== "File picker cancelled") {
        toast.error("Could not open file");
        console.error(err);
      }
    } finally {
      setReopening(false);
    }
  }, [bookId]);

  const effectiveContext = bookContext || book?.extractedText || "";

  // ── Loading / auth states ────────────────────────────────────────────────────
  if (authLoading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ background: "var(--color-cream)" }}
      >
        <div className="w-8 h-0.5 bg-[var(--color-gold)] animate-pulse" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-4"
        style={{ background: "var(--color-cream)" }}
      >
        <div className="text-label mb-2">Sign in to read</div>
        <a
          href={getLoginUrl()}
          className="flex items-center gap-2 px-5 py-2.5 bg-[var(--color-ink)] text-[var(--color-cream)] text-sm rounded-sm hover:opacity-90 transition-opacity"
          style={{ fontFamily: "var(--font-sans)" }}
        >
          <LogIn size={14} /> Sign In
        </a>
      </div>
    );
  }

  if (bookLoading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ background: "var(--color-cream)" }}
      >
        <div className="text-center">
          <div className="text-label mb-4">Opening book…</div>
          <div className="w-16 h-0.5 bg-[var(--color-gold)] animate-pulse mx-auto" />
        </div>
      </div>
    );
  }

  if (!book) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-4"
        style={{ background: "var(--color-cream)" }}
      >
        <div className="text-label">Book not found</div>
        <button
          onClick={() => navigate("/")}
          className="text-sm underline"
          style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-muted)" }}
        >
          Back to library
        </button>
      </div>
    );
  }

  const highlightData: HighlightData[] = (highlights ?? []).map((h) => ({
    id: h.id,
    pageNumber: h.pageNumber,
    selectedText: h.selectedText,
    color: h.color,
    rects: h.rects ?? undefined,
  }));

  return (
    <div
      className="flex flex-col h-screen overflow-hidden"
      style={{ background: "var(--color-cream)" }}
    >
      {/* ── Top bar ──────────────────────────────────────────────────────────── */}
      <header
        className="flex items-center justify-between px-5 py-3 border-b flex-shrink-0"
        style={{
          borderColor: "var(--color-cream-border)",
          background: "var(--color-cream)",
          zIndex: 10,
        }}
      >
        <div className="flex items-center gap-4 min-w-0">
          <button
            onClick={() => navigate("/")}
            className="flex items-center gap-2 flex-shrink-0 hover:opacity-70 transition-opacity"
          >
            <BookOpen size={18} className="text-[var(--color-gold-dark)]" />
            <span className="font-display font-bold text-base text-[var(--color-ink)]">
              Folio
            </span>
          </button>
          <div className="w-px h-4 bg-[var(--color-cream-border)]" />
          <h1 className="font-display font-semibold text-sm truncate text-[var(--color-ink)]">
            {book.title}
          </h1>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {/* AI Settings */}
          <button
            onClick={() => setShowSettings((v) => !v)}
            className={`p-1.5 rounded-sm border transition-all ${
              showSettings
                ? "bg-[var(--color-ink)] text-[var(--color-cream)] border-[var(--color-ink)]"
                : "border-[var(--color-cream-border)] text-[var(--color-ink-muted)] hover:border-[var(--color-ink-faint)]"
            }`}
            title="AI settings"
          >
            <Settings2 size={14} />
          </button>

          {/* Notes toggle */}
          <button
            onClick={() =>
              setBottomPanel(bottomPanel === "notes" ? "none" : "notes")
            }
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-sm border transition-all ${
              bottomPanel === "notes"
                ? "bg-[var(--color-ink)] text-[var(--color-cream)] border-[var(--color-ink)]"
                : "border-[var(--color-cream-border)] text-[var(--color-ink-muted)] hover:border-[var(--color-ink-faint)]"
            }`}
            style={{ fontFamily: "var(--font-sans)" }}
          >
            <FileText size={12} />
            Notes
            {bottomPanel === "notes" ? (
              <ChevronDown size={11} />
            ) : (
              <ChevronUp size={11} />
            )}
          </button>

          {/* Chat toggle */}
          <button
            onClick={() =>
              setRightPanel(rightPanel === "chat" ? "none" : "chat")
            }
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-sm border transition-all ${
              rightPanel === "chat"
                ? "bg-[var(--color-ink)] text-[var(--color-cream)] border-[var(--color-ink)]"
                : "border-[var(--color-cream-border)] text-[var(--color-ink-muted)] hover:border-[var(--color-ink-faint)]"
            }`}
            style={{ fontFamily: "var(--font-sans)" }}
          >
            <MessageSquare size={12} />
            AI Chat
            <PanelRight size={11} />
          </button>
        </div>
      </header>

      {/* ── AI Settings slide-down panel ─────────────────────────────────────── */}
      {showSettings && (
        <div
          className="border-b flex-shrink-0 animate-slide-up"
          style={{ borderColor: "var(--color-cream-border)" }}
        >
          <AISettingsPanel onClose={() => setShowSettings(false)} />
        </div>
      )}

      {/* ── No local file — re-open prompt ────────────────────────────────────── */}
      {!localPdfUrl ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-6 px-6">
          <div className="text-center max-w-sm">
            <BookOpen size={32} className="text-[var(--color-gold)] mx-auto mb-4" strokeWidth={1.5} />
            <h2 className="font-display text-xl text-[var(--color-ink)] mb-2">{book.title}</h2>
            <p className="text-sm text-[var(--color-ink-muted)] font-sans leading-relaxed">
              The PDF file needs to be opened from your local disk. Your reading progress and notes are saved.
            </p>
          </div>
          <button
            onClick={handleReopenFile}
            disabled={reopening}
            className="flex items-center gap-2 px-6 py-3 bg-[var(--color-ink)] text-[var(--color-cream)] text-sm rounded-sm hover:opacity-90 disabled:opacity-50 transition-all"
            style={{ fontFamily: "var(--font-sans)" }}
          >
            <FolderOpen size={15} />
            {reopening ? "Opening…" : supportsFileSystemAccess() ? "Re-open file" : "Browse for file"}
          </button>
          <button
            onClick={() => navigate("/")}
            className="text-xs text-[var(--color-ink-faint)] hover:text-[var(--color-ink-muted)] transition-colors"
            style={{ fontFamily: "var(--font-sans)" }}
          >
            ← Back to library
          </button>
        </div>
      ) : (
        <>
          {/* ── Main content area ─────────────────────────────────────────────── */}
          <div className="flex flex-1 min-h-0">
            {rightPanel === "chat" ? (
              <ResizablePanelGroup direction="horizontal" className="flex-1 min-h-0">
                {/* PDF Viewer panel */}
                <ResizablePanel defaultSize={65} minSize={35}>
                  <PDFViewer
                    pdfUrl={localPdfUrl}
                    highlights={highlightData}
                    onTextSelect={handleTextSelect}
                    onTextExtracted={handleTextExtracted}
                    onPageChange={handlePageChange}
                    onCoverGenerated={handleCoverGenerated}
                    initialPage={book.lastReadPage ?? 1}
                  />
                </ResizablePanel>

                <ResizableHandle withHandle />

                {/* AI Chat panel */}
                <ResizablePanel defaultSize={35} minSize={20} maxSize={55}>
                  <div
                    className="h-full border-l"
                    style={{ borderColor: "var(--color-cream-border)" }}
                  >
                    <AIChatPanel
                      bookId={bookId}
                      bookTitle={book.title}
                      bookContext={effectiveContext}
                      quotedText={quotedText || undefined}
                      onClearQuote={() => setQuotedText("")}
                    />
                  </div>
                </ResizablePanel>
              </ResizablePanelGroup>
            ) : (
              /* No chat panel — full-width PDF */
              <div className="flex-1 min-w-0">
                <PDFViewer
                  pdfUrl={localPdfUrl}
                  highlights={highlightData}
                  onTextSelect={handleTextSelect}
                  onTextExtracted={handleTextExtracted}
                  onPageChange={handlePageChange}
                  onCoverGenerated={handleCoverGenerated}
                  initialPage={book.lastReadPage ?? 1}
                />
              </div>
            )}
          </div>

          {/* ── Bottom panel: Notes ─────────────────────────────────────────────── */}
          {bottomPanel === "notes" && (
            <div
              className="flex-shrink-0 border-t animate-slide-up"
              style={{ height: "340px", borderColor: "var(--color-cream-border)" }}
            >
              <NotesPanel
                bookId={bookId}
                bookTitle={book.title}
                selectedText={noteSelectedText || undefined}
                selectedPage={noteSelectedPage}
                selectedHighlightId={noteHighlightId}
                onClose={() => {
                  setBottomPanel("none");
                }}
                onJumpToHighlight={handleJumpToHighlight}
              />
            </div>
          )}

          {/* ── Selection toolbar ─────────────────────────────────────────────── */}
          {selection && (
            <SelectionToolbar
              x={selection.clientX}
              y={selection.clientY}
              text={selection.text}
              onHighlight={handleHighlight}
              onAskAI={handleAskAI}
              onCreateNote={handleCreateNote}
              onDismiss={() => {
                setSelection(null);
                window.getSelection()?.removeAllRanges();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
