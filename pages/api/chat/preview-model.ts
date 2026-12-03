import { requireAuth } from "@/lib/auth";
import { canProxyModel } from "@/lib/chatResourcePreview";
import type { NextApiRequest, NextApiResponse } from "next";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  if (!requireAuth(req, res)) return;
  const url = req.query.url;
  if (typeof url !== "string" || !canProxyModel(url, process.env.MODEL_PREVIEW_ALLOWED_BASE_URLS || "")) return res.status(403).end();
  try {
    const upstream = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000) });
    if (!upstream.ok) return res.status(upstream.status).end();
    const size = Number(upstream.headers.get("content-length"));
    if (!size || size > 32 * 1024 * 1024) {
      await upstream.body?.cancel();
      return res.status(413).end();
    }
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch { res.status(502).end(); }
}
