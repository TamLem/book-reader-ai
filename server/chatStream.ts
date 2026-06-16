/**
 * SSE streaming chat endpoint — /api/chat/stream
 *
 * Streams LLM tokens to the client via Server-Sent Events so responses
 * appear token-by-token instead of waiting for the full completion.
 */
import type { Express, Request, Response } from "express";
import { invokeLLM } from "./_core/llm";
import { sdk } from "./_core/sdk";
import { getChatHistory, saveChatMessage } from "./db";

export function registerChatStream(app: Express) {
  app.post("/api/chat/stream", async (req: Request, res: Response) => {
    // ── Auth ──────────────────────────────────────────────────────────────────
    const user = await sdk.authenticateRequest(req);
    if (!user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const { bookId, message, quotedText, bookTitle, bookContext } = req.body as {
      bookId: number;
      message: string;
      quotedText?: string;
      bookTitle: string;
      bookContext?: string;
    };

    if (!bookId || !message || !bookTitle) {
      res.status(400).json({ error: "Missing required fields" });
      return;
    }

    // ── Build prompt ──────────────────────────────────────────────────────────
    const history = await getChatHistory(bookId, user.id, 20);

    const systemPrompt = `You are an intelligent reading companion helping a reader understand and explore "${bookTitle}".
You have access to the book's full content as context. Your role is to:
- Answer questions about the book's content, themes, and arguments
- Explain concepts and passages in depth
- Find connections between different parts of the book
- Suggest related ideas, authors, or works when relevant
- Help the reader think critically about the material

Be scholarly, precise, and intellectually engaging. When referencing specific passages, cite the page context when possible.
${bookContext ? `\n\nFULL BOOK CONTENT:\n${bookContext.slice(0, 12000)}` : ""}`;

    // Prepend quoted text to the user message content (no separate DB column)
    const userContent = quotedText
      ? `[Quoted passage]: "${quotedText}"\n\n${message}`
      : message;

    const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
      { role: "system", content: systemPrompt },
      ...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      { role: "user", content: userContent },
    ];

    // ── SSE headers ───────────────────────────────────────────────────────────
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    let finished = false;
    let fullContent = "";

    res.on("close", () => { finished = true; });

    try {
      // invokeLLM with stream:true — falls back gracefully if streaming not supported
      const llmRes = await (invokeLLM as any)({ messages, stream: true });

      if (llmRes?.body) {
        // Fetch Response with SSE body — parse line by line
        const reader = (llmRes.body as ReadableStream<Uint8Array>).getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!finished) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (data === "[DONE]") { finished = true; break; }
            try {
              const parsed = JSON.parse(data);
              const token: string = parsed?.choices?.[0]?.delta?.content ?? "";
              if (token) {
                fullContent += token;
                if (!finished) res.write(`data: ${JSON.stringify({ token })}\n\n`);
              }
            } catch { /* skip malformed lines */ }
          }
        }
      } else {
        // Non-streaming fallback — emit as single chunk
        const content = String(llmRes?.choices?.[0]?.message?.content ?? "");
        fullContent = content;
        if (!finished) res.write(`data: ${JSON.stringify({ token: content })}\n\n`);
      }
    } catch (err) {
      console.error("[chatStream] LLM error:", err);
      if (!finished) res.write(`data: ${JSON.stringify({ error: "LLM error" })}\n\n`);
    }

    // ── Persist both sides of the conversation ────────────────────────────────
    if (fullContent) {
      try {
        await saveChatMessage({ userId: user.id, bookId, role: "user", content: message });
        await saveChatMessage({ userId: user.id, bookId, role: "assistant", content: fullContent });
      } catch (err) {
        console.error("[chatStream] Failed to save messages:", err);
      }
    }

    if (!finished) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  });
}
