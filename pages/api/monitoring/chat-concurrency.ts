import type { NextApiRequest, NextApiResponse } from "next";
import pool from "@/lib/db";
import { getUserIdFromRequest } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/permissions";

interface TenantConcurrency {
  id: number;
  name: string;
  total: number;
  users: { id: number; name: string; count: number }[];
}

export interface ChatConcurrency {
  total: number;
  userCount: number;
  tenants: TenantConcurrency[];
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  const actor = getUserIdFromRequest(req);
  if (!actor) return res.status(401).end();
  if (!(await isSuperAdmin(actor))) return res.status(403).end();
  const account = await pool.query("SELECT id FROM users WHERE id = $1 AND status = 'active'", [actor]);
  if (!account.rows.length) return res.status(403).end();

  const { rows } = await pool.query<{
    tenant_id: number; tenant_name: string; actor_id: number | null; actor_name: string; count: number;
  }>(`WITH activity AS (
        SELECT workspace_id, actor_id, COUNT(*)::int AS count
        FROM chat_runs
        WHERE status IN ('queued', 'running', 'stopping')
          AND lease_expires > EXTRACT(EPOCH FROM NOW())
        GROUP BY workspace_id, actor_id
      )
      SELECT COALESCE(t.id, a.workspace_id) AS tenant_id,
             COALESCE(t.name, '#' || a.workspace_id) AS tenant_name,
             a.actor_id, COALESCE(NULLIF(u.nickname, ''), u.username, '') AS actor_name,
             a.count
      FROM tenant t FULL JOIN activity a ON t.id = a.workspace_id
      LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY tenant_name, tenant_id, a.count DESC, a.actor_id`);
  const tenants = new Map<number, TenantConcurrency>();
  const actors = new Set<number>();
  let total = 0;
  for (const row of rows) {
    let tenant = tenants.get(row.tenant_id);
    if (!tenant) {
      tenant = { id: row.tenant_id, name: row.tenant_name, total: 0, users: [] };
      tenants.set(row.tenant_id, tenant);
    }
    if (row.actor_id === null) continue;
    tenant.users.push({ id: row.actor_id, name: row.actor_name, count: row.count });
    tenant.total += row.count;
    total += row.count;
    actors.add(row.actor_id);
  }
  return res.json({ total, userCount: actors.size, tenants: [...tenants.values()].sort((a,b) => b.total - a.total) });
}
