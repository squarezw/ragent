import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { orderEmployees } from "../lib/appGrouping.ts";

const employee = (id: number, visibility?: string, is_default = false) => ({
  id, visibility, is_default, created_at: new Date(2026, 0, id).toISOString(),
});

test("默认员工只出现一次，公开、租户、部门与私有各按创建时间倒序", () => {
  const apps = [employee(5, "private"), employee(9, "dept"), employee(2, "public"),
    employee(4, "private", true), employee(8, "tenant"), employee(7, "public"),
    employee(1, "tenant"), employee(3, "dept"), employee(6, "private")];
  const { sorted, sharedCount } = orderEmployees(apps);
  assert.equal(sharedCount, 7);
  assert.deepEqual(sorted.map(app => app.id), [4, 7, 2, 8, 1, 9, 3, 6, 5]);
  assert.equal(apps[0].id, 5);
});

test("缺失可见性的存量员工进入私有区，空结果正常分页", () => {
  const legacy = employee(1);
  assert.deepEqual(orderEmployees([legacy]), { sorted: [legacy], sharedCount: 0 });
  assert.deepEqual(orderEmployees([]), { sorted: [], sharedCount: 0 });
});

test("表格组头的 colSpan 与表头列数一致", () => {
  // 写死的数字会在加列时悄悄失配：组头那行少铺一格，右边露出一块空白，
  // 不报错、也不容易在自测时注意到。
  const src = readFileSync(
    new URL("../app/apps/page.tsx", import.meta.url), "utf-8");
  const header = src.slice(src.indexOf("<TableHeader>"), src.indexOf("</TableHeader>"));
  const cols = (header.match(/<TableHead[\s>]/g) ?? []).length;
  const m = src.match(/colSpan=\{(\d+)\}/);
  assert.ok(m, "找不到组头的 colSpan");
  assert.equal(Number(m![1]), cols, `表头 ${cols} 列，组头 colSpan 是 ${m![1]}`);
});

test("卡片组头横跨整行，且不依赖 Tailwind 生成的类", () => {
  // col-span-full 全仓只此一处会用到，Tailwind 扫不到就不生成，
  // 表现是样式静默失效、组头被挤进第一格，右边留一大块空白（初版就是这样）。
  const src = readFileSync(
    new URL("../app/apps/page.tsx", import.meta.url), "utf-8");
  assert.match(src, /gridColumn:\s*"1 \/ -1"/, "组头没有横跨整行的样式");
  assert.ok(!src.includes('className="col-span-full'),
    "又用回了 col-span-full——它依赖 Tailwind 扫描，失效时不报错");
});

test("显示创建日期，与区块内排序一致", () => {
  const src = readFileSync(new URL("../app/apps/page.tsx", import.meta.url), "utf-8");
  assert.match(src, /new Date\(app\.created_at\)\.toLocaleDateString\(\)/);
});

test("cards use explicit detail links and chat actions support pointer, keyboard and touch", () => {
  const page = readFileSync(new URL("../app/apps/page.tsx", import.meta.url), "utf8");
  const card = page.match(/<Card\s[^>]*>/)?.[0];
  assert.ok(card);
  assert.doesNotMatch(card, /onClick|cursor-pointer/);
  for (const style of ["hover:bg-primary/5", "hover:border-primary/40", "hover:shadow-lg"]) {
    assert.ok(card.includes(style), style);
  }
  assert.equal(page.split("{detailsAction(app)}").length - 1, 2);
  assert.match(page, /href=\{`\/apps\/\$\{app.id\}`\}/);
  assert.match(page, /editable \? Edit : Eye/);
  assert.match(page, /<MessageCircle[^>]*\/>\s*<span>\{t\("chatAction"\)\}<\/span>/);
  const css = readFileSync(new URL("../app/apps/employees.module.css", import.meta.url), "utf8");
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(css, /:focus-within \[data-chat-action\] span/);
});
