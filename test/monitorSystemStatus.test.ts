import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import ts from "typescript";

const source = fs.readFileSync(new URL("../pages/api/monitoring/system-status.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

async function proxy(upstream: Response) {
  const exports: Record<string, any> = {};
  vm.runInNewContext(js, { exports, AbortSignal, process: { env: { EXTERNAL_API_BASE_URL: "http://backend" } },
    require: () => ({ getTokenFromRequest: () => "user-token" }),
    fetch: async (url: string, options: RequestInit) => {
      assert.equal(url, "http://backend/api/v1/system/status");
      const headers = new Headers(options.headers);
      assert.equal(headers.get("authorization"), "Bearer user-token");
      assert.equal(headers.get("x-workspace-tenant-id"), "7");
      return upstream;
    },
  });
  const res = { code: 200, body: undefined as any, setHeader() {},
    status(code: number) { this.code = code; return this; }, json(body: unknown) { this.body = body; } };
  await exports.default({ method: "GET", headers: { "x-workspace-tenant-id": "7" } }, res);
  return res;
}

test("authorized request retains a genuine zero CPU sample", async () => {
  const data = { cpu: { usage_percent: 0 }, memory: { percent: 18.8 } };
  const res = await proxy(Response.json({ status: "success", data }));
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.data, data);
});

test("failed upstream status is never converted into successful zero metrics", async () => {
  for (const status of [401, 403, 503]) {
    const res = await proxy(new Response(null, { status }));
    assert.equal(res.code, status);
    assert.equal(res.body.data, undefined);
  }
  assert.equal((await proxy(Response.json({ status: "error", data: {} }))).code, 502);
});
