/**
 * useFileHandle — persistent local PDF file access
 *
 * Uses the File System Access API (Chrome/Edge) to store a FileSystemFileHandle
 * in IndexedDB so the user can re-open the same PDF with a single permission
 * click. Falls back to a standard <input type="file"> on Firefox/Safari.
 */

const DB_NAME = "folio-file-handles";
const STORE_NAME = "handles";
const DB_VERSION = 1;

function openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveHandle(bookId: number, handle: FileSystemFileHandle): Promise<void> {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(handle, bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function loadHandle(bookId: number): Promise<FileSystemFileHandle | null> {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(bookId);
    req.onsuccess = () => resolve((req.result as FileSystemFileHandle) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function removeHandle(bookId: number): Promise<void> {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Returns true if the File System Access API is available */
export function supportsFileSystemAccess(): boolean {
  return typeof window !== "undefined" && "showOpenFilePicker" in window;
}

/**
 * Open a PDF via file picker. Stores the handle in IndexedDB if the API is
 * available so the user can re-open without browsing again.
 *
 * Returns { file, handle } — handle may be null on browsers without FSAA.
 */
export async function pickPDFFile(bookId?: number): Promise<{ file: File; handle: FileSystemFileHandle | null }> {
  if (supportsFileSystemAccess()) {
    // @ts-ignore — TS lib doesn't include FSAA yet
    const [handle]: FileSystemFileHandle[] = await window.showOpenFilePicker({
      types: [{ description: "PDF Files", accept: { "application/pdf": [".pdf"] } }],
      multiple: false,
    });
    const file = await handle.getFile();
    if (bookId !== undefined) {
      await saveHandle(bookId, handle).catch(() => {/* non-fatal */});
    }
    return { file, handle };
  } else {
    // Fallback: standard input
    const file = await fallbackFilePicker();
    return { file, handle: null };
  }
}

/**
 * Try to re-open a previously stored file handle.
 * Returns the File if the user grants permission, null if they deny or the
 * handle is stale (file moved/deleted).
 */
export async function reopenFile(bookId: number): Promise<File | null> {
  try {
    const handle = await loadHandle(bookId);
    if (!handle) return null;

    // Request permission — triggers the browser's one-click native prompt
    // @ts-ignore
    const permission = await handle.requestPermission({ mode: "read" });
    if (permission !== "granted") return null;

    const file = await handle.getFile();
    return file;
  } catch {
    // Handle is stale (file moved/deleted) — clean it up
    await removeHandle(bookId).catch(() => {});
    return null;
  }
}

/** Returns true if we have a stored handle for this book */
export async function hasStoredHandle(bookId: number): Promise<boolean> {
  try {
    const handle = await loadHandle(bookId);
    return handle !== null;
  } catch {
    return false;
  }
}

/** Remove the stored handle for a book (e.g. when deleting it) */
export async function clearStoredHandle(bookId: number): Promise<void> {
  await removeHandle(bookId).catch(() => {});
}

/** Compute a lightweight hash of the first 64 KB of a file for identity matching */
export async function computeFileHash(file: File): Promise<string> {
  const slice = file.slice(0, 65536);
  const buffer = await slice.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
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
