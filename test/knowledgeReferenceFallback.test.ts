import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import ts from "typescript";

function setup(status: number) {
  const source = fs.readFileSync(new URL("../hooks/useChatSegments.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } });
  const state: any[] = [];
  const exports: any = {};
  const react = {
    useState(initial: unknown) {
      const i = state.push(initial) - 1;
      return [initial, (v: any) => { state[i] = typeof v === "function" ? v(state[i]) : v; }];
    },
    useCallback: (f: unknown) => f,
    useRef: (current: unknown) => ({ current }),
  };
  const http = { async post(_url: string, _body: unknown, config: any) {
    assert.equal(config.suppressErrorToast, true);
    assert.equal(config.validateStatus(status), true);
    assert.equal(config.validateStatus(401), false);
    assert.equal(config.validateStatus(500), false);
    return { status, data: { segments: [{ id: 4 }] } };
  } };
  vm.runInNewContext(outputText, { exports, require: (name: string) => name === "react" ? react : http });
  return { hook: exports.useChatSegments(), state };
}

test("missing or inaccessible historical references show the empty state, never response data", async () => {
  for (const status of [403, 404]) {
    const { hook, state } = setup(status);
    await hook.fetchSegments([4], 0);
    assert.equal(state[0][0].length, 0);
    assert.equal(state[1][0], false);
  }
});
test("valid segments display and stale results cannot cross sessions", async () => {
  const { hook, state } = setup(200);
  await hook.fetchSegments([4], 0);
  assert.equal(state[0][0][0].id, 4);
  const pending = hook.fetchSegments([4], 1);
  hook.resetSegments();
  await pending;
  assert.equal(Object.keys(state[0]).length, 0);
});
