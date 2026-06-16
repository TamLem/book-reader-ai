import { trpc } from "@/lib/trpc";
import { Bot, Download, Edit2, FileText, Link2, MapPin, Plus, Search, Sparkles, Tag, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Streamdown } from "streamdown";
import { toast } from "sonner";

interface NotesPanelProps {
  bookId: number;
  bookTitle: string;
  selectedText?: string;
  selectedPage?: number;
  selectedHighlightId?: number;
  onClose?: () => void;
  onJumpToHighlight?: (highlightId: number, pageNumber: number) => void;
}

interface NoteFormProps {
  bookId: number;
  bookTitle: string;
  selectedText?: string;
  selectedPage?: number;
  selectedHighlightId?: number;
  onDone: () => void;
}

function NoteForm({ bookId, bookTitle, selectedText, selectedPage, selectedHighlightId, onDone }: NoteFormProps) {
  const [content, setContent] = useState("");
  const [tags, setTags] = useState("");
  const [mode, setMode] = useState<"manual" | "ai">("manual");
  const [generating, setGenerating] = useState(false);
  const utils = trpc.useUtils();

  const createMutation = trpc.notes.create.useMutation({
    onSuccess: () => {
      utils.notes.list.invalidate({ bookId });
      toast.success("Note saved");
      onDone();
    },
    onError: () => toast.error("Failed to save note"),
  });

  const generateMutation = trpc.notes.generateAI.useMutation({
    onSuccess: () => {
      utils.notes.list.invalidate({ bookId });
      toast.success("AI note generated");
      onDone();
    },
    onError: () => toast.error("Failed to generate note"),
  });

  const handleSave = () => {
    if (!content.trim()) return;
    createMutation.mutate({
      bookId,
      pageNumber: selectedPage,
      selectedText,
      content: content.trim(),
      tags,
      highlightId: selectedHighlightId,
    });
  };

  const handleAIGenerate = () => {
    if (!selectedText) return;
    setGenerating(true);
    generateMutation.mutate({
      bookId,
      selectedText,
      bookTitle,
      pageNumber: selectedPage,
      highlightId: selectedHighlightId,
    }, { onSettled: () => setGenerating(false) });
  };

  return (
    <div className="p-4 border-b animate-slide-up" style={{ borderColor: "var(--color-cream-border)", background: "var(--color-cream)" }}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="text-label">New Note</div>
          {selectedHighlightId && (
            <span
              className="flex items-center gap-1 px-1.5 py-0.5 text-xs rounded-sm"
              style={{ fontFamily: "var(--font-sans)", background: "var(--color-gold-light)", color: "var(--color-gold-dark)" }}
            >
              <Link2 size={9} /> linked to highlight
            </span>
          )}
        </div>
        <button onClick={onDone} className="p-1 rounded hover:bg-[var(--color-cream-dark)] transition-colors">
          <X size={14} className="text-[var(--color-ink-faint)]" />
        </button>
      </div>

      {/* Mode toggle */}
      <div className="flex gap-1 mb-3 p-1 rounded-sm bg-[var(--color-cream-dark)]">
        <button
          onClick={() => setMode("manual")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded-sm transition-all ${
            mode === "manual" ? "bg-white shadow-sm text-[var(--color-ink)]" : "text-[var(--color-ink-muted)]"
          }`}
          style={{ fontFamily: "var(--font-sans)" }}
        >
          <Edit2 size={11} /> Manual
        </button>
        <button
          onClick={() => setMode("ai")}
          disabled={!selectedText}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded-sm transition-all disabled:opacity-40 ${
            mode === "ai" ? "bg-white shadow-sm text-[var(--color-ink)]" : "text-[var(--color-ink-muted)]"
          }`}
          style={{ fontFamily: "var(--font-sans)" }}
        >
          <Sparkles size={11} /> AI Generate
        </button>
      </div>

      {/* Selected text preview */}
      {selectedText && (
        <div className="chat-quote mb-3 text-xs line-clamp-3">
          {selectedText}
        </div>
      )}

      {mode === "manual" ? (
        <>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write your note…"
            rows={4}
            className="w-full resize-none bg-white border border-[var(--color-cream-border)] rounded-sm px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-gold)] transition-all mb-2"
            style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink)", lineHeight: "1.6" }}
          />
          <div className="flex items-center gap-2 mb-3">
            <Tag size={12} className="text-[var(--color-ink-faint)]" />
            <input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="flex-1 bg-transparent text-xs border-b border-[var(--color-cream-border)] focus:outline-none focus:border-[var(--color-ink-faint)] pb-0.5"
              style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-muted)" }}
            />
          </div>
          <button
            onClick={handleSave}
            disabled={!content.trim() || createMutation.isPending}
            className="w-full py-2 text-xs font-medium bg-[var(--color-ink)] text-[var(--color-cream)] rounded-sm hover:opacity-90 disabled:opacity-40 transition-all"
            style={{ fontFamily: "var(--font-sans)" }}
          >
            {createMutation.isPending ? "Saving…" : "Save Note"}
          </button>
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-xs" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink-muted)", lineHeight: "1.6" }}>
            The AI will generate a structured, organized note from the selected passage — including key insights, main points, connections, and questions to explore.
          </p>
          <button
            onClick={handleAIGenerate}
            disabled={!selectedText || generating || generateMutation.isPending}
            className="w-full py-2 text-xs font-medium flex items-center justify-center gap-2 bg-[var(--color-gold-dark)] text-white rounded-sm hover:opacity-90 disabled:opacity-40 transition-all"
            style={{ fontFamily: "var(--font-sans)" }}
          >
            <Sparkles size={12} />
            {generating || generateMutation.isPending ? "Generating…" : "Generate AI Note"}
          </button>
        </div>
      )}
    </div>
  );
}

export default function NotesPanel({
  bookId,
  bookTitle,
  selectedText,
  selectedPage,
  selectedHighlightId,
  onClose,
  onJumpToHighlight,
}: NotesPanelProps) {
  const [search, setSearch] = useState("");
  const [activeTag, setActiveTag] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editContent, setEditContent] = useState("");
  const utils = trpc.useUtils();

  const { data: notes, isLoading } = trpc.notes.list.useQuery(
    { bookId, search: search || undefined, tag: activeTag || undefined },
    { enabled: !!bookId }
  );

  const { refetch: fetchExport, isFetching: exporting } = trpc.notes.exportMarkdown.useQuery(
    { bookId },
    { enabled: false }
  );

  const handleExport = async () => {
    const result = await fetchExport();
    if (!result.data) { toast.error("No notes to export"); return; }
    const { markdown, title, count } = result.data;
    if (count === 0) { toast.error("No notes to export"); return; }
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^a-z0-9]/gi, "_").toLowerCase()}_notes.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${count} note${count !== 1 ? "s" : ""} as Markdown`);
  };

  // Collect all unique tags from notes for filter chips
  const { data: allNotes } = trpc.notes.list.useQuery({ bookId }, { enabled: !!bookId });
  const allTags = Array.from(
    new Set(
      (allNotes ?? []).flatMap((n) =>
        (n.tags ?? "").split(",").map((t) => t.trim()).filter((t) => t && t !== "ai-generated")
      )
    )
  );

  const updateMutation = trpc.notes.update.useMutation({
    onSuccess: () => {
      utils.notes.list.invalidate({ bookId });
      setEditingId(null);
      toast.success("Note updated");
    },
    onError: () => toast.error("Failed to update note"),
  });

  const deleteMutation = trpc.notes.delete.useMutation({
    onSuccess: () => {
      utils.notes.list.invalidate({ bookId });
      toast.success("Note deleted");
    },
    onError: () => toast.error("Failed to delete note"),
  });

  // Load highlights for page-jump context
  const { data: highlights } = trpc.highlights.list.useQuery({ bookId }, { enabled: !!bookId });
  const highlightMap = new Map((highlights ?? []).map((h) => [h.id, h]));

  return (
    <div className="flex flex-col h-full" style={{ background: "var(--color-card)" }}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-3 border-b"
        style={{ borderColor: "var(--color-cream-border)" }}
      >
        <div className="flex items-center gap-2">
          <FileText size={15} className="text-[var(--color-gold-dark)]" />
          <span className="text-label">Notes</span>
          {notes && <span className="text-xs ml-1 text-[var(--color-ink-faint)]" style={{ fontFamily: "var(--font-sans)" }}>({notes.length})</span>}
        </div>
        <div className="flex items-center gap-2">
          {notes && notes.length > 0 && (
            <button
              onClick={handleExport}
              disabled={exporting}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-sm border border-[var(--color-cream-border)] text-[var(--color-ink-muted)] hover:border-[var(--color-ink-faint)] hover:text-[var(--color-ink)] transition-all disabled:opacity-40"
              style={{ fontFamily: "var(--font-sans)" }}
              title="Export notes as Markdown"
            >
              <Download size={11} /> {exporting ? "Exporting…" : "Export .md"}
            </button>
          )}
          <button
            onClick={() => setShowForm(!showForm)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-sm border border-[var(--color-ink)] text-[var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-[var(--color-cream)] transition-all"
            style={{ fontFamily: "var(--font-sans)" }}
          >
            <Plus size={11} /> New
          </button>
          {onClose && (
            <button onClick={onClose} className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors">
              <X size={14} className="text-[var(--color-ink-faint)]" />
            </button>
          )}
        </div>
      </div>

      {/* Note form */}
      {showForm && (
        <NoteForm
          bookId={bookId}
          bookTitle={bookTitle}
          selectedText={selectedText}
          selectedPage={selectedPage}
          selectedHighlightId={selectedHighlightId}
          onDone={() => setShowForm(false)}
        />
      )}

      {/* Search */}
      <div className="px-4 py-2 border-b space-y-2" style={{ borderColor: "var(--color-cream-border)" }}>
        <div className="flex items-center gap-2 bg-[var(--color-cream-dark)] rounded-sm px-3 py-1.5">
          <Search size={12} className="text-[var(--color-ink-faint)] flex-shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes…"
            className="flex-1 bg-transparent text-xs focus:outline-none"
            style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink)" }}
          />
          {search && (
            <button onClick={() => setSearch("")} className="flex-shrink-0">
              <X size={11} className="text-[var(--color-ink-faint)]" />
            </button>
          )}
        </div>
        {/* Tag filter chips */}
        {allTags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => setActiveTag("")}
              className={`px-2 py-0.5 text-xs rounded-sm border transition-all ${
                !activeTag
                  ? "bg-[var(--color-ink)] text-[var(--color-cream)] border-[var(--color-ink)]"
                  : "border-[var(--color-cream-border)] text-[var(--color-ink-muted)] hover:border-[var(--color-ink-faint)]"
              }`}
              style={{ fontFamily: "var(--font-sans)" }}
            >
              All
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                onClick={() => setActiveTag(activeTag === tag ? "" : tag)}
                className={`px-2 py-0.5 text-xs rounded-sm border transition-all ${
                  activeTag === tag
                    ? "bg-[var(--color-gold-dark)] text-white border-[var(--color-gold-dark)]"
                    : "border-[var(--color-cream-border)] text-[var(--color-ink-muted)] hover:border-[var(--color-gold)]"
                }`}
                style={{ fontFamily: "var(--font-sans)" }}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Notes list */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="flex justify-center pt-8">
            <div className="w-8 h-0.5 bg-[var(--color-gold)] animate-pulse" />
          </div>
        ) : !notes || notes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <FileText size={24} className="text-[var(--color-cream-border)] mb-3" />
            <div className="text-label mb-1">{search ? "No results" : "No notes yet"}</div>
            <p className="text-xs" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink-faint)" }}>
              {search ? "Try a different search term" : "Select text and create your first note"}
            </p>
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: "var(--color-cream-border)" }}>
            {notes.map((note) => {
              const linkedHighlight = note.highlightId ? highlightMap.get(note.highlightId) : null;
              return (
                <div key={note.id} className="p-4 hover:bg-[var(--color-cream-dark)] transition-colors group animate-fade-in">
                  {/* Note meta */}
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      {note.tags?.includes("ai-generated") ? (
                        <Bot size={11} className="text-[var(--color-gold-dark)]" />
                      ) : (
                        <Edit2 size={11} className="text-[var(--color-ink-faint)]" />
                      )}
                      {note.pageNumber && (
                        <span className="text-label text-[var(--color-ink-faint)]">p. {note.pageNumber}</span>
                      )}
                      {/* Highlight link badge */}
                      {linkedHighlight && onJumpToHighlight && (
                        <button
                          onClick={() => onJumpToHighlight(linkedHighlight.id, linkedHighlight.pageNumber)}
                          className="flex items-center gap-1 px-1.5 py-0.5 text-xs rounded-sm transition-all hover:opacity-80"
                          style={{
                            fontFamily: "var(--font-sans)",
                            background: "var(--color-gold-light)",
                            color: "var(--color-gold-dark)",
                          }}
                          title={`Jump to highlight on page ${linkedHighlight.pageNumber}`}
                        >
                          <MapPin size={9} />
                          p. {linkedHighlight.pageNumber}
                        </button>
                      )}
                      {note.tags && note.tags !== "ai-generated" && (
                        <div className="flex gap-1">
                          {note.tags.split(",").filter(Boolean).filter(t => t.trim() !== "ai-generated").slice(0, 2).map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 text-xs rounded-sm"
                              style={{ fontFamily: "var(--font-sans)", background: "var(--color-gold-light)", color: "var(--color-gold-dark)" }}
                            >
                              {tag.trim()}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => { setEditingId(note.id); setEditContent(note.content); }}
                        className="p-1 rounded hover:bg-[var(--color-cream-border)] transition-colors"
                      >
                        <Edit2 size={11} className="text-[var(--color-ink-faint)]" />
                      </button>
                      <button
                        onClick={() => { if (confirm("Delete this note?")) deleteMutation.mutate({ noteId: note.id }); }}
                        className="p-1 rounded hover:bg-[var(--color-cream-border)] transition-colors"
                      >
                        <Trash2 size={11} className="text-red-400" />
                      </button>
                    </div>
                  </div>

                  {/* Original passage */}
                  {note.selectedText && (
                    <div className="chat-quote mb-2 text-xs line-clamp-2">{note.selectedText}</div>
                  )}

                  {/* Note content */}
                  {editingId === note.id ? (
                    <div className="space-y-2">
                      <textarea
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        rows={5}
                        className="w-full resize-none bg-white border border-[var(--color-cream-border)] rounded-sm px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-[var(--color-gold)]"
                        style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink)", lineHeight: "1.6" }}
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => updateMutation.mutate({ noteId: note.id, content: editContent })}
                          disabled={updateMutation.isPending}
                          className="flex-1 py-1 text-xs bg-[var(--color-ink)] text-[var(--color-cream)] rounded-sm hover:opacity-90 disabled:opacity-40"
                          style={{ fontFamily: "var(--font-sans)" }}
                        >
                          {updateMutation.isPending ? "Saving…" : "Save"}
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="flex-1 py-1 text-xs border border-[var(--color-cream-border)] rounded-sm hover:bg-[var(--color-cream-dark)]"
                          style={{ fontFamily: "var(--font-sans)" }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink)", lineHeight: "1.65" }}>
                      <Streamdown>{note.content.length > 400 ? note.content.slice(0, 400) + "…" : note.content}</Streamdown>
                    </div>
                  )}

                  <div className="mt-2">
                    <span className="text-xs" style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}>
                      {new Date(note.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
