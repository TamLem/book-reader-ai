import type { Express } from "express";
import { ENV } from "./env";

/**
 * Storage proxy strategy:
 *
 * The core problem: PDF.js fetches the PDF with credentials (cookies), but
 * CloudFront presigned URLs return `Access-Control-Allow-Origin: *`, which
 * browsers reject when credentials are present.
 *
 * Solution: Add a dedicated /api/pdf-proxy endpoint that:
 *   1. Gets a fresh presigned URL from Forge (server-side, authenticated)
 *   2. Fetches the file bytes from that presigned URL (server-side, no browser involved)
 *   3. Streams the raw bytes back to the browser with correct CORS headers
 *
 * The /manus-storage/* route is kept for non-PDF assets (images, etc.) using
 * the original 307 redirect — those don't have the credentials conflict.
 */
export function registerStorageProxy(app: Express) {
  // ── PDF streaming proxy (solves CORS + credentials conflict) ──────────────
  app.get("/api/pdf-proxy", async (req, res) => {
    const key = req.query.key as string;
    if (!key) {
      res.status(400).send("Missing key parameter");
      return;
    }

    if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
      res.status(500).send("Storage proxy not configured");
      return;
    }

    try {
      // Step 1: Get a fresh presigned GET URL from Forge (server-side auth)
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/",
      );
      forgeUrl.searchParams.set("path", key);

      const forgeResp = await fetch(forgeUrl.toString(), {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
      });

      if (!forgeResp.ok) {
        const body = await forgeResp.text().catch(() => "");
        console.error(`[PDFProxy] forge presign error: ${forgeResp.status} ${body}`);
        res.status(502).send("Storage presign error");
        return;
      }

      const presignBody = (await forgeResp.json()) as { url: string };
      const signedUrl = presignBody.url;
      console.log(`[PDFProxy] key=${key} signedUrl=${signedUrl?.slice(0, 120)}...`);
      if (!signedUrl) {
        res.status(502).send("Empty signed URL from backend");
        return;
      }

      // Step 2: Fetch file bytes server-side — no browser/credentials involved
      // The presigned URL is self-authenticating via query params, so no auth header needed
      const fileResp = await fetch(signedUrl, {
        headers: {
          // Mimic a neutral server-side request; do not forward browser headers
          "User-Agent": "Folio-Storage-Proxy/1.0",
        },
      });

      if (!fileResp.ok) {
        const errBody = await fileResp.text().catch(() => "");
        console.error(`[PDFProxy] file fetch error: ${fileResp.status} — ${errBody.slice(0, 200)}`);
        res.status(502).send("Failed to fetch file from storage");
        return;
      }

      // Step 3: Stream bytes back to browser with same-origin CORS headers
      const contentType = fileResp.headers.get("content-type") ?? "application/pdf";
      const contentLength = fileResp.headers.get("content-length");

      res.set("Content-Type", contentType);
      if (contentLength) res.set("Content-Length", contentLength);
      res.set("Cache-Control", "private, max-age=300");
      // Same-origin response — no wildcard CORS issue
      res.status(200);

      const reader = fileResp.body?.getReader();
      if (!reader) {
        res.status(502).send("No response body from storage");
        return;
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.writableEnded) res.write(Buffer.from(value));
      }

      res.end();
    } catch (err) {
      console.error("[PDFProxy] failed:", err);
      if (!res.headersSent) {
        res.status(502).send("Storage proxy error");
      }
    }
  });

  // ── General storage redirect (for images, non-PDF assets) ─────────────────
  app.get("/manus-storage/*", async (req, res) => {
    const key = (req.params as Record<string, string>)[0];
    if (!key) {
      res.status(400).send("Missing storage key");
      return;
    }

    if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
      res.status(500).send("Storage proxy not configured");
      return;
    }

    try {
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/",
      );
      forgeUrl.searchParams.set("path", key);

      const forgeResp = await fetch(forgeUrl.toString(), {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
      });

      if (!forgeResp.ok) {
        const body = await forgeResp.text().catch(() => "");
        console.error(`[StorageProxy] forge error: ${forgeResp.status} ${body}`);
        res.status(502).send("Storage backend error");
        return;
      }

      const { url } = (await forgeResp.json()) as { url: string };
      if (!url) {
        res.status(502).send("Empty signed URL from backend");
        return;
      }

      res.set("Cache-Control", "no-store");
      res.redirect(307, url);
    } catch (err) {
      console.error("[StorageProxy] failed:", err);
      res.status(502).send("Storage proxy error");
    }
  });
}
