import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { BookOpen, LogIn, Plus, Trash2, Upload } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

export default function Home() {
  const { user, isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: books, refetch } = trpc.books.list.useQuery(undefined, {
    enabled: isAuthenticated,
  });

  const uploadMutation = trpc.books.upload.useMutation({
    onSuccess: (book) => {
      if (book) {
        toast.success("Book uploaded successfully");
        refetch();
        navigate(`/reader/${book.id}`);
      }
    },
    onError: () => toast.error("Failed to upload book"),
  });

  const deleteMutation = trpc.books.delete.useMutation({
    onSuccess: () => { toast.success("Book removed"); refetch(); },
    onError: () => toast.error("Failed to remove book"),
  });

  const handleFile = useCallback(async (file: File) => {
    if (!file || file.type !== "application/pdf") {
      toast.error("Please upload a PDF file");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      toast.error("File too large. Maximum 50MB.");
      return;
    }
    setUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async (e) => {
        const base64 = (e.target?.result as string).split(",")[1];
        const title = file.name.replace(/\.pdf$/i, "").replace(/[-_]/g, " ");
        await uploadMutation.mutateAsync({
          filename: file.name,
          title,
          fileBase64: base64,
          mimeType: "application/pdf",
        });
        setUploading(false);
      };
      reader.readAsDataURL(file);
    } catch {
      setUploading(false);
    }
  }, [uploadMutation]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: "var(--color-cream)" }}>
        <div className="text-center">
          <div className="text-label mb-4">Loading</div>
          <div className="w-8 h-0.5 bg-[var(--color-gold)] mx-auto animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen" style={{ background: "var(--color-cream)" }}>
      {/* Header */}
      <header className="border-b border-[var(--color-cream-border)]">
        <div className="container py-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BookOpen size={20} className="text-[var(--color-gold-dark)]" />
            <span className="font-display text-xl font-bold tracking-tight text-[var(--color-ink)]">Folio</span>
          </div>
          {isAuthenticated ? (
            <div className="flex items-center gap-4">
              <span className="text-label">{user?.name ?? user?.email}</span>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-sm border border-[var(--color-ink)] text-[var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-[var(--color-cream)] transition-colors"
                style={{ fontFamily: "var(--font-sans)" }}
              >
                <Plus size={14} />
                Add Book
              </button>
            </div>
          ) : (
            <a
              href={getLoginUrl()}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-sm bg-[var(--color-ink)] text-[var(--color-cream)] hover:opacity-90 transition-opacity"
              style={{ fontFamily: "var(--font-sans)" }}
            >
              <LogIn size={14} />
              Sign In
            </a>
          )}
        </div>
      </header>

      <main className="container py-16">
        {!isAuthenticated ? (
          /* Landing hero */
          <div className="max-w-3xl">
            <div className="text-label mb-6">Intelligent Reading</div>
            <div className="divider-line-gold mb-8" />
            <h1 className="text-display mb-8 text-[var(--color-ink)]">
              Read deeper.<br />
              <span className="italic text-[var(--color-ink-muted)]">Think further.</span>
            </h1>
            <p className="text-lg mb-10" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink-muted)", maxWidth: "36rem", lineHeight: "1.8" }}>
              Folio is your AI-powered reading companion. Upload any PDF, highlight passages, ask questions about the text, and build a structured knowledge base as you read.
            </p>
            <div className="flex items-center gap-8 mb-16">
              <a
                href={getLoginUrl()}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[var(--color-ink)] text-[var(--color-cream)] text-sm font-medium rounded-sm hover:opacity-90 transition-opacity"
                style={{ fontFamily: "var(--font-sans)" }}
              >
                <LogIn size={14} />
                Begin Reading
              </a>
              <span className="text-label text-[var(--color-ink-faint)]">Free to use</span>
            </div>
            {/* Feature grid */}
            <div className="grid grid-cols-3 gap-px border border-[var(--color-cream-border)] rounded-sm overflow-hidden">
              {[
                { label: "PDF Viewer", desc: "Render any PDF with page navigation and zoom controls" },
                { label: "AI Chat", desc: "Ask questions about the book with full-text context" },
                { label: "Smart Notes", desc: "Create AI-organized notes from any highlighted passage" },
              ].map((f) => (
                <div key={f.label} className="p-6 bg-[var(--color-card)]">
                  <div className="text-label mb-3">{f.label}</div>
                  <p className="text-sm" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink-muted)", lineHeight: "1.6" }}>{f.desc}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Library */
          <div>
            <div className="flex items-end justify-between mb-10">
              <div>
                <div className="text-label mb-3">Your Library</div>
                <div className="divider-line-gold mb-4" />
                <h2 className="text-headline text-[var(--color-ink)]">Reading List</h2>
              </div>
              <span className="text-label text-[var(--color-ink-faint)]">{books?.length ?? 0} books</span>
            </div>

            {/* Upload zone */}
            <div
              onDrop={handleDrop}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-sm p-10 text-center cursor-pointer transition-all mb-10 ${
                dragOver
                  ? "border-[var(--color-gold)] bg-[var(--color-gold-light)]"
                  : "border-[var(--color-cream-border)] hover:border-[var(--color-ink-faint)]"
              }`}
            >
              {uploading ? (
                <div>
                  <div className="text-label mb-2">Uploading…</div>
                  <div className="w-16 h-0.5 bg-[var(--color-gold)] mx-auto animate-pulse" />
                </div>
              ) : (
                <div>
                  <Upload size={24} className="mx-auto mb-3 text-[var(--color-ink-faint)]" />
                  <div className="text-label mb-1">Drop a PDF here</div>
                  <p className="text-sm" style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}>or click to browse — max 50MB</p>
                </div>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
            />

            {/* Book grid */}
            {books && books.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {books.map((book) => (
                  <div
                    key={book.id}
                    className="group relative border border-[var(--color-cream-border)] rounded-sm p-6 bg-[var(--color-card)] hover:border-[var(--color-ink-faint)] hover:shadow-md transition-all cursor-pointer animate-fade-in"
                    onClick={() => navigate(`/reader/${book.id}`)}
                  >
                    <div className="flex items-start justify-between mb-4">
                      <BookOpen size={18} className="text-[var(--color-gold-dark)] mt-0.5 flex-shrink-0" />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (confirm("Remove this book?")) deleteMutation.mutate({ bookId: book.id });
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[var(--color-cream-dark)] transition-all text-[var(--color-ink-faint)] hover:text-red-500"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <h3 className="font-display font-bold text-base leading-tight mb-2 text-[var(--color-ink)] line-clamp-2">{book.title}</h3>
                    <div className="text-label text-[var(--color-ink-faint)]">
                      {book.pageCount ? `${book.pageCount} pages` : "PDF"}
                    </div>
                    {/* Reading progress bar */}
                    {book.pageCount && book.pageCount > 0 && (book.lastReadPage ?? 1) > 1 && (
                      <div className="mt-3">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-xs" style={{ fontFamily: "var(--font-sans)", color: "var(--color-gold-dark)" }}>Continue reading</span>
                          <span className="text-xs" style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}>
                            p. {book.lastReadPage} / {book.pageCount}
                          </span>
                        </div>
                        <div className="w-full h-0.5 bg-[var(--color-cream-border)] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[var(--color-gold-dark)] rounded-full transition-all"
                            style={{ width: `${Math.min(100, Math.round(((book.lastReadPage ?? 1) / book.pageCount) * 100))}%` }}
                          />
                        </div>
                      </div>
                    )}
                    <div className="mt-4 pt-4 border-t border-[var(--color-cream-border)]">
                      <span className="text-xs" style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}>
                        {new Date(book.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-16">
                <BookOpen size={32} className="mx-auto mb-4 text-[var(--color-cream-border)]" />
                <div className="text-label mb-2">No books yet</div>
                <p className="text-sm" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink-faint)" }}>Upload your first PDF to begin reading</p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
