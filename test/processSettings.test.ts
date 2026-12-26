import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(file: string, env: Record<string, string>, perms: object = {}) {
  const code = ts.transpileModule(readFileSync("lib/" + file + ".ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const api: any = {};
  const query = async (_: string, [code]: string[]) => ({
    rowCount: code === "NORTH" ? 1 : 0, rows: [{ id: 20 }],
  });
  vm.runInNewContext(code, {
    exports: api, process: { env },
    require: () => ({ default: { query }, getUserPermissions: async () => perms }),
  });
  return api;
}

test("OA overrides follow company codes and remain optional", () => {
  const env = { ZN_TENANT_MAPPING: "north-2:south-4", PROCESS_OA_USER_IDS: '{"north":"007","SOUTH":"user42"}' };
  const api = load("tenantMapping", env);
  assert.equal(api.getOaUserIdByTenantId(2), "007");
  assert.equal(api.getOaUserIdByTenantId(4), "user42");
  assert.equal(api.getOaUserIdByTenantId(9), undefined);
  env.PROCESS_OA_USER_IDS = "";
  assert.equal(api.getOaUserIdByTenantId(2), undefined);
  for (const invalid of ["bad", "[]", '{"north":1}', '{"north":"a","NORTH":"b"}']) {
    env.PROCESS_OA_USER_IDS = invalid;
    assert.throws(() => api.getOaUserIdByTenantId(2), /PROCESS_OA_USER_IDS/);
  }
});

test("explicit tenant wins and only a system super admin can use the configured default", async () => {
  const env = { ZN_DEFAULT_TENANT_CODE: " NORTH " };
  const admin = { roles: [{ isSystem: true, name: "超级管理员" }] };
  assert.equal(await load("tenantDepts", env, { tenantId: 3 }).resolveTenantId(1), 3);
  assert.equal(await load("tenantDepts", env, admin).resolveTenantId(1), 20);
  await assert.rejects(load("tenantDepts", {}, admin).resolveTenantId(1), /ZN_DEFAULT_TENANT_CODE/);
  await assert.rejects(load("tenantDepts", env, { roles: [] }).resolveTenantId(1), /租户/);
  await assert.rejects(load("tenantDepts", { ZN_DEFAULT_TENANT_CODE: "other" }, admin).resolveTenantId(1), /未启用/);
});
