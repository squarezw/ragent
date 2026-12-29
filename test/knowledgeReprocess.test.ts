import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error Node strip-types requires an explicit extension.
import { planReprocessing, reparseFlags } from "../lib/knowledgeReprocess.ts";

const clean = { id: 1, has_manual_edits: false };
const edited = { id: 2, has_manual_edits: true };
const legacy = { id: 3, has_manual_edits: undefined };
const files = [clean, edited, legacy];

test("reparse is the default manual action for unedited files", () => {
  assert.deepEqual(planReprocessing([clean], false, false), [
    { files: [clean], options: { reparse: true, confirm_manual_edits: false } },
  ]);
});
test("unknown and edited files require consent and cannot extend it to clean files", () => {
  assert.deepEqual(planReprocessing(files, false, false), []);
  assert.deepEqual(planReprocessing(files, false, true), [
    { files: [clean], options: { reparse: true, confirm_manual_edits: false } },
    { files: [edited, legacy], options: { reparse: true, confirm_manual_edits: true } },
  ]);
});
test("keep mode, automatic jobs and string flags do not authorize reparsing", () => {
  assert.deepEqual(planReprocessing(files, true, true), [{ files, options: undefined }]);
  assert.deepEqual(reparseFlags({}), {});
  assert.deepEqual(reparseFlags({ reparse: "true", confirm_manual_edits: true }), {});
  assert.deepEqual(reparseFlags({ reparse: true, confirm_manual_edits: "true" }),
    { reparse: true, confirm_manual_edits: false });
});
