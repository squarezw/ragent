import assert from "node:assert/strict";
import test from "node:test";
import { editTenantFields, datasetsForEditTenant } from "../lib/appEditTenant.ts";
import { changedSettings, configChanges, type EmployeeConfig } from "../lib/employeeConfigPatch.ts";

test("tenant ownership edit is explicit, superadmin-only, and leaves unassigned unchanged", () => {
  assert.deepEqual(editTenantFields(true, 1, "2"), { owner_tenant_id: 2 });
  assert.deepEqual(editTenantFields(true, 1, "1"), {});
  assert.deepEqual(editTenantFields(true, null, ""), {});
  assert.deepEqual(editTenantFields(false, 1, "2"), {});
  assert.throws(() => editTenantFields(true, 1, ""), /TENANT_REQUIRED/);
});

test("new tenant candidates preserve selected cross-tenant and missing bindings for removal", () => {
  const data = [
    { id: "old", name: "Old", owner_tenant_id: 1 },
    { id: "new", name: "New", owner_tenant_id: 2 },
    { id: "blocked", name: "Blocked", owner_tenant_id: 3 },
    { id: "public", name: "Public", visibility: "public" },
  ];
  assert.deepEqual(
    datasetsForEditTenant(data, ["old", "missing"], "2", true).map((d) => d.id),
    ["old", "new", "public", "missing"]
  );
});

const original: EmployeeConfig = {
  visibility: "tenant", owner_dept_id: null, app_type: "Chat", platform: "Web",
  ai_model: "model", email: "", is_default: false,
  settings: { workflow: { version: "old" }, wechat: { agent_id: "1", reply_type: "text" } },
};

test("ordinary settings saves only changed fields and cannot transfer tenant", () => {
  const draft = { ...original, email: "new@example.com", owner_tenant_id: 9, dataset_ids: [] };
  assert.deepEqual(configChanges(original, draft, true, false), { email: draft.email });
  assert.deepEqual(configChanges(original, original, true, true), {});
  assert.equal(changedSettings(original, draft, {}), undefined);
});

test("default-only and read-only users cannot submit configuration", () => {
  const draft = { ...original, platform: "Wechat", email: "new@example.com", is_default: true };
  assert.deepEqual(configChanges(original, draft, false, true), { is_default: true });
  assert.deepEqual(configChanges(original, draft, false, false), {});
});

test("department selection accompanies department visibility and changing channels retains current bindings", () => {
  const draft = { ...original, visibility: "dept", owner_dept_id: 12, platform: "Wechat",
    settings: { wechat: { agent_id: "2", reply_type: "text" } } };
  assert.deepEqual(configChanges(original, draft, true, false), {
    platform: "Wechat", visibility: "dept", owner_dept_id: 12,
  });
  const current = { workflow: { version: "new" }, wechat: { agent_id: "1", reply_type: "file" }, auto_select_datasets: true };
  assert.deepEqual(changedSettings(original, draft, current), { ...current, wechat: { agent_id: "2", reply_type: "file" } });
});
