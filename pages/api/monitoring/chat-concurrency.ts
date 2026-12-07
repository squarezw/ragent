import type { NextApiRequest, NextApiResponse } from "next";
import pool from "@/lib/db";
import { requireWorkspaceTenant } from "@/lib/workspaceTenant";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  const workspace = await requireWorkspaceTenant(req, res);
  if (!workspace) return;
  if (!workspace.isSuperAdmin) return res.status(403).end();

  const { rows } = await pool.query<{ id: number; name: string; count: number }>(
    `SELECT r.actor_id AS id, COALESCE(NULLIF(u.nickname, ''), u.username, '#' || r.actor_id) AS name,
            COUNT(*)::int AS count
       FROM chat_runs r LEFT JOIN users u ON u.id = r.actor_id
      WHERE r.workspace_id = $1 AND r.status IN ('queued', 'running', 'stopping')
        AND r.lease_expires > EXTRACT(EPOCH FROM NOW())
      GROUP BY r.actor_id, u.nickname, u.username
      ORDER BY count DESC, r.actor_id`,
    [workspace.tenantId]
  );
  return res.json({ total: rows.reduce((sum, row) => sum + row.count, 0), users: rows });
}
