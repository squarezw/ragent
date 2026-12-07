import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

test("remount restores a reader at the top and follows new content only after jumping", () => {
  const storage = new Map<string, string>();
  let onResize = () => {};
  let jumpVisible = false;
  const react = {
    useRef: (current: unknown) => ({ current }),
    useState: () => [false, (value: boolean) => { jumpVisible = value; }],
    useCallback: (fn: unknown) => fn,
  };
  const exports: Record<string, any> = {};
  runInNewContext(ts.transpileModule(
    readFileSync(new URL("../app/chat/hooks/useMessageScroll.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
  ).outputText, {
    exports, require: () => react,
    ResizeObserver: class {
      constructor(cb: () => void) { onResize = cb; }
      observe() {}
      disconnect() {}
    },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  class Viewport extends EventTarget {
    clientHeight = 200;
    scrollHeight = 1000;
    top = 0;
    get scrollTop() { return this.top; }
    set scrollTop(top: number) { this.top = Math.min(top, this.scrollHeight - this.clientHeight); }
  }
  const viewport = new Viewport();
  function open(key: string) {
    const hook = exports.useMessageScroll(key);
    return { close: hook.messagesContainerRef(viewport), jump: hook.scrollToBottom };
  }
  const first = open("A");
  assert.equal(viewport.scrollTop, 800);
  viewport.scrollTop = 0;
  viewport.dispatchEvent(new Event("scroll"));
  assert.equal(jumpVisible, true);
  first.close();
  const second = open("B");
  assert.equal(viewport.scrollTop, 800);
  viewport.scrollHeight += 100;
  // The previous automatic scroll event can arrive before the resize observer.
  viewport.dispatchEvent(new Event("scroll"));
  onResize();
  assert.equal(viewport.scrollTop, 900);
  second.close();
  const restored = open("A");
  assert.equal(viewport.scrollTop, 0);
  viewport.scrollHeight += 500;
  onResize();
  assert.equal(viewport.scrollTop, 0);
  restored.jump();
  assert.equal(jumpVisible, false);
  assert.equal(viewport.scrollTop, 1400);
  viewport.scrollHeight += 200;
  onResize();
  assert.equal(viewport.scrollTop, 1600);
  restored.close();
  assert.equal(storage.has("A"), false);
});
