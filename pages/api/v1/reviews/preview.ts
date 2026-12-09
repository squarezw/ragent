import type { NextApiRequest, NextApiResponse } from "next";
import { proxySkillsApi, queryStr } from "@/lib/skillsProxy";

/** Read a queued target in its own workspace. The service validates the caller's tenant access. */
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  const { view, target_type: kind } = req.query;
  const id = queryStr(req.query.target_id);
  const tenant = queryStr(req.query.tenant_id);
  if (!/^[1-9]\d*$/.test(id) || !/^[1-9]\d*$/.test(tenant) || (kind !== "app" && kind !== "skill"))
    return res.status(400).json({ detail: "Invalid review target" });

  if (view === "log")
    return proxySkillsApi(req, res, { previewTenantId: tenant, path: "/api/v1/reviews/log", allow: ["GET"], passQuery: ["target_type", "target_id"] });
  if (view === "diff" && kind === "skill")
    return proxySkillsApi(req, res, { previewTenantId: tenant, path: `/api/v1/skills/${id}/diff`, allow: ["GET"] });
  if (view === "detail" && kind === "app")
    return proxySkillsApi(req, res, { previewTenantId: tenant, path: `/api/v1/apps/${id}`, allow: ["GET"] });
  return res.status(400).json({ detail: "Invalid review view" });
}
