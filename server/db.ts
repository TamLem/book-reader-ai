import { and, desc, eq, like, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { aiSettings, books, chatMessages, highlights, InsertBook, InsertChatMessage, InsertHighlight, InsertNote, InsertUser, notes, users } from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ─── Users ────────────────────────────────────────────────────────────────────

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;

  for (const field of textFields) {
    const value = user[field];
    if (value === undefined) continue;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  }
  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

// ─── Books ────────────────────────────────────────────────────────────────────

export async function createBook(data: InsertBook) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(books).values(data);
  // Retrieve the newly inserted row by userId + filename + createdAt ordering
  const result = await db.select().from(books)
    .where(and(eq(books.userId, data.userId), eq(books.filename, data.filename)))
    .orderBy(desc(books.createdAt))
    .limit(1);
  return result[0];
}

export async function getBooksByUser(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(books).where(eq(books.userId, userId)).orderBy(desc(books.createdAt));
}

export async function getBookById(bookId: number, userId: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(books)
    .where(and(eq(books.id, bookId), eq(books.userId, userId)))
    .limit(1);
  return result[0] ?? null;
}

export async function updateBookText(bookId: number, extractedText: string, pageCount: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(books).set({ extractedText, pageCount }).where(eq(books.id, bookId));
}

export async function updateBookCover(bookId: number, coverDataUrl: string) {
  const db = await getDb();
  if (!db) return;
  await db.update(books).set({ coverDataUrl }).where(eq(books.id, bookId));
}

export async function deleteBook(bookId: number, userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(books).where(and(eq(books.id, bookId), eq(books.userId, userId)));
}

// ─── Highlights ───────────────────────────────────────────────────────────────

export async function createHighlight(data: InsertHighlight) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(highlights).values(data);
  const result = await db.select().from(highlights)
    .where(and(eq(highlights.bookId, data.bookId), eq(highlights.userId, data.userId)))
    .orderBy(desc(highlights.createdAt))
    .limit(1);
  return result[0];
}

export async function getHighlightsByBook(bookId: number, userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(highlights)
    .where(and(eq(highlights.bookId, bookId), eq(highlights.userId, userId)))
    .orderBy(highlights.pageNumber, highlights.createdAt);
}

export async function deleteHighlight(highlightId: number, userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(highlights).where(and(eq(highlights.id, highlightId), eq(highlights.userId, userId)));
}

// ─── Notes ────────────────────────────────────────────────────────────────────

export async function createNote(data: InsertNote) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(notes).values(data);
  const result = await db.select().from(notes)
    .where(and(eq(notes.bookId, data.bookId!), eq(notes.userId, data.userId)))
    .orderBy(desc(notes.createdAt))
    .limit(1);
  return result[0];
}

export async function getNotesByBook(bookId: number, userId: number, search?: string, tag?: string) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(notes.bookId, bookId), eq(notes.userId, userId)];
  if (search) {
    conditions.push(or(like(notes.content, `%${search}%`), like(notes.selectedText, `%${search}%`)) as any);
  }
  if (tag) {
    conditions.push(like(notes.tags, `%${tag}%`) as any);
  }
  return db.select().from(notes).where(and(...conditions)).orderBy(desc(notes.createdAt));
}

export async function updateNote(noteId: number, userId: number, content: string, tags?: string) {
  const db = await getDb();
  if (!db) return;
  const updateData: Record<string, unknown> = { content };
  if (tags !== undefined) updateData.tags = tags;
  await db.update(notes).set(updateData).where(and(eq(notes.id, noteId), eq(notes.userId, userId)));
}

export async function deleteNote(noteId: number, userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(notes).where(and(eq(notes.id, noteId), eq(notes.userId, userId)));
}

// ─── Chat Messages ────────────────────────────────────────────────────────────

export async function saveChatMessage(data: InsertChatMessage) {
  const db = await getDb();
  if (!db) return;
  await db.insert(chatMessages).values(data);
}

export async function getChatHistory(bookId: number, userId: number, limit = 50) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(chatMessages)
    .where(and(eq(chatMessages.bookId, bookId), eq(chatMessages.userId, userId)))
    .orderBy(chatMessages.createdAt)
    .limit(limit);
}

export async function clearChatHistory(bookId: number, userId: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(chatMessages).where(and(eq(chatMessages.bookId, bookId), eq(chatMessages.userId, userId)));
}

export async function updateLastReadPage(bookId: number, userId: number, page: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db
    .update(books)
    .set({ lastReadPage: page })
    .where(and(eq(books.id, bookId), eq(books.userId, userId)));
}

// ─── AI Settings ─────────────────────────────────────────────────────────────

export async function getAiSettings(userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(aiSettings)
    .where(eq(aiSettings.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertAiSettings(
  userId: number,
  data: { gatewayUrl?: string | null; apiKey?: string | null; model?: string | null }
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db
    .insert(aiSettings)
    .values({ userId, ...data })
    .onDuplicateKeyUpdate({ set: { ...data, updatedAt: new Date() } });
}
