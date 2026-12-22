import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { hasSystemSuperAdminRole } from "../lib/clientPermissions.ts";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("Skill category settings require the built-in super administrator role", () => {
  const role = (name, isSystem) => ({ roles: [{ name, isSystem }], isSuperAdmin: true });
  assert.equal(hasSystemSuperAdminRole(role("超级管理员", true)), true);
  assert.equal(hasSystemSuperAdminRole(role("超级管理员", false)), false);
  assert.equal(hasSystemSuperAdminRole(role("租户管理员", true)), false);
  assert.equal(hasSystemSuperAdminRole(null), false);
  assert.match(
    read("app/components/SettingsLayout.tsx"),
    /item !== menu.skillCategories \|\| hasSystemSuperAdminRole\(user\)/
  );
  assert.match(
    read("app/system-settings/page.tsx"),
    /if \(hasSystemSuperAdminRole\(user\)\) \{\s*sections.push\(\{ \.\.\.menu.skillCategories/
  );
});

test("category proxy accepts only reads and updates, with both locales covered", () => {
  assert.match(read("pages/api/v1/skills/categories.ts"), /allow: \["GET", "PUT"\]/);
  const source = read("app/system-settings/components/SkillCategoriesSection.tsx");
  for (const locale of ["en", "zh-CN"]) {
    const messages = JSON.parse(read(`messages/${locale}/systemSettings.json`));
    for (const [, key] of source.matchAll(/settings\("([^"]+)"\)/g))
      assert.ok(messages[key], locale + " " + key);
  }
});
