import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const page = ts.createSourceFile(
  "page.tsx",
  readFileSync(new URL("../app/datasets/page.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX
);

function form() {
  const fields = new Set([
    "DEFAULT_DATASET_CONFIG",
    "resetToDefaults",
    "loadDatasetSettings",
    "handleCreate",
    "handleUpdate",
  ]);
  const state = { t: (key) => key, isSuperAdmin: false, editingDataset: { id: 1 } };
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (
        ts.isArrayBindingPattern(node.name) &&
        node.initializer.getText(page).startsWith("useState")
      ) {
        const [name, setter] = node.name.elements.map((item) => item.getText(page));
        state[setter] = (value) => {
          state[name] = value;
        };
      }
      const name = node.name.getText(page);
      if (fields.has(name)) {
        const code = ts.transpileModule(`this.${name} = ${node.initializer.getText(page)};`, {
          compilerOptions: { target: ts.ScriptTarget.ES2022 },
        }).outputText;
        vm.runInNewContext(code, state);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(page);
  return state;
}

test("Word headers and footers are opt-in on create and reset between libraries", async () => {
  const state = form();
  const saved = [];
  state.createDataset = (data) => {
    saved.push(data.settings.includeWordHeadersFooters);
  };
  state.resetToDefaults();
  state.setDatasetName("A");
  await state.handleCreate();
  state.setIncludeWordHeadersFooters(true);
  await state.handleCreate();
  state.resetToDefaults();
  assert.equal(state.includeWordHeadersFooters, false);
  assert.deepEqual(saved, [false, true]);
});

test("editing a library restores only a boolean opt-in and persists disabling it", async () => {
  const state = form();
  const saved = [];
  state.updateDataset = (_, data) => {
    saved.push(data.settings.includeWordHeadersFooters);
  };
  for (const value of [true, false, "true", undefined, true]) {
    state.loadDatasetSettings({ name: "B", settings: { includeWordHeadersFooters: value } });
    assert.equal(state.includeWordHeadersFooters, value === true);
  }
  await state.handleUpdate();
  state.setIncludeWordHeadersFooters(false);
  await state.handleUpdate();
  assert.deepEqual(saved, [true, false]);
});

test("PDF preservation is opt-in, independent of Word, and resets across libraries", async () => {
  const state = form();
  const saved = [];
  state.createDataset = ({ settings }) => {
    saved.push([settings.includePdfHeadersFooters, settings.includeWordHeadersFooters]);
  };
  state.updateDataset = (_, data) => state.createDataset(data);
  state.resetToDefaults();
  state.setDatasetName("PDF");
  await state.handleCreate();
  state.setIncludePdfHeadersFooters(true);
  await state.handleCreate();
  state.resetToDefaults();
  assert.equal(state.includePdfHeadersFooters, false);
  for (const value of [true, false, "true", 1, undefined, true]) {
    state.loadDatasetSettings({
      name: "Mixed",
      settings: { includePdfHeadersFooters: value, includeWordHeadersFooters: true },
    });
    assert.equal(state.includePdfHeadersFooters, value === true);
    assert.equal(state.includeWordHeadersFooters, true);
  }
  await state.handleUpdate();
  state.setIncludePdfHeadersFooters(false);
  await state.handleUpdate();
  assert.deepEqual(saved, [[false, false], [true, false], [true, true], [false, true]]);
});
