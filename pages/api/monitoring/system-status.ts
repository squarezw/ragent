import type { NextApiRequest, NextApiResponse } from "next";

import { getTokenFromRequest } from "@/lib/auth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  const token = getTokenFromRequest(req);
  if (!token) return res.status(401).json({ status: "error" });

  try {
    const externalApiBaseUrl = process.env.EXTERNAL_API_BASE_URL;

    if (!externalApiBaseUrl) {
      return res.status(500).json({
        message: "EXTERNAL_API_BASE_URL not configured",
      });
    }

    // 调用外部Python服务的系统状态接口
    const response = await fetch(`${externalApiBaseUrl}/api/v1/system/status`, {
      method: "GET",
      headers: {
        ...(typeof req.headers["x-workspace-tenant-id"] === "string" ? { "X-Workspace-Tenant-ID": String(req.headers["x-workspace-tenant-id"]) } : {}),
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      // 设置超时时间
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      return res.status(response.status).json({ status: "error" });
    }

    const data = await response.json();

    if (data?.status !== "success" || !data.data) return res.status(502).json({ status: "error" });
    return res.status(200).json(data);
  } catch (error) {
    console.error("Error fetching system status:", error);

    return res.status(502).json({ status: "error" });
  }
}
