import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { Book } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  clearStoredHandle,
  computeFileHash,
  hasStoredHandle,
  pickPDFFile,
  reopenFile,
  saveHandle,
  supportsFileSystemAccess,
} from "@/hooks/useFileHandle";

// ─── Types ────────────────────────────────────────────────────────────────────

type BookRecord = {
  id: number;
  title: string;
  filename: string;
  fileHash: string | null;
  pageCount: number | null;
  lastReadPage: number | null;
  coverDataUrl: string | null;
  createdAt: Date;
};

type HandleState = "stored" | "none" | "loading";

// ─── BookCard ─────────────────────────────────────────────────────────────────

function BookCard({
  book,
  onOpen,
  onDelete,
}: {
  book: BookRecord;
  onOpen: (book: BookRecord) => void;
  onDelete: (bookId: number) => void;
}) {
  const [handleState, setHandleState] = useState<HandleState>("loading");
  const progress =
    book.pageCount && book.lastReadPage && book.pageCount > 0
      ? Math.round(((book.lastReadPage - 1) / book.pageCount) * 100)
      : 0;

  useEffect(() => {
    if (!supportsFileSystemAccess()) {
      setHandleState("none");
      return;
    }
    hasStoredHandle(book.id).then((has) => setHandleState(has ? "stored" : "none"));
  }, [book.id]);

  return (
    <div className="book-card group relative flex flex-col gap-3 p-5 border border-[var(--ink-faint)] bg-[var(--cream)] hover:border-[var(--gold)] transition-colors duration-200 cursor-pointer">
      {/* Cover thumbnail or fallback icon */}
      {book.coverDataUrl ? (
        <div className="w-full aspect-[3/4] overflow-hidden rounded-sm mb-1 bg-[var(--color-cream-dark)]">
          <img
            src={book.coverDataUrl}
            alt={`Cover of ${book.title}`}
            className="w-full h-full object-cover"
          />
        </div>
      ) : (
        <div className="text-[var(--gold)] mb-1">
          <Book size={20} strokeWidth={1.5} />
        </div>
      )}

      {/* Title */}
      <h3 className="font-serif text-base font-semibold text-[var(--ink)] leading-snug line-clamp-3">
        {book.title}
      </h3>

      {/* Meta */}
      <p className="text-[10px] tracking-widest uppercase text-[var(--ink-muted)] font-sans">PDF</p>

      {/* Progress bar */}
      {book.pageCount && book.pageCount > 0 ? (
        <div className="mt-1">
          <div className="h-px w-full bg-[var(--ink-faint)] relative">
            <div
              className="absolute left-0 top-0 h-px bg-[var(--gold)] transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-[10px] text-[var(--ink-muted)] mt-1 font-sans">
            {progress > 0 ? `${progress}% · p.${book.lastReadPage} of ${book.pageCount}` : `${book.pageCount} pages`}
          </p>
        </div>
      ) : (
        <div className="h-px w-full bg-[var(--ink-faint)]" />
      )}

      {/* Date */}
      <p className="text-[10px] text-[var(--ink-muted)] font-sans mt-auto">
        {new Date(book.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
      </p>

      {/* Actions */}
      <div className="flex gap-2 mt-1">
        <Button
          size="sm"
          variant="outline"
          className="flex-1 text-xs border-[var(--ink-faint)] text-[var(--ink)] hover:border-[var(--gold)] hover:text-[var(--gold)]"
          onClick={() => onOpen(book)}
        >
          {handleState === "stored" ? "Continue reading" : "Open file"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-xs text-[var(--ink-muted)] hover:text-red-500 px-2"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(book.id);
          }}
        >
          ✕
        </Button>
      </div>
    </div>
  );
}

// ─── Home ─────────────────────────────────────────────────────────────────────

export default function Home() {
  const { user, loading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const [isDragging, setIsDragging] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const dropRef = useRef<HTMLDivElement>(null);

  const { data: books = [], refetch } = trpc.books.list.useQuery(undefined, {
    enabled: isAuthenticated,
  });

  const registerBook = trpc.books.register.useMutation();
  const deleteBook = trpc.books.delete.useMutation({
    onSuccess: () => refetch(),
  });

  // ── Open a file and navigate to the reader ──────────────────────────────────
  const openAndNavigate = useCallback(
    async (file: File, bookId?: number) => {
      setIsOpening(true);
      try {
        // Compute hash for identity matching
        const fileHash = await computeFileHash(file);

        // Check if this file matches an existing book by hash
        const existing = (books as BookRecord[]).find((b) => b.fileHash === fileHash);
        if (existing) {
          // Store the handle for the existing book and navigate
          if (supportsFileSystemAccess() && bookId === undefined) {
            // handle already stored by pickPDFFile
          }
          // Pass the file via sessionStorage (ArrayBuffer → base64 is too large; use object URL)
          const objectUrl = URL.createObjectURL(file);
          sessionStorage.setItem(`pdf-url-${existing.id}`, objectUrl);
          navigate(`/reader/${existing.id}`);
          return;
        }

        // New book — register metadata
        const title = file.name.replace(/\.pdf$/i, "").replace(/[_-]/g, " ");
        const book = await registerBook.mutateAsync({
          filename: file.name,
          title,
          fileHash,
        });

        if (book) {
          const objectUrl = URL.createObjectURL(file);
          sessionStorage.setItem(`pdf-url-${book.id}`, objectUrl);
          // If we have a file handle from FSAA, save it now that we know the bookId
          if (supportsFileSystemAccess() && bookId === undefined) {
            // Re-pick is handled by pickPDFFile which stores the handle with the bookId
            // For new books we need to store the handle after registration
            // The handle was stored with bookId=undefined; re-store with real id
            // This is handled below in the pickPDFFile flow
          }
          navigate(`/reader/${book.id}`);
          refetch();
        }
      } catch (err) {
        console.error("Failed to open file:", err);
      } finally {
        setIsOpening(false);
      }
    },
    [books, registerBook, navigate, refetch]
  );

  // ── Pick a new file ─────────────────────────────────────────────────────────
  const handlePickFile = useCallback(async () => {
    try {
      const picked = await pickPDFFile();
      if (!picked) return;
      const { file, handle } = picked;
      const fileHash = await computeFileHash(file);
      const existing = (books as BookRecord[]).find((b) => b.fileHash === fileHash);

      if (existing) {
        // Re-save handle with the correct bookId (first open stored it without one)
        if (handle) await saveHandle(existing.id, handle).catch(() => {});
        const objectUrl = URL.createObjectURL(file);
        sessionStorage.setItem(`pdf-url-${existing.id}`, objectUrl);
        navigate(`/reader/${existing.id}`);
        return;
      }

      // New book — register metadata then save handle
      const title = file.name.replace(/\.pdf$/i, "").replace(/[_-]/g, " ");
      const book = await registerBook.mutateAsync({ filename: file.name, title, fileHash });
      if (book) {
        if (handle) await saveHandle(book.id, handle).catch(() => {});
        const objectUrl = URL.createObjectURL(file);
        sessionStorage.setItem(`pdf-url-${book.id}`, objectUrl);
        navigate(`/reader/${book.id}`);
        refetch();
      }
    } catch (err: any) {
      if (err?.message !== "File picker cancelled") console.error(err);
    }
  }, [books, registerBook, navigate, refetch]);

  // ── Re-open an existing book ────────────────────────────────────────────────
  const handleOpenBook = useCallback(
    async (book: BookRecord) => {
      setIsOpening(true);
      try {
        // Try File System Access API re-open first
        if (supportsFileSystemAccess()) {
          const file = await reopenFile(book.id);
          if (file) {
            const objectUrl = URL.createObjectURL(file);
            sessionStorage.setItem(`pdf-url-${book.id}`, objectUrl);
            navigate(`/reader/${book.id}`);
            return;
          }
        }
        // Fallback: show file picker
        const picked = await pickPDFFile(book.id);
        if (!picked) return;
        const { file, handle } = picked;
        const objectUrl = URL.createObjectURL(file);
        sessionStorage.setItem(`pdf-url-${book.id}`, objectUrl);
        navigate(`/reader/${book.id}`);
      } catch (err: any) {
        if (err?.name !== "AbortError" && err?.message !== "File picker cancelled") console.error(err);
      } finally {
        setIsOpening(false);
      }
    },
    [navigate]
  );

  // ── Delete a book ───────────────────────────────────────────────────────────
  const handleDelete = useCallback(
    async (bookId: number) => {
      await clearStoredHandle(bookId);
      deleteBook.mutate({ bookId });
    },
    [deleteBook]
  );

  // ── Drag and drop ───────────────────────────────────────────────────────────
  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const file = Array.from(e.dataTransfer.files).find((f) => f.type === "application/pdf");
      if (file) await openAndNavigate(file);
    },
    [openAndNavigate]
  );

  // ── Auth gate ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--cream)] flex items-center justify-center">
        <div className="w-4 h-4 border border-[var(--gold)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[var(--cream)] flex flex-col items-center justify-center gap-8 px-4">
        <div className="text-center">
          <div className="flex items-center justify-center gap-2 mb-6">
            <Book size={20} className="text-[var(--gold)]" strokeWidth={1.5} />
            <span className="font-serif text-xl tracking-tight text-[var(--ink)]">Folio</span>
          </div>
          <h1 className="font-serif text-4xl md:text-5xl text-[var(--ink)] mb-4 leading-tight">
            Read with intelligence.
          </h1>
          <p className="text-[var(--ink-muted)] font-sans text-sm max-w-sm mx-auto leading-relaxed">
            Open any PDF, highlight passages, chat with an AI that knows your book, and build a structured knowledge base as you read.
          </p>
        </div>
        <a href={getLoginUrl()}>
          <Button className="bg-[var(--ink)] text-[var(--cream)] hover:bg-[var(--ink-muted)] font-sans text-sm px-8 py-2 rounded-none tracking-wide">
            Sign in to begin
          </Button>
        </a>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--cream)]">
      {/* Header */}
      <header className="border-b border-[var(--ink-faint)] px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Book size={18} className="text-[var(--gold)]" strokeWidth={1.5} />
          <span className="font-serif text-lg tracking-tight text-[var(--ink)]">Folio</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-xs text-[var(--ink-muted)] font-sans tracking-wide uppercase">
            {user?.name ?? "Reader"}
          </span>
        </div>
      </header>

      {/* Main */}
      <main className="max-w-5xl mx-auto px-6 py-12">
        {/* Section label */}
        <div className="mb-2">
          <p className="text-[10px] tracking-widest uppercase text-[var(--gold)] font-sans">Your Library</p>
          <div className="h-px w-8 bg-[var(--gold)] mt-1 mb-4" />
        </div>

        <div className="flex items-end justify-between mb-8">
          <h1 className="font-serif text-4xl text-[var(--ink)]">Reading List</h1>
          <span className="text-xs text-[var(--ink-muted)] font-sans tracking-widest uppercase">
            {books.length} {books.length === 1 ? "book" : "books"}
          </span>
        </div>

        {/* Drop zone */}
        <div
          ref={dropRef}
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={handlePickFile}
          className={`
            mb-10 border border-dashed transition-all duration-200 cursor-pointer
            flex flex-col items-center justify-center py-10 gap-3
            ${isDragging
              ? "border-[var(--gold)] bg-[var(--gold)]/5"
              : "border-[var(--ink-faint)] hover:border-[var(--gold)] hover:bg-[var(--gold)]/5"
            }
          `}
        >
          <div className="text-[var(--ink-faint)]">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>
          <p className="text-[10px] tracking-widest uppercase text-[var(--ink-muted)] font-sans">
            {isOpening ? "Opening…" : "Drop a PDF here"}
          </p>
          <p className="text-xs text-[var(--ink-faint)] font-sans">or click to browse — max 200MB</p>
        </div>

        {/* Book grid */}
        {books.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {(books as BookRecord[]).map((book) => (
              <BookCard
                key={book.id}
                book={book}
                onOpen={handleOpenBook}
                onDelete={handleDelete}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-16">
            <p className="text-[var(--ink-faint)] font-serif text-lg">Your library is empty.</p>
            <p className="text-[var(--ink-muted)] font-sans text-xs mt-2 tracking-wide">
              Open a PDF above to begin reading.
            </p>
          </div>
        )}

        {/* FSAA note for Firefox/Safari */}
        {!supportsFileSystemAccess() && (
          <p className="mt-8 text-center text-[10px] text-[var(--ink-faint)] font-sans tracking-wide">
            For one-click re-open, use Chrome or Edge. Firefox and Safari require re-selecting the file each session.
          </p>
        )}
      </main>
    </div>
  );
}
