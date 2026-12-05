import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(path: string, mocks: Record<string, unknown>, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const module = { exports: {} as any };
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports: module.exports,
      module,
      require: (id: string) => mocks[id],
      URLSearchParams,
      process: { env: {} },
      ...globals,
    }
  );
  return module.exports;
}

test("creator lookup passes workspace, requires upstream filter acknowledgement and preserves ordinary lists", async () => {
  const items = [{ id: 9, name: "Writer" }];
  let data: any = { items };
  let url = "";
  let headers: any;
  const handler = load("../pages/api/apps/simple.ts", {
    "@/lib/auth": { getUserIdFromRequest: () => 2 },
    axios: {
      default: {
        get: async (path: string, options: any) => {
          url = path;
          headers = options.headers;
          return { data };
        },
      },
    },
  }).default;
  let status = 0;
  let body: any;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(value: any) {
      body = value;
    },
  };
  const req = {
    method: "GET",
    headers: { authorization: "Bearer test", "x-workspace-tenant-id": "4" },
  };
  const filtered = { ...req, query: { skill_creator_only: "true", limit: "1" } };
  await handler(filtered, res);
  assert.equal(status, 502);
  assert.equal(body.items, undefined);
  assert.deepEqual(Object.fromEntries(new URL(url).searchParams), {
    app_type: "Chat",
    platform: "Web",
    is_simple: "true",
    limit: "1",
    skill_creator_only: "true",
  });
  assert.equal(headers["X-Workspace-Tenant-ID"], "4");
  assert.equal(headers.Authorization, "Bearer test");
  data = { items, skill_creator_only: true };
  await handler(filtered, res);
  assert.equal(status, 200);
  assert.equal(body.items[0].id, 9);
  assert.equal(body.skill_creator_only, true);
  data = items;
  await handler({ ...req, query: {} }, res);
  assert.equal(status, 200);
  assert.equal(body.items[0].id, 9);
  assert.equal(body.skill_creator_only, undefined);
});

test("an isolated chat retains its own session and never overwrites main-chat storage", async () => {
  const states: any[] = [];
  let cursor = 0;
  const calls: any[] = [];
  const writes: string[] = [];
  const run = { session_id: "creator-session", run_id: "run-1" };
  const store = {
    setItem: (key: string) => writes.push(key),
    removeItem: (key: string) => writes.push(key),
  };
  const hook = load(
    "../hooks/useChatRun.ts",
    {
      react: {
        useState(initial: any) {
          const i = cursor++;
          if (!(i in states)) states[i] = initial;
          return [
            states[i],
            (value: any) => {
              states[i] = value;
            },
          ];
        },
        useRef(initial: any) {
          const i = cursor++;
          return (states[i] ??= { current: initial });
        },
        useCallback: (fn: any) => fn,
        useEffect() {},
      },
      "@/lib/workspaceBrowser": { getWorkspaceSnapshot: () => ({ actorId: 2, tenantId: 4 }) },
      "@/lib/chatRunClient": {
        ChatRunClient: class {
          async start(body: any) {
            calls.push(body);
            return run;
          }
          subscribe(initial: any, callback: any) {
            callback(initial);
          }
        },
      },
    },
    { localStorage: store, sessionStorage: store, crypto: { randomUUID: () => "request-1" } }
  ).useChatRun;
  let chat = hook({ persist: false });
  chat.subscribe(await chat.start("Create a Skill", [], { app_id: 9 }), () => {});
  cursor = 0;
  chat = hook({ persist: false });
  await chat.start("Add a check", [], { app_id: 9 });
  assert.equal(calls[0].chat_id, null);
  assert.equal(calls[1].chat_id, "creator-session");
  assert.equal(calls[1].app_id, 9);
  assert.deepEqual(writes, []);
});
