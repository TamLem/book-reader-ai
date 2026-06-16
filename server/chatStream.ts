/**
 * SSE streaming endpoint for AI chat responses.
 * POST /api/chat/stream
 * Streams LLM tokens as Server-Sent Events so the UI can render them incrementally.
 */
import type { Express, Request, Response } from "express";
import { ENV } from "./_core/env";
import { getChatHistory, saveChatMessage } from "./db";
import { sdk } from "./_core/sdk";

function resolveApiUrl() {
  return ENV.forgeApiUrl && ENV.forgeApiUrl.trim().length > 0
    ? `${ENV.forgeApiUrl.replace(/\/$/, "")}/v1/chat/completions`
    : "https://forge.manus.im/v1/chat/completions";
}

export function registerChatStream(app: Express) {
  app.post("/api/chat/stream", async (req: Request, res: Response) => {
    // Authenticate via session cookie
    let user: { id: number } | null = null;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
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

    if (!bookId || !message) {
      res.status(400).json({ error: "bookId and message are required" });
      return;
    }

    // Set SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    let finished = false;

    // Clean up if client disconnects
    res.on("close", () => {
      finished = true;
    });

    try {
      // Build conversation history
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

      const userContent = quotedText
        ? `[Quoted passage]: "${quotedText}"\n\n${message}`
        : message;

      const messages = [
        { role: "system", content: systemPrompt },
        ...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
        { role: "user", content: userContent },
      ];

      // Save user message immediately
      await saveChatMessage({
        userId: user.id,
        bookId,
        role: "user",
        content: message,
        quotedText: quotedText ?? undefined,
      });

      // Call LLM with streaming
      const response = await fetch(resolveApiUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ENV.forgeApiKey}`,
        },
        body: JSON.stringify({ messages, stream: true }),
      });

      if (!response.ok || !response.body) {
        const errText = await response.text();
        if (!finished) {
          res.write(`event: error\ndata: ${JSON.stringify({ error: errText })}\n\n`);
          res.end();
        }
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let assistantContent = "";
      let buffer = "";

      while (true) {
        if (finished) break;

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = line.slice(6).trim();
          if (data === "[DONE]") continue;

          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              assistantContent += delta;
              if (!finished) {
                res.write(`data: ${JSON.stringify({ delta })}\n\n`);
              }
            }
          } catch {
            // Skip malformed SSE lines
          }
        }
      }

      // Save complete assistant response
      if (assistantContent) {
        await saveChatMessage({
          userId: user.id,
          bookId,
          role: "assistant",
          content: assistantContent,
        });
      }

      if (!finished) {
        res.write(`event: done\ndata: ${JSON.stringify({ content: assistantContent })}\n\n`);
        res.end();
      }
    } catch (err) {
      console.error("[ChatStream] Error:", err);
      if (!finished) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: "Stream failed" })}\n\n`);
        res.end();
      }
    }
  });
}
