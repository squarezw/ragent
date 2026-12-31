import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require("react-dom/server");
const source = readFileSync(
  new URL("../app/skills/components/SkillInsightsDialog.tsx", import.meta.url),
  "utf8"
);
const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;

function renderEmployees(apps: { id: number; name: string }[], hidden: number) {
  const component = { default: null as any };
  const data = { apps, hidden_app_count: hidden, total_calls: 0, trend: [], is_favorite: false };
  let stateIndex = 0;
  vm.runInNewContext(code, {
    exports: component,
    require(name: string) {
      if (name === "react")
        return {
          useEffect() {},
          useState(initial: unknown) {
            return [stateIndex++ === 0 ? data : initial, () => {}];
          },
        };
      if (name === "next-intl")
        return {
          useTranslations: () => (key: string, vars?: { count: number }) =>
            vars ? `${key}:${vars.count}` : key,
        };
      if (name === "@/components/ui/dialog") return new Proxy({}, { get: () => "div" });
      if (name === "@/components/ui/button") return { Button: "button" };
      if (name === "@/lib/axios") return {};
      return require(name);
    },
  });
  return renderToStaticMarkup(component.default({ skill: { id: 192, display_name: "Example" } }));
}

test("only authorized employees have links to their existing details page", () => {
  const html = renderEmployees([{ id: 37, name: "Visible employee" }], 2);
  assert.match(html, /href="\/apps\/37"[^>]*>Visible employee<\/a>/);
  assert.equal(html.match(/href=/g)?.length, 1);
  assert.match(html, /linkedEmployees:3/);
  assert.match(html, /hiddenEmployees:2/);
});

test("hidden-only bindings display a count without any link or empty state", () => {
  const html = renderEmployees([], 4);
  assert.match(html, /hiddenEmployees:4/);
  assert.doesNotMatch(html, /href=|noEmployees/);
});
