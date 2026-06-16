import { Bot, Highlighter, MessageSquareQuote, StickyNote, X } from "lucide-react";
import { useEffect, useRef } from "react";

interface SelectionToolbarProps {
  x: number;
  y: number;
  text: string;
  onHighlight: (color: "yellow" | "blue" | "green" | "rose") => void;
  onAskAI: () => void;
  onCreateNote: () => void;
  onDismiss: () => void;
}

const COLORS: Array<{ key: "yellow" | "blue" | "green" | "rose"; bg: string; label: string }> = [
  { key: "yellow", bg: "rgba(255, 230, 0, 0.7)", label: "Yellow" },
  { key: "blue",   bg: "rgba(100, 160, 255, 0.7)", label: "Blue" },
  { key: "green",  bg: "rgba(80, 200, 120, 0.7)", label: "Green" },
  { key: "rose",   bg: "rgba(255, 100, 120, 0.7)", label: "Rose" },
];

export default function SelectionToolbar({ x, y, text, onHighlight, onAskAI, onCreateNote, onDismiss }: SelectionToolbarProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onDismiss();
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onDismiss]);

  // Position: clamp to viewport
  const toolbarWidth = 260;
  const viewportWidth = window.innerWidth;
  const left = Math.min(Math.max(x - toolbarWidth / 2, 8), viewportWidth - toolbarWidth - 8);

  return (
    <div
      ref={ref}
      className="fixed z-50 animate-fade-in"
      style={{ left, top: y + 8 }}
    >
      <div
        className="rounded-sm shadow-lg border overflow-hidden"
        style={{
          background: "var(--color-card)",
          borderColor: "var(--color-cream-border)",
          boxShadow: "var(--shadow-lg)",
          width: `${toolbarWidth}px`,
        }}
      >
        {/* Selected text preview */}
        <div className="px-3 py-2 border-b" style={{ borderColor: "var(--color-cream-border)" }}>
          <p className="text-xs line-clamp-2 italic" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink-muted)" }}>
            "{text.slice(0, 80)}{text.length > 80 ? "…" : ""}"
          </p>
        </div>

        {/* Highlight colors */}
        <div className="px-3 py-2 flex items-center gap-2 border-b" style={{ borderColor: "var(--color-cream-border)" }}>
          <Highlighter size={12} className="text-[var(--color-ink-faint)]" />
          <span className="text-label text-[var(--color-ink-faint)] mr-1">Highlight</span>
          {COLORS.map((c) => (
            <button
              key={c.key}
              onClick={() => onHighlight(c.key)}
              title={c.label}
              className="w-5 h-5 rounded-full border-2 border-white shadow-sm hover:scale-110 transition-transform"
              style={{ background: c.bg }}
            />
          ))}
        </div>

        {/* Actions */}
        <div className="flex">
          <button
            onClick={onAskAI}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs hover:bg-[var(--color-cream-dark)] transition-colors border-r"
            style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-muted)", borderColor: "var(--color-cream-border)" }}
          >
            <MessageSquareQuote size={12} />
            Ask AI
          </button>
          <button
            onClick={onCreateNote}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs hover:bg-[var(--color-cream-dark)] transition-colors border-r"
            style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-muted)", borderColor: "var(--color-cream-border)" }}
          >
            <StickyNote size={12} />
            Note
          </button>
          <button
            onClick={onDismiss}
            className="px-3 py-2.5 hover:bg-[var(--color-cream-dark)] transition-colors"
          >
            <X size={12} className="text-[var(--color-ink-faint)]" />
          </button>
        </div>
      </div>
    </div>
  );
}
