/**
 * AIChatPanel — AI-powered reading companion chat
 *
 * Uses @ai-sdk/react `useChat` v6 with TextStreamChatTransport to consume
 * the server's pipeTextStreamToResponse stream. Messages are displayed
 * oldest-first (natural conversation order) with auto-scroll to bottom.
 */
import { useChat } from "@ai-sdk/react";
import { TextStreamChatTransport } from "ai";
import type { UIMessage } from "ai";
import { trpc } from "@/lib/trpc";
import { Bot, Send, Trash2, X, Quote, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { Streamdown } from "streamdown";
import { toast } from "sonner";

/** Extract plain text from a UIMessage's parts array */
function getMessageText(msg: UIMessage): string {
  return msg.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("");
}

interface AIChatPanelProps {
  bookId: number;
  bookTitle: string;
  bookContext: string;
  quotedText?: string;
  onClearQuote?: () => void;
}

export default function AIChatPanel({
  bookId,
  bookTitle,
  bookContext,
  quotedText,
  onClearQuote,
}: AIChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [inputValue, setInputValue] = useState("");
  const [pendingQuote, setPendingQuote] = useState<string>("");
  const utils = trpc.useUtils();

  // Load persisted chat history from DB (oldest-first, ascending)
  const { data: history, isLoading: historyLoading } = trpc.chat.history.useQuery(
    { bookId },
    { enabled: bookId > 0 }
  );

  const clearMutation = trpc.chat.clear.useMutation({
    onSuccess: () => {
      utils.chat.history.invalidate({ bookId });
      setMessages([]);
      toast.success("Conversation cleared");
    },
  });

  // Build transport with current book context and quoted text
  const transport = useMemo(
    () =>
      new TextStreamChatTransport({
        api: "/api/chat/stream",
        body: {
          bookId,
          bookTitle,
          bookContext: bookContext.slice(0, 12000),
        },
      }),
    [bookId, bookTitle, bookContext]
  );

  const {
    messages,
    sendMessage,
    status,
    setMessages,
    error,
  } = useChat({
    transport,
    onFinish: () => {
      utils.chat.history.invalidate({ bookId });
      setPendingQuote("");
      onClearQuote?.();
    },
    onError: (err) => {
      toast.error("AI error: " + (err.message || "Unknown error"));
    },
  });

  const isLoading = status === "streaming" || status === "submitted";

  // Seed useChat messages from DB history on first load
  useEffect(() => {
    if (history && history.length > 0 && messages.length === 0) {
      setMessages(
        history.map((m) => ({
          id: String(m.id),
          role: m.role as "user" | "assistant",
          parts: [{ type: "text" as const, text: m.content }],
        }))
      );
    }
  }, [history]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  // When quotedText prop arrives, capture it and focus textarea
  useEffect(() => {
    if (quotedText) {
      setPendingQuote(quotedText);
      textareaRef.current?.focus();
    }
  }, [quotedText]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height =
        Math.min(textareaRef.current.scrollHeight, 120) + "px";
    }
  }, [inputValue]);

  const handleSend = useCallback(() => {
    const text = inputValue.trim();
    if (!text || isLoading) return;

    // Prepend quoted text to the message if present
    const fullText = pendingQuote
      ? `> "${pendingQuote}"\n\n${text}`
      : text;

    sendMessage({ text: fullText });
    setInputValue("");
    setPendingQuote("");
    onClearQuote?.();
  }, [inputValue, isLoading, pendingQuote, sendMessage, onClearQuote]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const isEmpty = !historyLoading && messages.length === 0;

  return (
    <div className="flex flex-col h-full" style={{ background: "var(--color-card)" }}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-3 border-b flex-shrink-0"
        style={{ borderColor: "var(--color-cream-border)" }}
      >
        <div className="flex items-center gap-2">
          <Bot size={16} className="text-[var(--color-gold-dark)]" />
          <span className="text-label">AI Assistant</span>
        </div>
        {messages.length > 0 && (
          <button
            onClick={() => clearMutation.mutate({ bookId })}
            className="p-1.5 rounded hover:bg-[var(--color-cream-dark)] transition-colors text-[var(--color-ink-faint)] hover:text-red-500"
            title="Clear conversation"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>

      {/* Messages — oldest first, scroll to bottom */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-4"
        style={{ minHeight: 0 }}
      >
        {historyLoading ? (
          <div className="flex justify-center pt-8">
            <div className="w-8 h-0.5 bg-[var(--color-gold)] animate-pulse" />
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-4 py-12">
            <Bot size={28} className="text-[var(--color-cream-border)] mb-4" />
            <div className="text-label mb-2">Ask about this book</div>
            <p
              className="text-xs"
              style={{
                fontFamily: "var(--font-serif-body)",
                color: "var(--color-ink-faint)",
                lineHeight: "1.6",
              }}
            >
              Select text from the PDF to quote it, or ask any question about the content.
            </p>
            <div className="mt-6 space-y-2 w-full">
              {[
                "What is the central argument?",
                "Explain the key themes",
                "Summarize the main ideas",
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  onClick={() => setInputValue(suggestion)}
                  className="w-full text-left text-xs px-3 py-2 rounded-sm border border-[var(--color-cream-border)] hover:border-[var(--color-ink-faint)] hover:bg-[var(--color-cream-dark)] transition-all"
                  style={{
                    fontFamily: "var(--font-sans)",
                    color: "var(--color-ink-muted)",
                  }}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              const text = getMessageText(msg);
              return (
                <div
                  key={msg.id}
                  className={`animate-slide-up ${
                    msg.role === "user" ? "flex justify-end" : "flex justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-sm px-3 py-2.5 ${
                      msg.role === "user"
                        ? "bg-[var(--color-ink)] text-[var(--color-cream)]"
                        : "bg-[var(--color-cream-dark)] text-[var(--color-ink)]"
                    }`}
                  >
                    {msg.role === "assistant" ? (
                      <div
                        className="text-sm prose-sm"
                        style={{ fontFamily: "var(--font-serif-body)" }}
                      >
                        <Streamdown>{text}</Streamdown>
                      </div>
                    ) : (
                      <p
                        className="text-sm whitespace-pre-wrap"
                        style={{ fontFamily: "var(--font-sans)", lineHeight: "1.5" }}
                      >
                        {text}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Streaming indicator — shown while waiting for first token */}
            {isLoading && messages[messages.length - 1]?.role === "user" && (
              <div className="flex justify-start">
                <div className="bg-[var(--color-cream-dark)] rounded-sm px-3 py-2.5">
                  <div className="flex gap-1 items-center">
                    <div
                      className="w-1.5 h-1.5 rounded-full bg-[var(--color-ink-faint)] animate-bounce"
                      style={{ animationDelay: "0ms" }}
                    />
                    <div
                      className="w-1.5 h-1.5 rounded-full bg-[var(--color-ink-faint)] animate-bounce"
                      style={{ animationDelay: "150ms" }}
                    />
                    <div
                      className="w-1.5 h-1.5 rounded-full bg-[var(--color-ink-faint)] animate-bounce"
                      style={{ animationDelay: "300ms" }}
                    />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="text-xs text-red-500 px-2 py-1 rounded bg-red-50 border border-red-100">
                {error.message}
              </div>
            )}
          </>
        )}
      </div>

      {/* Input area */}
      <div
        className="border-t p-3 space-y-2 flex-shrink-0"
        style={{ borderColor: "var(--color-cream-border)" }}
      >
        {/* Quoted text preview */}
        {pendingQuote && (
          <div className="chat-quote flex items-start gap-2 animate-slide-up">
            <Quote size={12} className="flex-shrink-0 mt-0.5 text-[var(--color-gold-dark)]" />
            <p className="flex-1 text-xs line-clamp-2">{pendingQuote}</p>
            <button
              onClick={() => {
                setPendingQuote("");
                onClearQuote?.();
              }}
              className="flex-shrink-0 p-0.5 rounded hover:bg-[var(--color-cream-border)] transition-colors"
            >
              <X size={12} className="text-[var(--color-ink-faint)]" />
            </button>
          </div>
        )}

        <div className="flex gap-2 items-end">
          <textarea
            ref={textareaRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about this book…"
            rows={1}
            className="flex-1 resize-none bg-[var(--color-cream-dark)] rounded-sm px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--color-gold)] border border-transparent focus:border-[var(--color-gold-light)] transition-all"
            style={{
              fontFamily: "var(--font-sans)",
              color: "var(--color-ink)",
              minHeight: "36px",
              maxHeight: "120px",
            }}
            disabled={isLoading}
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!inputValue.trim() || isLoading}
            className="flex-shrink-0 p-2 rounded-sm bg-[var(--color-ink)] text-[var(--color-cream)] hover:opacity-90 disabled:opacity-40 transition-all"
          >
            {isLoading ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          </button>
        </div>
        <p
          className="text-xs text-center"
          style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}
        >
          Enter to send · Shift+Enter for new line
        </p>
      </div>
    </div>
  );
}
