import assert from "node:assert/strict";
import test from "node:test";
import { sidebarRows, sidebarActivity } from "../lib/chatSidebarOrder.ts";

const row = (id: number, running = false) => ({ id, running, summary: "Session " + id });
const ids = (rows: { id: number }[]) => rows.map(r => r.id);

test("active sessions outside the five recent rows stay visible without duplicates when paging", () => {
  const recent = [10, 9, 8, 7, 6].map(id => row(id));
  const head = new Set(ids(recent));
  const initial = sidebarRows([], recent, head, [row(2, true), row(9, true)], [], "8");
  assert.deepEqual(ids(initial), [2, 10, 9, 8, 7, 6]);
  assert.deepEqual(ids(initial.filter(row => row.running)), [2, 9]);
  const more = [...recent, ...[5, 4, 3, 2, 1].map(id => row(id))];
  assert.deepEqual(ids(sidebarRows(initial, more, head, [row(2, true)], [], "8")),
    [2, 10, 9, 8, 7, 6, 5, 4, 3, 1]);
});

test("background completion keeps its position through reordered history and clicking a pinned reply", () => {
  const first = [row(2, true), row(10), row(9), row(8)];
  const reordered = [row(2), row(9), row(10), row(8)];
  const updated = sidebarRows(first, reordered, new Set(ids(reordered)), [], [row(2)], "9");
  assert.deepEqual(ids(updated), ids(first));
  assert.equal(updated[0].running, false);
  const otherRows = reordered.filter(r => r.id !== 2);
  assert.deepEqual(ids(sidebarRows(updated, otherRows, new Set(ids(otherRows)), [], [], "2")), ids(first));
  assert.deepEqual(ids(sidebarRows(updated, otherRows, new Set(ids(otherRows)), [], [], "9")), [10, 9, 8]);
});

test("only successfully finished replies in unviewed sessions produce a new-reply indicator", () => {
  const statuses = ["completed","completed","completed","running","queued","stopping","cancelled","failed","interrupted"];
  const runs = statuses.map((status, id) => ({ ...row(id), status, run_id: String(id) }));
  const snapshot = sidebarActivity(runs, "0", new Set(["1"]));
  assert.deepEqual([...snapshot.completed.keys()], [2]);
  assert.deepEqual(ids(snapshot.active), [3, 4, 5]);
});
