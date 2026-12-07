import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

type Row = {
  id: number;
  summary: string;
  updated_at: string;
  cursor_time: string;
  running: boolean;
};
type Query = (sql: string, params: unknown[]) => Promise<{ rows: Row[] }>;
type Response = { history?: Omit<Row, "cursor_time">[]; nextCursor?: string | null };

const source = ts.transpileModule(readFileSync("pages/api/chat/session/history.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

async function request(query: Record<string, unknown>, execute: Query, allowed = true) {
  const exports: { default?: (req: unknown, res: unknown) => Promise<void> } = {};
  vm.runInNewContext(source, {
    exports,
    require: (name: string) => {
      if (name === "@/lib/auth") return { requireAuth: () => true, getUserIdFromRequest: () => 7 };
      if (name === "@/lib/db") return { default: { query: execute } };
      if (name === "@/lib/workspaceTenant")
        return {
          requireWorkspaceTenant: () => (allowed ? { enabled: true, tenantId: 29 } : null),
        };
      throw new Error(name);
    },
  });
  let status = 200;
  let body: Response | undefined;
  assert.ok(exports.default);
  await exports.default(
    { method: "GET", query },
    {
      status(code: number) {
        status = code;
        return this;
      },
      json(value: Response) {
        body = value;
      },
    }
  );
  return { status, body };
}

function row(id: number): Row {
  return {
    id,
    summary: `title ${id}`,
    updated_at: "2026-12-07T10:00:00.123Z",
    cursor_time: "2026-12-07T10:00:00.123456",
    running: id === 11,
  };
}

test("sidebar history preserves microsecond cursor and id tie-breaker, requests one extra row", async () => {
  const records = Array.from({ length: 16 }, (_, index) => row(16 - index));
  const pages: number[][] = [];
  const fetch: Query = async (sql, params) => {
    assert.match(sql, /cs.user_id = \$1/);
    assert.match(sql, /cs.operation_tenant_id = \$5/);
    assert.match(sql, /r.actor_id = \$1 AND r.workspace_id = \$5/);
    assert.match(sql, /ORDER BY updated_at DESC, cs.id DESC/);
    assert.match(sql, /'queued', 'running', 'stopping'/);
    const [actor, size, timestamp, id, tenant] = params;
    assert.equal(actor, 7);
    assert.equal(tenant, 29);
    if (id) assert.equal(timestamp, records[0].cursor_time);
    const rows = records.filter((r) => id === null || r.id < Number(id)).slice(0, Number(size));
    pages.push(rows.map((r) => r.id));
    return { rows };
  };
  const { body: first } = await request({ limit: "5" }, fetch);
  assert.ok(first?.history);
  assert.equal(first.history.length, 5);
  assert.equal(first.nextCursor, `${records[0].cursor_time}~12`);
  const { body: second } = await request({ limit: "10", cursor: first.nextCursor }, fetch);
  assert.ok(second?.history);
  assert.equal(second.history.length, 10);
  assert.equal(second.history[0].running, true);
  assert.equal(second.nextCursor, `${records[0].cursor_time}~2`);
  const { body: last } = await request({ limit: "10", cursor: second.nextCursor }, fetch);
  assert.ok(last?.history);
  assert.equal(last.history.length, 1);
  assert.equal(last.nextCursor, null);
  assert.deepEqual(
    pages.map((p) => p.length),
    [6, 11, 1]
  );
});

test("sidebar history rejects invalid cursors and avoids reading unapproved workspaces", async () => {
  const unexpected = async () => {
    throw Error("unexpected query");
  };
  for (const cursor of [
    "",
    "2026-02-31T18:00:00.000000~1",
    "2026-02-21T18:00:00.000000~9999999999",
    ["a", "b"],
  ]) {
    assert.equal((await request({ cursor }, unexpected)).status, 400);
  }
  assert.equal((await request({}, unexpected, false)).body, undefined);
});

test("sidebar history still loads when the optional chat run table is absent", async () => {
  const queries: string[] = [];
  const { body } = await request({}, async (sql, params) => {
    queries.push(sql);
    assert.equal(params[1], 4); // Preserve the legacy default of three, plus one lookahead.
    if (queries.length === 1) throw Object.assign(Error("missing chat_runs"), { code: "42P01" });
    assert.doesNotMatch(sql, /FROM chat_runs/);
    assert.match(sql, /FALSE AS running/);
    return { rows: [row(2)] };
  });
  assert.equal(queries.length, 2);
  assert.equal(body?.nextCursor, null);
  await assert.rejects(
    request({}, async () => {
      throw Object.assign(Error("forbidden"), { code: "42501" });
    }),
    /forbidden/
  );
});

test("activity finds running sessions outside pagination and watched completions in the selected workspace", async () => {
  const result = await request({ activity: "1", watch: "r-a,r-b" }, async (sql, params) => {
    assert.equal(JSON.stringify(params), JSON.stringify([7, ["r-a", "r-b"], 29]));
    assert.match(sql, /cs.user_id = \$1 AND r.actor_id = \$1/);
    assert.match(sql, /r.workspace_id = \$3 AND cs.operation_tenant_id = \$3/);
    assert.match(sql, /r.lease_expires > EXTRACT/);
    assert.match(sql, /r.status = 'completed' AND r.run_id = ANY/);
    assert.doesNotMatch(sql, /LIMIT \$2/);
    return { rows: [] };
  });
  assert.equal(JSON.stringify(result.body), '{"activity":[]}');
  const invalid = await request({ activity: "1", watch: ["bad"] }, async () => { throw Error("unexpected query"); });
  assert.equal(invalid.status, 400);
});
