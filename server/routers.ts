import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { invokeLLM } from "./_core/llm";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import {
  clearChatHistory,
  createBook,
  createHighlight,
  createNote,
  deleteBook,
  deleteHighlight,
  deleteNote,
  getBookById,
  getBooksByUser,
  getChatHistory,
  getHighlightsByBook,
  getNotesByBook,
  saveChatMessage,
  updateBookText,
  updateLastReadPage,
  updateNote,
} from "./db";
import { storagePut, sanitizeFilename } from "./storage";

export const appRouter = router({
  system: systemRouter,

  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  // ─── Books ──────────────────────────────────────────────────────────────────
  books: router({
    list: protectedProcedure.query(({ ctx }) => getBooksByUser(ctx.user.id)),

    get: protectedProcedure
      .input(z.object({ bookId: z.number() }))
      .query(({ ctx, input }) => getBookById(input.bookId, ctx.user.id)),

    upload: protectedProcedure
      .input(
        z.object({
          filename: z.string(),
          title: z.string(),
          fileBase64: z.string(), // base64 encoded PDF
          mimeType: z.string().default("application/pdf"),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const buffer = Buffer.from(input.fileBase64, "base64");
        const safeFilename = sanitizeFilename(input.filename);
        const key = `books/${ctx.user.id}/${Date.now()}-${safeFilename}`;
        const { url } = await storagePut(key, buffer, input.mimeType);
        const book = await createBook({
          userId: ctx.user.id,
          title: input.title,
          filename: input.filename,
          storageKey: key,
          storageUrl: url,
        });
        return book;
      }),

    updateText: protectedProcedure
      .input(z.object({ bookId: z.number(), extractedText: z.string(), pageCount: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await updateBookText(input.bookId, input.extractedText, input.pageCount);
        return { success: true };
      }),

    delete: protectedProcedure
      .input(z.object({ bookId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await deleteBook(input.bookId, ctx.user.id);
        return { success: true };
      }),

    updateProgress: protectedProcedure
      .input(z.object({ bookId: z.number(), page: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await updateLastReadPage(input.bookId, ctx.user.id, input.page);
        return { success: true };
      }),

    // Returns a fresh short-lived presigned URL for the browser to fetch the PDF
    // directly from CloudFront — no server-side proxy needed, no credentials sent.
    getSignedUrl: protectedProcedure
      .input(z.object({ bookId: z.number() }))
      .query(async ({ ctx, input }) => {
        const book = await getBookById(input.bookId, ctx.user.id);
        if (!book) throw new Error("Book not found");
        const { storageGetSignedUrl } = await import("./storage");
        const url = await storageGetSignedUrl(book.storageKey);
        return { url };
      }),
  }),

  // ─── Highlights ─────────────────────────────────────────────────────────────
  highlights: router({
    list: protectedProcedure
      .input(z.object({ bookId: z.number() }))
      .query(({ ctx, input }) => getHighlightsByBook(input.bookId, ctx.user.id)),

    create: protectedProcedure
      .input(
        z.object({
          bookId: z.number(),
          pageNumber: z.number(),
          selectedText: z.string(),
          color: z.enum(["yellow", "blue", "green", "rose"]).default("yellow"),
          rects: z.string().optional(), // JSON
        })
      )
      .mutation(async ({ ctx, input }) => {
        const highlight = await createHighlight({
          userId: ctx.user.id,
          bookId: input.bookId,
          pageNumber: input.pageNumber,
          selectedText: input.selectedText,
          color: input.color,
          rects: input.rects,
        });
        return highlight;
      }),

    delete: protectedProcedure
      .input(z.object({ highlightId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await deleteHighlight(input.highlightId, ctx.user.id);
        return { success: true };
      }),
  }),

  // ─── Notes ──────────────────────────────────────────────────────────────────
  notes: router({
    exportMarkdown: protectedProcedure
      .input(z.object({ bookId: z.number() }))
      .query(async ({ ctx, input }) => {
        const book = await getBookById(input.bookId, ctx.user.id);
        if (!book) throw new Error("Book not found");
        const notes = await getNotesByBook(input.bookId, ctx.user.id);
        const lines: string[] = [
          `# Notes — ${book.title}`,
          ``,
          `*Exported ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}*`,
          ``,
          `---`,
          ``,
        ];
        notes.forEach((note, i) => {
          lines.push(`## Note ${i + 1}${note.pageNumber ? ` · Page ${note.pageNumber}` : ""}`);
          if (note.tags) lines.push(`*Tags: ${note.tags}*`);
          lines.push("");
          if (note.selectedText) {
            lines.push(`> ${note.selectedText.replace(/\n/g, "\n> ")}`);
            lines.push("");
          }
          lines.push(note.content);
          lines.push("");
          lines.push("---");
          lines.push("");
        });
        return { markdown: lines.join("\n"), title: book.title, count: notes.length };
      }),

    list: protectedProcedure
      .input(z.object({ bookId: z.number(), search: z.string().optional(), tag: z.string().optional() }))
      .query(({ ctx, input }) => getNotesByBook(input.bookId, ctx.user.id, input.search, input.tag)),

    create: protectedProcedure
      .input(
        z.object({
          bookId: z.number(),
          highlightId: z.number().optional(),
          pageNumber: z.number().optional(),
          selectedText: z.string().optional(),
          content: z.string(),
          isAiGenerated: z.boolean().default(false),
          tags: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const note = await createNote({
          userId: ctx.user.id,
          bookId: input.bookId,
          highlightId: input.highlightId,
          pageNumber: input.pageNumber,
          selectedText: input.selectedText,
          content: input.content,
          isAiGenerated: input.isAiGenerated ? 1 : 0,
          tags: input.tags ?? "",
        });
        return note;
      }),

    generateAI: protectedProcedure
      .input(
        z.object({
          bookId: z.number(),
          selectedText: z.string(),
          bookTitle: z.string(),
          pageNumber: z.number().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `You are a scholarly note-taking assistant helping a reader of "${input.bookTitle}". 
Your task is to transform a selected passage into a well-organized, structured note.
Format the note with:
1. A concise **Key Insight** (1-2 sentences capturing the core idea)
2. **Main Points** (2-4 bullet points of key concepts)
3. **Connections** (brief note on how this relates to broader themes, if apparent)
4. **Questions to Explore** (1-2 follow-up questions this passage raises)
Keep the tone scholarly but accessible. Do not simply transcribe the text.`,
            },
            {
              role: "user",
              content: `Selected passage from page ${input.pageNumber ?? "unknown"}:\n\n"${input.selectedText}"\n\nGenerate a structured note from this passage.`,
            },
          ],
        });
        const content = String(response.choices?.[0]?.message?.content ?? "");
        const note = await createNote({
          userId: ctx.user.id,
          bookId: input.bookId,
          pageNumber: input.pageNumber,
          selectedText: input.selectedText,
          content,
          isAiGenerated: 1,
          tags: "ai-generated",
        });
        return note;
      }),

    update: protectedProcedure
      .input(
        z.object({
          noteId: z.number(),
          content: z.string(),
          tags: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        await updateNote(input.noteId, ctx.user.id, input.content, input.tags);
        return { success: true };
      }),

    delete: protectedProcedure
      .input(z.object({ noteId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await deleteNote(input.noteId, ctx.user.id);
        return { success: true };
      }),
  }),

  // ─── Chat ────────────────────────────────────────────────────────────────────
  chat: router({
    history: protectedProcedure
      .input(z.object({ bookId: z.number() }))
      .query(({ ctx, input }) => getChatHistory(input.bookId, ctx.user.id)),

    send: protectedProcedure
      .input(
        z.object({
          bookId: z.number(),
          message: z.string(),
          quotedText: z.string().optional(),
          bookTitle: z.string(),
          bookContext: z.string().optional(), // extracted text from PDF
        })
      )
      .mutation(async ({ ctx, input }) => {
        // Build conversation history for context
        const history = await getChatHistory(input.bookId, ctx.user.id, 20);

        const systemPrompt = `You are an intelligent reading companion helping a reader understand and explore "${input.bookTitle}".
You have access to the book's full content as context. Your role is to:
- Answer questions about the book's content, themes, and arguments
- Explain concepts and passages in depth
- Find connections between different parts of the book
- Suggest related ideas, authors, or works when relevant
- Help the reader think critically about the material

Be scholarly, precise, and intellectually engaging. When referencing specific passages, cite the page context when possible.
${input.bookContext ? `\n\nFULL BOOK CONTENT:\n${input.bookContext.slice(0, 12000)}` : ""}`;

        const userContent = input.quotedText
          ? `[Quoted passage]: "${input.quotedText}"\n\n${input.message}`
          : input.message;

        const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
          { role: "system", content: systemPrompt },
          ...history.map((m) => ({
            role: m.role as "user" | "assistant",
            content: m.content,
          })),
          { role: "user", content: userContent },
        ];

        const response = await invokeLLM({ messages });
        const assistantContent = String(response.choices?.[0]?.message?.content ?? "I could not generate a response.");

        // Save both messages
        await saveChatMessage({
          userId: ctx.user.id,
          bookId: input.bookId,
          role: "user",
          content: input.message,
          quotedText: input.quotedText,
        });
        await saveChatMessage({
          userId: ctx.user.id,
          bookId: input.bookId,
          role: "assistant",
          content: assistantContent,
        });

        return { content: assistantContent };
      }),

    clear: protectedProcedure
      .input(z.object({ bookId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await clearChatHistory(input.bookId, ctx.user.id);
        return { success: true };
      }),
  }),
});

export type AppRouter = typeof appRouter;
