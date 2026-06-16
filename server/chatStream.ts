/**
 * AI Chat streaming endpoint — /api/chat/stream
 *
 * Uses the Vercel AI SDK v6 `streamText` with an OpenAI-compatible provider
 * pointed at the Manus Forge gateway (or a user-configured custom gateway).
 *
 * Server sends a plain-text stream (Content-Type: text/plain).
 * Client uses @ai-sdk/react `useChat` with `streamProtocol: "text"`.
 */
import type { Express, Request, Response } from "express";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, pipeTextStreamToResponse } from "ai";
import { sdk } from "./_core/sdk";
import { getChatHistory, saveChatMessage, getAiSettings } from "./db";
import { ENV } from "./_core/env";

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

    // ── Resolve AI provider (user config overrides platform default) ──────────
    const userSettings = await getAiSettings(user.id);
    const gatewayUrl = userSettings?.gatewayUrl?.trim() || ENV.forgeApiUrl || "https://forge.manus.im";
    const apiKey = userSettings?.apiKey?.trim() || ENV.forgeApiKey;
    const model = userSettings?.model?.trim() || "claude-sonnet-4-5";

    const provider = createOpenAI({
      baseURL: `${gatewayUrl.replace(/\/$/, "")}/v1`,
      apiKey,
    });

    // ── Build conversation ────────────────────────────────────────────────────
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

    const messages: Array<{ role: "user" | "assistant"; content: string }> = [
      ...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      { role: "user", content: userContent },
    ];

    // ── Stream via AI SDK ─────────────────────────────────────────────────────
    try {
      const result = streamText({
        model: provider(model),
        system: systemPrompt,
        messages,
        onFinish: async ({ text }) => {
          if (text) {
            try {
              await saveChatMessage({ userId: user.id, bookId, role: "user", content: message });
              await saveChatMessage({ userId: user.id, bookId, role: "assistant", content: text });
            } catch (err) {
              console.error("[chatStream] Failed to save messages:", err);
            }
          }
        },
      });

      // Pipe the text stream to the Express response
      // Client uses streamProtocol: "text" to consume this
      pipeTextStreamToResponse({
        response: res,
        textStream: result.textStream,
      });
    } catch (err) {
      console.error("[chatStream] streamText error:", err);
      if (!res.headersSent) {
        res.status(500).json({ error: "LLM error" });
      }
    }
  });
}
