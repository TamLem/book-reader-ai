import type { Express } from "express";
import { ENV } from "./env";

export function registerStorageProxy(app: Express) {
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
      // Step 1: Get a presigned URL from the Forge API
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/",
      );
      forgeUrl.searchParams.set("path", key);

      const forgeResp = await fetch(forgeUrl, {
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

      // Step 2: Fetch the actual file bytes server-side (no credentials sent to CloudFront)
      // This avoids the CORS issue where CloudFront returns Access-Control-Allow-Origin: *
      // which browsers reject when credentials mode is 'include'.
      const fileResp = await fetch(url);

      if (!fileResp.ok) {
        console.error(`[StorageProxy] file fetch error: ${fileResp.status}`);
        res.status(502).send("Failed to fetch file from storage");
        return;
      }

      // Forward content-type and content-length if available
      const contentType = fileResp.headers.get("content-type");
      const contentLength = fileResp.headers.get("content-length");

      if (contentType) res.set("Content-Type", contentType);
      if (contentLength) res.set("Content-Length", contentLength);

      // Allow PDF.js and browser to cache the response briefly
      res.set("Cache-Control", "private, max-age=300");
      // Explicit CORS header so PDF.js fetch (even with credentials) works
      res.set("Access-Control-Allow-Origin", req.headers.origin || "*");
      res.set("Access-Control-Allow-Credentials", "true");

      // Stream the bytes directly to the client — no redirect, no CORS exposure
      const reader = fileResp.body?.getReader();
      if (!reader) {
        res.status(502).send("No response body from storage");
        return;
      }

      res.status(200);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }

      res.end();
    } catch (err) {
      console.error("[StorageProxy] failed:", err);
      if (!res.headersSent) {
        res.status(502).send("Storage proxy error");
      }
    }
  });
}
