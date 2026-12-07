import type { NextApiRequest, NextApiResponse } from "next";
import { requireAuth, getUserIdFromRequest } from "@/lib/auth";
import pool from "@/lib/db";
import { requireWorkspaceTenant } from "@/lib/workspaceTenant";

interface HistoryRow {
  id: number;
  summary: string;
  updated_at: Date;
  cursor_time: string;
  running: boolean;
}

// Keep the database's six fractional digits: pg's Date would truncate to milliseconds.
function parseCursor(value: string | string[] | undefined) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.(\d{6})~([1-9]\d{0,9})$/.exec(value);
  if (!match) return null;
  const id = Number(match[3]);
  const timestamp = `${match[1]}.${match[2]}`;
  const date = new Date(`${timestamp}Z`);
  if (
    id > 2147483647 ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 19) !== match[1]
  )
    return null;
  return { timestamp, id };
}

function historySql(scoped: boolean, withRuns: boolean) {
  const running = withRuns
    ? `EXISTS (
        SELECT 1 FROM chat_runs r WHERE r.session_id = p.id::text
          AND r.actor_id = $1 ${scoped ? "AND r.workspace_id = $5" : ""}
          AND r.status IN ('queued', 'running', 'stopping') AND r.lease_expires > EXTRACT(EPOCH FROM NOW())
      )`
    : "FALSE";
  // Preserve the first question as a temporary title until a summary is written.
  // Page before loading titles or active runs: old sessions can have many detail rows.
  return `
    WITH page AS MATERIALIZED (
      SELECT cs.id, COALESCE(cs.updated_at, cs.created_at, TIMESTAMP 'epoch') AS updated_at,
             NULLIF(btrim(cs.summary), '') AS summary
      FROM chat_session cs
      WHERE cs.user_id = $1 ${scoped ? "AND cs.operation_tenant_id = $5" : ""}
        AND (NULLIF(btrim(cs.summary), '') IS NOT NULL OR EXISTS (
          SELECT 1 FROM chat_session_detail d
          WHERE d.session_id = cs.id AND NULLIF(btrim(d.question), '') IS NOT NULL
        ))
        AND ($3::timestamp IS NULL OR (COALESCE(cs.updated_at, cs.created_at, TIMESTAMP 'epoch'), cs.id) < ($3::timestamp, $4::integer))
      ORDER BY updated_at DESC, cs.id DESC LIMIT $2
    )
    SELECT p.id, COALESCE(p.summary, (
             SELECT left(btrim(d.question), 160) FROM chat_session_detail d
             WHERE d.session_id = p.id AND NULLIF(btrim(d.question), '') IS NOT NULL
             ORDER BY d.id LIMIT 1
           )) AS summary, p.updated_at,
           to_char(p.updated_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS cursor_time,
           ${running} AS running
    FROM page p ORDER BY updated_at DESC, id DESC`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!requireAuth(req, res)) return;
  if (req.method !== "GET") return res.status(405).end();
  const workspace = await requireWorkspaceTenant(req, res);
  if (!workspace) return;

  const actor = getUserIdFromRequest(req);
  if (req.query.activity === "1") {
    const raw = req.query.watch ?? "";
    if (typeof raw !== "string" || !/^[a-zA-Z0-9,-]*$/.test(raw))
      return res.status(400).json({ error: "Invalid run IDs" });
    const watch = raw.split(",").filter(Boolean);
    if (watch.some(id => id.length > 36)) return res.status(400).json({ error: "Invalid run IDs" });
    try {
      // The active-session and run-id indexes also cover old sessions outside the history page.
      const { rows } = await pool.query(
        `SELECT cs.id, r.run_id, r.status, COALESCE(NULLIF(btrim(cs.summary), ''), (
           SELECT left(btrim(d.question), 160) FROM chat_session_detail d
           WHERE d.session_id = cs.id AND NULLIF(btrim(d.question), '') IS NOT NULL
           ORDER BY d.id LIMIT 1
         ), '') AS summary
         FROM chat_runs r JOIN chat_session cs ON cs.id = CASE
           WHEN r.session_id ~ '^[0-9]{1,10}$' THEN r.session_id::bigint END
         WHERE cs.user_id = $1 AND r.actor_id = $1
           ${workspace.enabled ? "AND r.workspace_id = $3 AND cs.operation_tenant_id = $3" : ""}
           AND ((r.status IN ('queued', 'running', 'stopping') AND r.lease_expires > EXTRACT(EPOCH FROM NOW()))
             OR (r.status = 'completed' AND r.run_id = ANY($2::varchar[])))
         ORDER BY r.updated_at DESC, cs.id DESC`,
        workspace.enabled ? [actor, watch, workspace.tenantId] : [actor, watch]
      );
      return res.json({ activity: rows });
    } catch (error) {
      if ((error as { code?: string }).code !== "42P01") throw error;
      return res.json({ activity: [] });
    }
  }
  const cursor = parseCursor(req.query.cursor);
  if (req.query.cursor !== undefined && !cursor)
    return res.status(400).json({ error: "Invalid history cursor" });
  const limit = Math.min(Math.max(parseInt(String(req.query.limit), 10) || 3, 1), 100);
  const params = [
    actor,
    limit + 1,
    cursor?.timestamp ?? null,
    cursor?.id ?? null,
  ];
  if (workspace.enabled) params.push(workspace.tenantId);

  let rows: HistoryRow[];
  try {
    ({ rows } = await pool.query<HistoryRow>(historySql(workspace.enabled, true), params));
  } catch (error) {
    if ((error as { code?: string }).code !== "42P01") throw error;
    // Deployments predating chat_runs can still list and reopen completed sessions.
    ({ rows } = await pool.query<HistoryRow>(historySql(workspace.enabled, false), params));
  }
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  res.json({
    history: page.map(({ id, summary, updated_at, running }) => ({
      id,
      summary,
      updated_at,
      running,
    })),
    nextCursor: rows.length > limit ? `${last.cursor_time}~${last.id}` : null,
  });
}
