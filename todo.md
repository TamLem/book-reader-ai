# Book Reader AI — TODO

## Phase 1: Schema & Dependencies
- [x] Install pdfjs-dist and react-pdf packages
- [x] Define books table in drizzle/schema.ts
- [x] Define highlights table in drizzle/schema.ts
- [x] Define notes table in drizzle/schema.ts
- [x] Push database migrations

## Phase 2: Design System & Layout
- [x] Set up Didone serif fonts (Playfair Display + EB Garamond)
- [x] Define editorial color palette (cream, ink, gold accent) in index.css
- [x] Build reader shell with split-panel layout
- [x] Register all routes in App.tsx

## Phase 3: PDF Viewer
- [x] Build PDF upload component (drag & drop + file picker)
- [x] Upload PDF to server storage via tRPC
- [x] Build PDFViewer component using PDF.js
- [x] Page navigation (prev/next, jump to page)
- [x] Zoom controls (in/out, fit-to-width)
- [x] Text selection detection with floating action toolbar
- [x] Highlight rendering overlay on PDF canvas
- [x] Persist highlights to database linked to book + page

## Phase 4: AI Chat Panel
- [x] Build AIChatPanel component (right panel)
- [x] AI responses using built-in LLM
- [x] Send full book text as system context to AI
- [x] Extract full text from PDF pages for context
- [x] Support passing selected/highlighted text as quoted reference
- [x] Visually distinct quoted reference block in chat input
- [x] Maintain conversation history per book session

## Phase 5: Notes System
- [x] Build notes creation form (manual + AI-generated)
- [x] AI note generation: structured, organized output from selected text
- [x] Notes panel (bottom collapsible) showing page ref + snippet
- [x] Inline note editing
- [x] Note deletion
- [x] Notes search by keyword
- [x] Notes filter by tag

## Phase 6: Polish & Checkpoint
- [x] Write vitest tests for core procedures
- [x] Verify all loading/empty/error states
- [x] Final UI polish and responsive check
- [x] Save checkpoint

## Round 2 Features

- [x] SSE streaming AI responses — stream LLM tokens to chat panel in real-time
- [x] Reading progress persistence — save last-read page per book to DB
- [x] Library progress bar — show reading progress % on each book card
- [x] Markdown notes export — one-click export of all notes for a book as .md file

## Round 3: Local-File Model

- [x] Update books schema — remove storageKey/storageUrl, add fileHash column
- [x] Remove upload router, storage proxy endpoint, chatStream SSE endpoint, getSignedUrl procedure
- [x] Build useFileHandle hook (File System Access API + IndexedDB + fallback)
- [x] Rebuild Home page — local file open, one-click re-open, handle expiry state
- [x] Update PDFViewer to accept ArrayBuffer instead of URL
- [x] Update Reader to load PDF from local file handle / ArrayBuffer
- [x] Remove storageProxy.ts and chatStream.ts server files (chatStream restored with fix)
- [x] Push DB migration for schema changes

## Round 4: Bug Fixes & Features

- [x] Fix PDF loading — remove invalid `canvas` property from pdfjs-dist v4 RenderParameters
- [x] Fix PDFViewer — use TextLayer class from pdfjs-dist v4 (official API)
- [x] Add re-open prompt in Reader.tsx when no local PDF URL (direct link / refresh)
- [x] Add `coverDataUrl` column to books schema + DB migration
- [x] Generate cover thumbnail from page 1 (low-scale canvas render, JPEG base64)
- [x] Store cover in DB via new `books.updateCover` tRPC procedure
- [x] Display cover thumbnail on library book cards (fallback to icon if no cover)
- [x] Add `highlightId` column to notes schema + DB migration
- [x] Wire `highlightId` through notes.create and notes.generateAI procedures
- [x] Show "linked to highlight" badge in NoteForm when highlightId is set
- [x] Show jump-to-highlight button (MapPin) on notes that have a linked highlight
- [x] Pass `onJumpToHighlight` from Reader to NotesPanel to scroll PDF to highlight page
