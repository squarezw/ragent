import assert from "node:assert/strict";
import test from "node:test";
import { mount, run } from "./helpers/chatRunPageHarness.ts";
import type { ChatRunSnapshot } from "../types/chat-run.ts";
test("actual Chat page restores history and partial once, then replaces assistant on terminal replay", async () => {
  const page = mount({ active: [run()] });
  await page.settle();
  let list = page.find("MessageList");
  assert.ok(list);
  assert.equal(list.props.messages.length, 1);
  assert.equal(list.props.streamingMessage, "partial");
  assert.equal(list.props.streamingAppId, 7);
  assert.deepEqual(page.calls.apps, ["7"]);
  page.emit(run({ status: "completed", cursor: 3, answer: "finished" }));
  page.emit(run({ status: "completed", cursor: 3, answer: "finished" }));
  list = page.find("MessageList");
  assert.equal(list?.props.messages.length, 2);
  assert.equal(list?.props.messages[1].content, "finished");
  assert.equal(list?.props.messages[1].appId, 7);
});
test("actual page navigation/new chat/unmount only detach while Stop explicitly requests stop", async () => {
  const page = mount({ active: [run()] });
  await page.settle();
  await page.find("ChatInputComposite")?.props.onStop();
  assert.equal(page.calls.stop, 1);
  page.events["ragent:new-conversation"]();
  page.render();
  assert.ok(page.find("WelcomeView"));
  assert.equal(page.calls.stop, 1);
  await page.settle();
  assert.ok(page.find("WelcomeView"));
  page.unmount();
  assert.equal(page.calls.stop, 1);
  assert.ok(page.calls.detach > 0);
});
test("workspace switch drops old view and stale updates without requesting cancellation", async () => {
  const page = mount({ active: [run()] });
  await page.settle();
  page.changeTenant(4);
  assert.ok(page.find("WelcomeView"));
  assert.equal(page.calls.stop, 0);
});
test("explicit URL session opens history but remembered completed runs do not reopen", async () => {
  const explicit = mount({ active: [], search: "?session_id=42" });
  await explicit.settle();
  assert.match(explicit.calls.history[0], /42\/details/);
  const completed = mount({
    remembered: { "scope:1:3": JSON.stringify({ run_id: "r1", session_id: "11" }) },
  });
  await completed.settle();
  assert.ok(completed.find("WelcomeView"));
  assert.equal(completed.calls.history.length, 0);
});
test("new conversation while entry discovery is in flight cannot be stolen by late recovery", async () => {
  let resolve!: (runs: ChatRunSnapshot[]) => void;
  const pending = new Promise<ChatRunSnapshot[]>((done) => {
    resolve = done;
  });
  const page = mount({ activePromise: pending });
  page.events["ragent:new-conversation"]();
  page.render();
  resolve([run()]);
  await page.settle();
  assert.ok(page.find("WelcomeView"));
  assert.equal(page.calls.history.length, 0);
});

test("restored employee is selected after a late app catalog arrives", async () => {
  const page = mount({ active: [run()], lateApps: true });
  await page.settle();
  assert.equal(page.calls.apps.length, 0);
  page.readyApps();
  assert.deepEqual(page.calls.apps, ["7"]);
});

test("a completed lost-response lookup does not automatically reopen history", async () => {
  const page = mount({ active: [run({ status: "completed" })] });
  await page.settle();
  assert.ok(page.find("WelcomeView"));
  assert.equal(page.calls.history.length, 0);
});
test("a session-only history pointer does not reopen a finished conversation", async () => {
  const page = mount({ remembered: { "scope:1:3": JSON.stringify({ session_id: "11" }) } });
  await page.settle();
  assert.ok(page.find("WelcomeView"));
  assert.equal(page.calls.history.length, 0);
});

test("failed live and replayed snapshots retain partial text and expose the safe error on that turn", async () => {
  const page = mount({ active: [run()] });
  await page.settle();
  const failed = run({
    status: "failed",
    cursor: 4,
    answer: "partial answer",
    error: { code: "CHAT_STREAM_FAILED", message: "DeepSeek HTTP 400: unsupported image input" },
  });
  page.emit(failed);
  page.emit(failed);
  const messages = page.find("MessageList")?.props.messages;
  assert.equal(messages.length, 2);
  assert.equal(messages[1].content, "partial answer");
  assert.equal(messages[1].error, "DeepSeek HTTP 400: unsupported image input");
  assert.equal(page.find("MessageList")?.props.isStreaming, false);
});

test("initial failed snapshot with no answer still exposes the failure", async () => {
  const page = mount({
    search: "?session_id=11",
    active: [
      run({ status: "failed", answer: "", error: { code: "MODEL_RESPONSE_TIMEOUT", message: "" } }),
    ],
  });
  await page.settle();
  const messages = page.find("MessageList")?.props.messages;
  assert.equal(messages.at(-1).content, "");
  assert.match(messages.at(-1).error, /modelResponseTimeout/);
});

test("history failures stay attached to each detail and never mark a successful answer", async () => {
  const page = mount({
    search: "?session_id=11",
    details: [
      {
        id: 1,
        question: "first",
        answer: "partial",
        error: { code: "CHAT_STREAM_FAILED", message: "DeepSeek HTTP 400" },
      },
      {
        id: 2,
        question: "second",
        answer: "",
        error: { code: "MODEL_ENDPOINT_UNREACHABLE", message: "" },
      },
      { id: 3, question: "third", answer: "success" },
    ],
  });
  await page.settle();
  const messages = page.find("MessageList")?.props.messages;
  assert.equal(messages[1].detail_id, 1);
  assert.equal(messages[1].content, "partial");
  assert.match(messages[1].error, /DeepSeek HTTP 400/);
  assert.equal(messages[3].detail_id, 2);
  assert.match(messages[3].error, /modelEndpointUnreachable/);
  assert.equal(messages[5].error, undefined);
});

test("cancelled and successful runs never inherit a failed error notice", async () => {
  for (const status of ["completed", "cancelled"] as const) {
    const page = mount({ active: [run()] });
    await page.settle();
    page.emit(run({ status, error: { code: "CHAT_STREAM_FAILED", message: "stale" } }));
    assert.equal(page.find("MessageList")?.props.messages.at(-1).error, undefined);
  }
});

test("a plain HTTP 402 stays visible in the conversation as a credit error", async () => {
  const page = mount({ startError: { response: { status: 402, data: { detail: "余额不足" } } } });
  await page.settle();
  page.find("WelcomeView")!.props.onInputChange("hi");
  page.render();
  await page.find("WelcomeView")!.props.onSend();
  page.render();
  assert.equal(page.find("MessageList")!.props.messages.at(-1).error, "insufficientBalance");
});

test("historical replies retain the employee for each turn including unassigned turns", async () => {
  const page = mount({ search: "?session_id=42", details: [
    { id: 1, question: "one", answer: "first", appId: 8 },
    { id: 2, question: "two", answer: "second", appId: null },
    { id: 3, question: "three", answer: "legacy" },
  ] });
  await page.settle();
  const replies = page.find("MessageList")?.props.messages.filter((message: { role: string }) => message.role === "assistant");
  assert.deepEqual(Array.from(replies, (message: { appId: number | null }) => message.appId), [8, null, 7]);
});

test("switching and reloading restore independent unsent drafts including the blank chat", async () => {
  const page = mount({ search: "?session_id=11" });
  await page.settle();
  page.find("ChatInputComposite")!.props.onInputChange("first draft");
  page.navigate("22");
  await page.settle();
  assert.equal(page.find("ChatInputComposite")!.props.input, "");
  page.find("ChatInputComposite")!.props.onInputChange("second draft");
  page.events["ragent:new-conversation"]();
  page.render();
  page.find("WelcomeView")!.props.onInputChange("blank draft");
  page.navigate("11");
  await page.settle();
  assert.equal(page.find("ChatInputComposite")!.props.input, "first draft");
  const reload = mount({ remembered: Object.fromEntries(page.storage) });
  await reload.settle();
  assert.equal(reload.find("ChatInputComposite")!.props.input, "first draft");
  reload.navigate("22");
  await reload.settle();
  assert.equal(reload.find("ChatInputComposite")!.props.input, "second draft");
  reload.events["ragent:new-conversation"]();
  reload.render();
  assert.equal(reload.find("WelcomeView")!.props.input, "blank draft");
});

test("session history remains available when active run lookup is offline", async () => {
  const page = mount({ search: "?session_id=42", activeError: new Error("offline"),
    details: [{ id: 1, question: "old question", answer: "saved answer" }] });
  await page.settle();
  assert.equal(page.find("MessageList")!.props.messages.at(-1).content, "saved answer");
});

test("switching concurrent runs isolates late events and leaves both running", async () => {
  const other = run({ session_id: "22", run_id: "second", answer: "second reply" });
  const page = mount({ search: "?session_id=11", active: [run(), other] });
  await page.settle();
  const firstCallback = page.captureUpdate()!;
  page.navigate("22");
  await page.settle();
  firstCallback(run({ answer: "late first reply" }));
  page.render();
  assert.equal(page.find("MessageList")!.props.streamingMessage, "second reply");
  page.navigate("11");
  await page.settle();
  assert.equal(page.find("MessageList")!.props.streamingMessage, "partial");
  assert.equal(page.calls.stop, 0);
});

test("reopening a session before admission completes reconnects the accepted turn", async () => {
  let accept!: (snapshot: ChatRunSnapshot) => void;
  const startPromise = new Promise<ChatRunSnapshot>((resolve) => { accept = resolve; });
  const page = mount({ search: "?session_id=11", startPromise });
  await page.settle();
  page.find("ChatInputComposite")!.props.onInputChange("question");
  page.render();
  const sending = page.find("ChatInputComposite")!.props.onSend();
  page.navigate("22");
  await page.settle();
  page.navigate("11");
  await page.settle();
  accept(run({ answer: "accepted in original session" }));
  await sending;
  await page.settle();
  assert.equal(page.find("MessageList")!.props.streamingMessage, "accepted in original session");
});

test("capacity rejection stays in its conversation and retries the exact submission once", async () => {
  const options: Parameters<typeof mount>[0] = {
    search: "?session_id=11",
    attachments: [{ filename: "notes.txt", type: "text/plain", content: "body", objectKey: "upload/1" }],
    startError: { response: { status: 503, data: { detail: { code: "CREDIT_OWNER_CAPACITY" } } } },
  };
  const page = mount(options);
  await page.settle();
  page.find("ChatInputComposite")!.props.onInputChange("read notes");
  page.render();
  await page.find("ChatInputComposite")!.props.onSend();
  await page.settle();
  const failed = page.find("MessageList")!.props.messages.at(-1);
  assert.ok(failed.retryId);
  assert.equal(failed.attachments[0].objectKey, "upload/1");
  page.navigate("22");
  await page.settle();
  assert.ok(page.find("MessageList")!.props.messages.every((m: { retryId?: string }) => !m.retryId));
  page.navigate("11");
  await page.settle();
  assert.equal(page.find("MessageList")!.props.messages.at(-1).retryId, failed.retryId);
  page.find("ChatInputComposite")!.props.onInputChange("next unsent thought");
  page.render();
  options.startError = undefined;
  let accept!: (snapshot: ChatRunSnapshot) => void;
  options.startPromise = new Promise(resolve => { accept = resolve; });
  const retry = page.find("MessageList")!.props.onRetryAdmission;
  const sending = retry(failed.retryId);
  await retry(failed.retryId);
  accept(run());
  await sending;
  await page.settle();
  assert.equal(page.calls.starts, 2);
  assert.deepEqual(page.calls.requests[1], page.calls.requests[0]);
  assert.equal(page.find("ChatInputComposite")!.props.input, "next unsent thought");
  const rows = page.find("MessageList")!.props.messages;
  assert.equal(rows.filter((m: {content: string}) => m.content === "read notes").length, 1);
  assert.ok(rows.every((m: { retryId?: string }) => !m.retryId));
});

test("retrying a rejected first message moves the next draft into the newly admitted session", async () => {
  const options: Parameters<typeof mount>[0] = { search: "?new=1",
    startError: { response: { status: 503, data: { detail: { code: "CREDIT_OWNER_CAPACITY" } } } } };
  const page = mount(options);
  await page.settle();
  page.find("WelcomeView")!.props.onInputChange("first");
  page.render();
  await page.find("WelcomeView")!.props.onSend();
  await page.settle();
  page.find("ChatInputComposite")!.props.onInputChange("second draft");
  page.render();
  const list = page.find("MessageList")!.props;
  options.startError = undefined;
  await list.onRetryAdmission(list.messages.at(-1).retryId);
  await page.settle();
  assert.equal(page.find("ChatInputComposite")!.props.input, "second draft");
  assert.equal(page.storage.get("ragent:chat-view:1:3:draft:11"), "second draft");
  assert.ok(!page.storage.has("ragent:chat-view:1:3:draft:new"));
});

test("reloading an acknowledged first submission opens its completed session without sending again", async () => {
  const page = mount({ search: "?new=1", historyState: {
    ragentChatScope: "ragent:chat-view:1:3", pendingNewRequest: "req1",
  }, active: [run({status: "completed", answer: "saved reply"})] });
  await page.settle();
  assert.equal(page.find("MessageList")!.props.messages.at(-1).content, "saved reply");
  assert.deepEqual(page.calls.activeLookups, [{sessionId: undefined, requestId: "req1"}]);
  assert.equal(page.calls.starts, 0);
  const fresh = mount({ search: "?new=1", active: [run()] });
  await fresh.settle();
  assert.ok(fresh.find("WelcomeView"));
});

test("binding warning appears once per conversation across replay, navigation and refresh", async () => {
  const warning = { skipped: { datasets: 3, skills: 0, tools: 0 } };
  const active = [run(), run({ session_id: "22", run_id: "r2" })];
  const page = mount({ active, search: "?session_id=11" });
  await page.settle();
  page.warn(null);
  assert.equal(page.calls.warnings, 0);
  page.warn(warning);
  page.warn(warning);
  assert.equal(page.calls.warnings, 1);
  page.navigate("22");
  await page.settle();
  page.warn(warning);
  assert.equal(page.calls.warnings, 2);
  page.navigate("11");
  await page.settle();
  page.warn(warning);
  assert.equal(page.calls.warnings, 2);
  const refreshed = mount({ active, search: "?session_id=11", remembered: Object.fromEntries(page.storage) });
  await refreshed.settle();
  refreshed.warn(warning);
  assert.equal(refreshed.calls.warnings, 0);
});

test("starting a new conversation allows another binding warning", async () => {
  const page = mount({ active: [run({ session_id: "22" })] });
  await page.settle();
  const warning = { skipped: { datasets: 1, skills: 0, tools: 0 } };
  page.warn(warning);
  assert.equal(page.calls.warnings, 1);
  page.events["ragent:new-conversation"]();
  page.render();
  page.find("WelcomeView")!.props.onInputChange("hi");
  page.render();
  await page.find("WelcomeView")!.props.onSend();
  page.render();
  page.warn(warning);
  page.warn(warning);
  assert.equal(page.calls.warnings, 2);
});
