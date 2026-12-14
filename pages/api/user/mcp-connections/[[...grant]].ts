import type { NextApiRequest, NextApiResponse } from "next";
import { getTokenFromRequest } from "@/lib/auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  const grant = req.query.grant;
  if (grant && (!Array.isArray(grant) || grant.length !== 1 || !/^[A-Za-z0-9_-]{1,200}$/.test(grant[0]))) {
    return res.status(400).end();
  }
  const method = grant ? "DELETE" : "GET";
  if (req.method !== method) {
    res.setHeader("Allow", method);
    return res.status(405).end();
  }
  const token = getTokenFromRequest(req);
  if (!token) return res.status(401).end();
  const base = (process.env.EXTERNAL_API_BASE_URL || "http://localhost:8010").replace(/\/$/, "");
  try {
    const upstream = await fetch(base + "/api/v1/user/mcp-connections" + (grant ? "/" + grant[0] : ""), {
      method, headers: {Authorization: "Bearer " + token}, redirect: "error", signal: AbortSignal.timeout(10000)
    });
    if (!upstream.ok || method === "DELETE") return res.status(upstream.status).end();
    return res.status(200).json(await upstream.json());
  } catch {
    return res.status(503).end();
  }
}
