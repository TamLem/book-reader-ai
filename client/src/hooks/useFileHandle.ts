/**
 * useFileHandle — persistent local PDF file access
 *
 * Stores both the FileSystemFileHandle AND metadata (filename, lastUsed)
 * in separate IndexedDB stores so we can:
 *  - Show the last-known filename on stale handle state
 *  - Attempt a permission-free reopen within the same browser session
 *  - Fall back to a standard file picker on Firefox/Safari
 */

const DB_NAME = "folio-file-handles";
const DB_VERSION = 2; // bumped to add meta store
const HANDLES_STORE = "handles";
const META_STORE = "meta";

export interface HandleMeta {
  bookId: number;
  filename: string;
  lastUsed: number; // Unix ms
}

function openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(HANDLES_STORE)) {
        db.createObjectStore(HANDLES_STORE);
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(store: string, key: IDBValidKey): Promise<T | null> {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(store: string, key: IDBValidKey, value: unknown): Promise<void> {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(store: string, key: IDBValidKey): Promise<void> {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Whether the browser supports the File System Access API */
export function supportsFileSystemAccess(): boolean {
  return typeof window !== "undefined" && "showOpenFilePicker" in window;
}

/** Save a file handle + metadata to IndexedDB */
export async function saveHandle(
  bookId: number,
  handle: FileSystemFileHandle,
  filename?: string
): Promise<void> {
  await idbPut(HANDLES_STORE, bookId, handle);
  const existing = await idbGet<HandleMeta>(META_STORE, bookId);
  await idbPut(META_STORE, bookId, {
    bookId,
    filename: filename ?? existing?.filename ?? handle.name,
    lastUsed: Date.now(),
  } satisfies HandleMeta);
}

/** Load a stored file handle */
async function loadHandle(bookId: number): Promise<FileSystemFileHandle | null> {
  return idbGet<FileSystemFileHandle>(HANDLES_STORE, bookId);
}

/** Load metadata for a stored handle (filename, lastUsed) */
export async function loadHandleMeta(bookId: number): Promise<HandleMeta | null> {
  return idbGet<HandleMeta>(META_STORE, bookId);
}

/** Remove handle + metadata from IndexedDB */
async function removeHandle(bookId: number): Promise<void> {
  await idbDelete(HANDLES_STORE, bookId);
  await idbDelete(META_STORE, bookId);
}

/** Returns true if we have a stored handle for this book */
export async function hasStoredHandle(bookId: number): Promise<boolean> {
  try {
    const h = await loadHandle(bookId);
    return h !== null;
  } catch {
    return false;
  }
}

/** Remove the stored handle for a book (e.g. when deleting it) */
export async function clearStoredHandle(bookId: number): Promise<void> {
  await removeHandle(bookId).catch(() => {});
}

/**
 * Open a PDF via file picker. Stores the handle in IndexedDB if the API is
 * available so the user can re-open without browsing again.
 * Returns { file, handle } — handle may be null on browsers without FSAA.
 * Returns null if the user cancels.
 */
export async function pickPDFFile(bookId?: number): Promise<{
  file: File;
  handle: FileSystemFileHandle | null;
} | null> {
  if (supportsFileSystemAccess()) {
    try {
      // @ts-ignore — TS lib doesn't include FSAA yet
      const [handle]: FileSystemFileHandle[] = await window.showOpenFilePicker({
        types: [{ description: "PDF Files", accept: { "application/pdf": [".pdf"] } }],
        multiple: false,
      });
      const file = await handle.getFile();
      if (bookId !== undefined) {
        await saveHandle(bookId, handle, file.name).catch(() => {});
      }
      return { file, handle };
    } catch (e: any) {
      if (e?.name === "AbortError") return null;
      throw e;
    }
  } else {
    const file = await fallbackFilePicker().catch(() => null);
    if (!file) return null;
    return { file, handle: null };
  }
}

/**
 * Try to re-open a previously stored file handle.
 * - First checks queryPermission (no prompt if already granted in this session)
 * - Falls back to requestPermission (one-click native prompt)
 * - Returns null and cleans up on stale/denied handles
 */
export async function reopenFile(bookId: number): Promise<File | null> {
  try {
    const handle = await loadHandle(bookId);
    if (!handle) return null;

    // Update lastUsed
    const meta = await loadHandleMeta(bookId);
    if (meta) await idbPut(META_STORE, bookId, { ...meta, lastUsed: Date.now() });

    if (supportsFileSystemAccess()) {
      // @ts-ignore
      const current = await handle.queryPermission({ mode: "read" });
      if (current === "granted") {
        return handle.getFile();
      }
      // @ts-ignore
      const requested = await handle.requestPermission({ mode: "read" });
      if (requested === "granted") {
        return handle.getFile();
      }
      // User denied — clean up
      await removeHandle(bookId).catch(() => {});
      return null;
    }

    return null;
  } catch {
    await removeHandle(bookId).catch(() => {});
    return null;
  }
}

/** Compute a lightweight hash of the first 128 KB of a file for identity matching */
export async function computeFileHash(file: File): Promise<string> {
  const slice = file.slice(0, 131072);
  const buffer = await slice.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// ─── Fallback for Firefox / Safari ───────────────────────────────────────────

function fallbackFilePicker(): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf";
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) resolve(file);
      else reject(new Error("No file selected"));
    };
    input.oncancel = () => reject(new Error("File picker cancelled"));
    input.click();
  });
}
