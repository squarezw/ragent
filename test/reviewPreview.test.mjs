import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { canManageTenant } from "../lib/clientPermissions.ts";

test("审核权限取决于管理员角色和内容所属租户", () => {
  const admin = { id: 42, isTenantAdmin: true, tenant_id: 7 };
  assert.equal(canManageTenant(admin, 7), true);
  assert.equal(canManageTenant(admin, 8), false);
  assert.equal(canManageTenant({ ...admin, tenant_id: null }, null), false);
  assert.equal(canManageTenant({ ...admin, isTenantAdmin: false }, 7), false);
  assert.equal(canManageTenant({ isSuperAdmin: true }, 8), true);
  assert.equal(canManageTenant({ isSuperAdmin: true }, null), true);
});

test("审核预览只转发目标租户的只读请求", () => {
  const source = readFileSync(new URL("../pages/api/v1/reviews/preview.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const exports = {};
  vm.runInNewContext(compiled.outputText, { exports, require: () => ({
    queryStr: (value) => value || "",
    proxySkillsApi: (_req, _res, options) => options,
  }) });
  function preview(view, kind, tenant = "17") {
    return exports.default({ method: "GET", query: { view, target_type: kind, target_id: "42", tenant_id: tenant } },
      { status: (status) => ({ json: () => status }) });
  }
  for (const [view, kind, path] of [["diff", "skill", "/api/v1/skills/42/diff"], ["detail", "app", "/api/v1/apps/42"], ["log", "app", "/api/v1/reviews/log"]]) {
    const result = preview(view, kind);
    assert.equal(result.path, path);
    assert.equal(result.previewTenantId, "17");
    assert.deepEqual(Array.from(result.allow), ["GET"]);
  }
  assert.equal(preview("diff", "app"), 400);
  assert.equal(preview("detail", "app", "0"), 400);
  assert.equal(preview("review", "skill"), 400);
});
