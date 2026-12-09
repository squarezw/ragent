import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import ts from "typescript";

const source = fs.readFileSync(new URL("../pages/api/monitoring/chat-concurrency.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;

async function request(actor: number | null, superAdmin: boolean, active: boolean) {
  let reads = 0;
  const rows = [
    { tenant_id: 2, tenant_name: "A", actor_id: 3, actor_name: "Admin", count: 1 },
    { tenant_id: 4, tenant_name: "B", actor_id: 3, actor_name: "Admin", count: 2 },
    { tenant_id: 4, tenant_name: "B", actor_id: 5, actor_name: "Admin", count: 1 },
    { tenant_id: 6, tenant_name: "C", actor_id: null, actor_name: "", count: null },
  ];
  const pool = { async query(sql: string) {
    if (sql.includes("FROM users WHERE")) return { rows: active ? [{ id: actor }] : [] };
    reads++;
    assert.match(sql, /GROUP BY workspace_id, actor_id/);
    assert.match(sql, /status IN \('queued', 'running', 'stopping'\)/);
    assert.match(sql, /lease_expires > EXTRACT\(EPOCH FROM NOW\(\)\)/);
    return { rows };
  }};
  const exports: Record<string, any> = {};
  vm.runInNewContext(js, { exports, require(name: string) {
    if (name === "@/lib/auth") return { getUserIdFromRequest: () => actor };
    if (name === "@/lib/permissions") return { isSuperAdmin: () => superAdmin };
    if (name === "@/lib/db") return { default: pool };
    throw Error(name);
  }});
  const res = {
    statusCode: 200, data: undefined as any,
    setHeader(key: string, value: string) { assert.equal(key, "Cache-Control"); assert.match(value, /no-store/); },
    status(code: number) { this.statusCode = code; return this; },
    end() {}, json(value: unknown) { this.data = JSON.parse(JSON.stringify(value)); },
  };
  await exports.default({ method: "GET", headers: {}, query: {} }, res);
  return { ...res, reads };
}

test("platform statistics reject anonymous, non-superadmin and inactive accounts before reading activity", async () => {
  for (const [actor, admin, active, status] of [[null, false, false, 401], [1, false, true, 403], [1, true, false, 403]] as const) {
    const result = await request(actor, admin, active);
    assert.equal(result.statusCode, status);
    assert.equal(result.reads, 0);
  }
});

test("global statistics count each actor once across tenants and retain idle tenants", async () => {
  const { workspaceRoutePolicy } = await import(new URL("../lib/workspaceRoutePolicy.ts", import.meta.url).href);
  assert.equal(workspaceRoutePolicy("/api/monitoring/chat-concurrency"), "exempt");
  const { data } = await request(1, true, true);
  assert.equal(data.total, 4);
  assert.equal(data.userCount, 2);
  assert.deepEqual(data.tenants.map((t: any) => [t.id, t.total, t.users.map((u: any) => u.id)]),
    [[4, 3, [3, 5]], [2, 1, [3]], [6, 0, []]]);
});
