import type { NextApiRequest, NextApiResponse } from "next";
import { requireWorkspaceTenant } from "@/lib/workspaceTenant";

const maxBytes = 10 * 1024 * 1024;
const extensions: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
};

export const config = { api: { bodyParser: { sizeLimit: "14mb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const authorization = req.headers.authorization;
  if (typeof authorization !== "string") {
    return res.status(401).json({ error: "Sign in to continue" });
  }
  const workspace = await requireWorkspaceTenant(req, res);
  if (!workspace) return;

  const data = typeof req.body?.data === "string" ? req.body.data : "";
  const match = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  const mime = match?.[1];
  const extension = mime && Object.prototype.hasOwnProperty.call(extensions, mime) ? extensions[mime] : null;
  if (!match || !extension) return res.status(415).json({ error: "Unsupported attachment type" });
  const file = Uint8Array.from(Buffer.from(match[2], "base64"));
  if (!file.length || file.length > maxBytes) {
    return res.status(413).json({ error: "Attachments must be 10 MB or smaller" });
  }

  const form = new FormData();
  form.append("file", new Blob([file], { type: mime }), `attachment.${extension}`);
  try {
    const service = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8010";
    const upstream = await fetch(new URL("/api/v1/ocr", service), {
      method: "POST",
      body: form,
      headers: { Authorization: authorization, "X-Workspace-Tenant-ID": String(workspace.tenantId) },
      signal: AbortSignal.timeout(120000),
      redirect: "error",
    });
    if (!upstream.ok) {
      const status = [400, 401, 403, 413, 415, 422].includes(upstream.status) ? upstream.status : 502;
      return res.status(status).json({ error: "Platform OCR rejected the attachment" });
    }
    const result = await upstream.json();
    if (!result.success || typeof result.text !== "string" || !result.text.trim()) {
      return res.status(422).json({ error: "No readable text in the attachment" });
    }
    return res.json({ text: result.text });
  } catch {
    return res.status(502).json({ error: "Platform OCR unavailable" });
  }
}
