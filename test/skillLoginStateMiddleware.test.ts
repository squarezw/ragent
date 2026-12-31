import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const policy = require("../lib/workspaceRoutePolicy.ts");
const logout = require("../lib/localLogout.ts");
const locale = require("../i18n/config.ts");
const next = require("next/server");
const module = { exports: {} as { middleware?: (request: unknown) => Response } };
vm.runInNewContext(
  ts.transpileModule(readFileSync(new URL("../middleware.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText,
  {
    module,
    exports: module.exports,
    Headers,
    process,
    require: (name: string) => {
      if (name === "next/server") return next;
      if (name === "./lib/workspaceRoutePolicy") return policy;
      if (name === "./lib/localLogout") return logout;
      if (name === "./i18n/config") return locale;
      throw new Error(`Unexpected middleware dependency: ${name}`);
    },
  }
);
assert.ok(module.exports.middleware);
const middleware = module.exports.middleware;

for (const [method, route] of [
  ["GET", "login-state"],
  ["DELETE", "login-state"],
  ["GET", "insights"],
  ["PUT", "favorite"],
]) {
  const url = `https://example.test/api/v1/skills/192/${route}`;
  const headers = { "x-workspace-tenant-id": "2" };

  test(`${method} ${route} requires a workspace`, async () => {
    const response = middleware(new next.NextRequest(url, { method }));
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { detail: { code: "WORKSPACE_TENANT_REQUIRED" } });
  });
  test(`${method} scoped ${route} reaches the authenticated API proxy`, () => {
    const response = middleware(new next.NextRequest(url, { method, headers }));
    assert.equal(response.headers.get("x-middleware-next"), "1");
    assert.equal(response.headers.get("x-middleware-request-x-workspace-tenant-id"), "2");
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  });
  test(`${method} unknown ${route} children remain blocked`, async () => {
    const response = middleware(new next.NextRequest(`${url}/unknown`, { method, headers }));
    assert.equal(response.status, 501);
    assert.deepEqual(await response.json(), { detail: { code: "WORKSPACE_ROUTE_NOT_READY" } });
  });
}
