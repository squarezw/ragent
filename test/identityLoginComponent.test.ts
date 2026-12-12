import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
function fixture(methods = { phoneRegistration: true, phoneLogin: true, emailRegistration: false, emailLogin: false },
  credential = "password", register = false, username = "alice", settingsLoading = false) {
  const submitted: any[] = [];
  const buttons: any[] = [];
  const forms: any[] = [];
  const assigned: any[] = [];
  let effect: any;
  const module = { exports: {} as any };
  let stateIndex = 0;
  const primitive = (tag: string) => (props: any) =>
    React.createElement(
      tag,
      {
        ...(props.id ? { id: props.id } : {}),
        ...(props.className ? { className: props.className } : {}),
      },
      props.children
    );
  const mocks: any = {
    react: {
      ...React,
      useRef: () => ({ current: null }),
      useEffect: (fn: any) => {
        effect ??= fn;
      },
      useState: (initial: any) => {
        const i = stateIndex++;
        const value =
          i === 9 ? methods : i === 8 ? credential : i === 0 && register ? "register" : i === 16
            ? "fixture-csrf"
            : initial && typeof initial === "object" && "username" in initial
              ? { ...initial, username, password: "secret-pass", email: "alice@example.org", emailCode: "123456", confirmPassword: "secret-pass" }
              : initial;
        return [value, () => {}];
      },
    },
    "react/jsx-runtime": Object.fromEntries(Object.entries(require("react/jsx-runtime")).map(([key, value]) => [key,
      typeof value === "function" ? (type: any, props: any, ...args: any[]) => {
        if (type === "form") forms.push(props);
        return (value as any)(type, props, ...args);
      } : value,
    ])),
    "@/hooks/useSystemSettings": {
      useSystemSettings: () => ({
        loading: settingsLoading,
        platformName: "RAgent",
        platformSubtitle: "existing subtitle",
      }),
    },
    "@/lib/htmlSanitizer": { renderTemplate: () => "" },
    "next-intl": { useTranslations: () => (key: string) => key },
    "next/link": { default: primitive("a") },
    "@/components/LocaleSwitcher": { default: primitive("div") },
    "@/lib/cloudbaseClient": {},
    "@/lib/identityInteraction": {
      interactionPath: (uid: string) => "/interaction/" + uid,
      submitIdentityInteraction: async (...args: any[]) => {
        submitted.push(args);
        return "/auth/resume";
      },
    },
  };
  mocks["@/components/ui/button"] = {
    Button: (props: any) => {
      buttons.push(props);
      return React.createElement(
        "button",
        { className: props.className, disabled: props.disabled },
        props.children
      );
    },
  };
  for (const [path, names] of Object.entries({
    alert: ["Alert", "AlertDescription"],
    checkbox: ["Checkbox"],
    input: ["Input"],
    label: ["Label"],
    card: ["Card", "CardContent", "CardDescription", "CardHeader", "CardTitle"],
    tabs: ["Tabs", "TabsContent", "TabsList", "TabsTrigger"],
  }))
    mocks["@/components/ui/" + path] = Object.fromEntries(
      names.map((name) => [name, primitive(name === "Input" ? "input" : "div")])
    );
  mocks["lucide-react"] = new Proxy({}, { get: () => primitive("i") });
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(new URL("../components/login-page.tsx", import.meta.url), "utf8"),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }
    ).outputText,
    {
      module,
      exports: module.exports,
      require: (id: string) => {
        if (!(id in mocks)) throw Error("Unexpected component import " + id);
        return mocks[id];
      },
      window: { location: { assign: (url: string) => assigned.push(url) } },
      localStorage: {
        setItem: () => {
          throw Error("Central login must not write local token");
        },
      },
      TextEncoder,
      setTimeout,
      clearTimeout,
      fetch: async () => ({
        ok: true,
        json: async () => ({ csrf: "fixture-csrf", cloudbaseEnvId: "env" }),
      }),
    }
  );
  const html = renderToStaticMarkup(
    React.createElement(module.exports.LoginPage, {
      siteConfig: { icpNumber: "", icpBeianUrl: "" },
      interactionUid: "uid",
    })
  );
  return { html, buttons, forms, submitted, assigned, effect };
}
test("central mode reuses original login form layout and submits issuer interaction instead of local login", async () => {
  const central = fixture();
  for (const label of [
    "phoneSignIn",
    "passwordLogin",
    "phoneSmsTab",
    "register",
    "username",
    "password",
  ])
    assert.ok(central.html.includes(label));
  const login = central.buttons.find((b: any) => b.children === "loginButton");
  assert.ok(login);
  assert.equal(login.type, "submit");
  let prevented = false;
  await central.forms[0].onSubmit({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(central.submitted[0][0], "uid");
  assert.equal(central.submitted[0][2].password, "secret-pass");
  assert.deepEqual(central.assigned, ["/auth/resume"]);
});

test("email-only registration sends verification code and credentials, while login sends only email and password", async () => {
  const methods = { phoneRegistration: false, phoneLogin: false, emailRegistration: true, emailLogin: true };
  const login = fixture(methods, "password", false, "alice@example.org");
  assert.ok(!login.html.includes("phoneSmsTab"));
  await login.forms[0].onSubmit({ preventDefault() {} });
  const credentials = login.submitted[0][2];
  assert.equal(credentials.email, "alice@example.org");
  assert.equal(credentials.password, "secret-pass");
  assert.equal("code" in credentials, false);
  assert.equal("username" in credentials, false);
  const registration = fixture(methods, "password", true);
  const button = registration.buttons.find((item: any) => item.children === "registerButton");
  assert.ok(button && !button.disabled);
  await button.onClick();
  const body = registration.submitted[0][2];
  assert.equal(body.code, "123456");
  assert.equal(body.username, "alice");
  assert.equal(body.email, "alice@example.org");
});

test("settings loading keeps the credentials form visible and blocks submission", async () => {
  const page = fixture(undefined, "password", false, "alice", true);
  assert.ok(page.html.includes("preparingLogin"));
  assert.ok(page.html.includes('id="username"') && page.html.includes('id="password"'));
  assert.ok(page.buttons.find((button: any) => button.type === "submit").disabled);
  await page.forms[0].onSubmit({ preventDefault() {} });
  assert.equal(page.submitted.length, 0);
});
