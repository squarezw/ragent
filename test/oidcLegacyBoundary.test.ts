import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

test("web credentials can only be submitted to an issuer interaction", () => {
  for (const name of ["login", "phone", "register", "email"]) {
    assert.equal(existsSync(new URL(`../pages/api/user/${name}.ts`, import.meta.url)), false);
  }
});
