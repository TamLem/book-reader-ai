import { trpc } from "@/lib/trpc";
import { Bot, Send, Trash2, X, Quote } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import { toast } from "sonner";

interface AIChatPanelProps {
  bookId: number;
  bookTitle: string;
  bookContext: string;
  quotedText?: string;
  onClearQuote?: () => void;
}

interface StreamMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  quotedText?: string;
  createdAt: Date;
  streaming?: boolean;
}

export default function AIChatPanel({ bookId, bookTitle, bookContext, quotedText, onClearQuote }: AIChatPanelProps) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  // Optimistic streaming messages appended on top of persisted history
  const [streamingMessages, setStreamingMessages] = useState<StreamMessage[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const utils = trpc.useUtils();

  const { data: history, isLoading } = trpc.chat.history.useQuery({ bookId });

  const clearMutation = trpc.chat.clear.useMutation({
    onSuccess: () => {
      setStreamingMessages([]);
      utils.chat.history.invalidate({ bookId });
      toast.success("Conversation cleared");
    },
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history, streamingMessages, sending]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 120) + "px";
    }
  }, [message]);

  // Clear streaming messages when history refreshes (means they've been persisted)
  useEffect(() => {
    if (history && history.length > 0 && streamingMessages.length > 0) {
      setStreamingMessages([]);
    }
  }, [history]);

  const handleSend = async () => {
    const trimmed = message.trim();
    if (!trimmed || sending) return;

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now()}`;

    // Optimistically add user message
    const userMsg: StreamMessage = {
      id: userMsgId,
      role: "user",
      content: trimmed,
      quotedText: quotedText || undefined,
      createdAt: new Date(),
    };

    // Placeholder for streaming assistant response
    const assistantMsg: StreamMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: new Date(),
      streaming: true,
    };

    setStreamingMessages((prev) => [...prev, userMsg, assistantMsg]);
    setSending(true);
    setMessage("");
    onClearQuote?.();

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const resp = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({
          bookId,
          message: trimmed,
          quotedText: quotedText || undefined,
          bookTitle,
          bookContext,
        }),
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            try {
              const parsed = JSON.parse(data);
              if (parsed.delta) {
                accumulated += parsed.delta;
                setStreamingMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: accumulated } : m
                  )
                );
              }
            } catch {
              // Skip malformed lines
            }
          } else if (line.startsWith("event: done")) {
            // Stream complete — refresh history from server
            setTimeout(() => {
              utils.chat.history.invalidate({ bookId });
              setSending(false);
            }, 300);
          } else if (line.startsWith("event: error")) {
            throw new Error("Stream error from server");
          }
        }
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast.error("Failed to send message");
        // Remove the optimistic messages on failure
        setStreamingMessages((prev) => prev.filter((m) => m.id !== userMsgId && m.id !== assistantMsgId));
      }
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Combine persisted history with in-flight streaming messages
  // Once history refreshes, streamingMessages will be cleared
  const allMessages: StreamMessage[] = [
    ...(history ?? []).map((m) => ({
      id: String(m.id),
      role: m.role as "user" | "assistant",
      content: m.content,
      quotedText: m.quotedText ?? undefined,
      createdAt: new Date(m.createdAt),
    })),
    ...streamingMessages,
  ];

  const isEmpty = !isLoading && allMessages.length === 0;

  return (
    <div className="flex flex-col h-full" style={{ background: "var(--color-card)" }}>
      {/* Panel header */}
      <div
        className="flex items-center justify-between px-4 py-3 border-b"
        style={{ borderColor: "var(--color-cream-border)" }}
      >
        <div className="flex items-center gap-2">
          <Bot size={16} className="text-[var(--color-gold-dark)]" />
          <span className="text-label">AI Assistant</span>
        </div>
        {allMessages.length > 0 && (
          <button
            onClick={() => clearMutation.mutate({ bookId })}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors text-[var(--color-ink-faint)] hover:text-red-500"
            title="Clear conversation"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {isLoading ? (
          <div className="flex justify-center pt-8">
            <div className="w-8 h-0.5 bg-[var(--color-gold)] animate-pulse" />
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-4 py-12">
            <Bot size={28} className="text-[var(--color-cream-border)] mb-4" />
            <div className="text-label mb-2">Ask about this book</div>
            <p className="text-xs" style={{ fontFamily: "var(--font-serif-body)", color: "var(--color-ink-faint)", lineHeight: "1.6" }}>
              Select text from the PDF to quote it, or ask any question about the content.
            </p>
            <div className="mt-6 space-y-2 w-full">
              {["What is the central argument?", "Explain the key themes", "Summarize the main ideas"].map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => setMessage(suggestion)}
                  className="w-full text-left text-xs px-3 py-2 rounded-sm border border-[var(--color-cream-border)] hover:border-[var(--color-ink-faint)] hover:bg-[var(--color-cream-dark)] transition-all"
                  style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-muted)" }}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {allMessages.map((msg) => (
              <div
                key={msg.id}
                className={`animate-slide-up ${msg.role === "user" ? "flex justify-end" : "flex justify-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-sm px-3 py-2.5 ${
                    msg.role === "user"
                      ? "bg-[var(--color-ink)] text-[var(--color-cream)]"
                      : "bg-[var(--color-cream-dark)] text-[var(--color-ink)]"
                  }`}
                >
                  {msg.role === "user" && msg.quotedText && (
                    <div className="mb-2 pb-2 border-b border-white/20">
                      <div className="flex items-center gap-1 mb-1 opacity-60">
                        <Quote size={10} />
                        <span className="text-xs" style={{ fontFamily: "var(--font-sans)" }}>Quoted passage</span>
                      </div>
                      <p className="text-xs italic opacity-75" style={{ fontFamily: "var(--font-serif-body)", lineHeight: "1.5" }}>
                        "{msg.quotedText.slice(0, 150)}{msg.quotedText.length > 150 ? "…" : ""}"
                      </p>
                    </div>
                  )}
                  {msg.role === "assistant" ? (
                    <div className="text-sm prose-sm" style={{ fontFamily: "var(--font-serif-body)" }}>
                      {msg.streaming && msg.content === "" ? (
                        <div className="flex gap-1 items-center py-1">
                          <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-ink-faint)] animate-bounce" style={{ animationDelay: "0ms" }} />
                          <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-ink-faint)] animate-bounce" style={{ animationDelay: "150ms" }} />
                          <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-ink-faint)] animate-bounce" style={{ animationDelay: "300ms" }} />
                        </div>
                      ) : (
                        <Streamdown>{msg.content}</Streamdown>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm" style={{ fontFamily: "var(--font-sans)", lineHeight: "1.5" }}>{msg.content}</p>
                  )}
                  <div className="mt-1 text-right">
                    <span className="text-xs opacity-40" style={{ fontFamily: "var(--font-sans)" }}>
                      {msg.createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Input area */}
      <div className="border-t p-3 space-y-2" style={{ borderColor: "var(--color-cream-border)" }}>
        {quotedText && (
          <div className="chat-quote flex items-start gap-2 animate-slide-up">
            <Quote size={12} className="flex-shrink-0 mt-0.5 text-[var(--color-gold-dark)]" />
            <p className="flex-1 text-xs line-clamp-2">{quotedText}</p>
            <button
              onClick={onClearQuote}
              className="flex-shrink-0 p-0.5 rounded hover:bg-[var(--color-cream-border)] transition-colors"
            >
              <X size={12} className="text-[var(--color-ink-faint)]" />
            </button>
          </div>
        )}

        <div className="flex gap-2 items-end">
          <textarea
            ref={textareaRef}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about this book…"
            rows={1}
            className="flex-1 resize-none bg-[var(--color-cream-dark)] rounded-sm px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-gold)] border border-transparent focus:border-[var(--color-gold-light)] transition-all"
            style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink)", minHeight: "36px", maxHeight: "120px" }}
            disabled={sending}
          />
          <button
            onClick={handleSend}
            disabled={!message.trim() || sending}
            className="flex-shrink-0 p-2 rounded-sm bg-[var(--color-ink)] text-[var(--color-cream)] hover:opacity-90 disabled:opacity-40 transition-all"
          >
            <Send size={14} />
          </button>
        </div>
        <p className="text-xs text-center" style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}>
          Enter to send · Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}
