import { int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Books ───────────────────────────────────────────────────────────────────
// Files are never uploaded to the server. The PDF is opened locally in the
// browser via the File System Access API. Only metadata is persisted here.
export const books = mysqlTable("books", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  filename: varchar("filename", { length: 512 }).notNull(),
  fileHash: varchar("fileHash", { length: 64 }), // SHA-256 of first 64KB — used to match re-opened files
  pageCount: int("pageCount").default(0),
  lastReadPage: int("lastReadPage").default(1),
  extractedText: text("extractedText"), // full text for AI context (extracted client-side, sent once)
  coverDataUrl: text("coverDataUrl"),   // base64 JPEG thumbnail of page 1 (generated client-side)
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Book = typeof books.$inferSelect;
export type InsertBook = typeof books.$inferInsert;

// ─── Highlights ───────────────────────────────────────────────────────────────
export const highlights = mysqlTable("highlights", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  bookId: int("bookId").notNull(),
  pageNumber: int("pageNumber").notNull(),
  selectedText: text("selectedText").notNull(),
  color: varchar("color", { length: 16 }).default("yellow").notNull(),
  rects: text("rects"), // JSON array of bounding rects
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Highlight = typeof highlights.$inferSelect;
export type InsertHighlight = typeof highlights.$inferInsert;

// ─── Notes ────────────────────────────────────────────────────────────────────
export const notes = mysqlTable("notes", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  bookId: int("bookId").notNull(),
  pageNumber: int("pageNumber"),
  selectedText: text("selectedText"), // original passage the note is linked to
  content: text("content").notNull(),
  tags: varchar("tags", { length: 512 }), // comma-separated
  highlightId: int("highlightId"),        // optional link to a specific highlight
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Note = typeof notes.$inferSelect;
export type InsertNote = typeof notes.$inferInsert;

// ─── Chat Messages ────────────────────────────────────────────────────────────
export const chatMessages = mysqlTable("chatMessages", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  bookId: int("bookId").notNull(),
  role: mysqlEnum("role", ["user", "assistant"]).notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ChatMessage = typeof chatMessages.$inferSelect;
export type InsertChatMessage = typeof chatMessages.$inferInsert;

// ─── AI Settings ─────────────────────────────────────────────────────────────
export const aiSettings = mysqlTable("aiSettings", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  gatewayUrl: varchar("gatewayUrl", { length: 512 }), // custom OpenAI-compatible base URL
  apiKey: varchar("apiKey", { length: 512 }),          // custom API key (encrypted at rest via app logic)
  model: varchar("model", { length: 128 }),             // selected model id
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type AiSettings = typeof aiSettings.$inferSelect;
export type InsertAiSettings = typeof aiSettings.$inferInsert;
