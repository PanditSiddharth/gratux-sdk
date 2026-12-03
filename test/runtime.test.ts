import assert from "node:assert/strict";
import test from "node:test";

import { createExtensionApi } from "../src/runtime";
import { createState } from "../src/host";
import { Position, Range, Uri } from "../src/types";

interface Call {
  method: string;
  params: Record<string, unknown>;
}

const snapshot = {
  uri: "file:///home/u/demo.ts",
  path: "/home/u/demo.ts",
  languageId: "typescript",
  text: "export const answer = 42;\n",
  version: 1,
  dirty: false,
  selection: 0,
  selections: [],
};

function harness() {
  const calls: Call[] = [];
  const errors: string[] = [];
  const responses: Record<string, unknown> = {
    "editor.getState": snapshot,
    "workspace.info": { root: "/home/u", name: "u", folders: [{ path: "/home/u", name: "u" }] },
    "env.info": { appVersion: "0.1.0", sdkVersion: "1.0.0", platform: "android", arch: "aarch64" },
    "permissions.list": { declared: ["editor.read"], granted: ["editor.read"] },
    "terminal.create": { id: "t1", name: "Terminal", cwd: "/home/u", pid: 42, shellPath: "/bin/bash" },
  };
  const transport = {
    extensionId: "acme.test",
    callSync(method: string, params: Record<string, unknown> = {}) {
      calls.push({ method, params });
      return responses[method] ?? null;
    },
    post(method: string, params: Record<string, unknown> = {}) {
      calls.push({ method, params });
      switch (method) {
        case "window.showMessage":
          return Promise.resolve({ item: "OK" });
        case "window.showQuickPick":
          return Promise.resolve({ index: 0 });
        case "editor.save":
          return Promise.resolve({ saved: true });
        case "window.setStatusBarItem":
          return Promise.resolve({ ok: true });
        case "permissions.request":
          return Promise.resolve({ granted: true });
        case "terminal.read":
          return Promise.resolve("$ node demo.js\n42\n");
        case "fs.readFileBytes":
        case "android.readDocumentBytes":
          return Promise.resolve("AP8=");
        default:
          return Promise.resolve({ ok: true });
      }
    },
    log(_level: string, message: string) {
      errors.push(message);
    },
  };
  const state = createState();
  const created = createExtensionApi({
    extensionId: "acme.test",
    token: "secret",
    manifest: { id: "acme.test", name: "Test", __extensionPath: "/ext/acme.test" },
    transport,
    state,
    log(_level: string, message: string) {
      errors.push(message);
    },
  });
  return { calls, errors, state, api: created.api, context: created.context, internal: created.internal };
}

test("editor.getText uses the native document snapshot", () => {
  const { api } = harness();
  assert.equal(api.editor.getText(), snapshot.text);
  assert.equal(api.editor.getActiveDocument()?.languageId, "typescript");
});

test("executeCommand routes through the native command registry", async () => {
  const { api, calls } = harness();
  const result = await api.commands.executeCommand("workbench.action.save");
  assert.deepEqual(result, { ok: true });
  const call = calls.find((entry) => entry.method === "commands.execute");
  assert.equal(call?.params.id, "workbench.action.save");
});

test("registerCommand stores a handler and unregisters it", () => {
  const { api, state } = harness();
  let runs = 0;
  const registration = api.commands.registerCommand("demo.run", () => {
    runs++;
    return "done";
  });
  assert.equal(typeof state.commands["demo.run"], "function");
  assert.equal((state.commands["demo.run"] as () => string)(), "done");
  assert.equal(runs, 1);
  registration.dispose();
  assert.equal(state.commands["demo.run"], undefined);
});

test("status bar items are pushed only while visible", () => {
  const { api, calls } = harness();
  const item = api.window.createStatusBarItem();
  item.text = "42 words";
  assert.equal(calls.filter((entry) => entry.method === "window.setStatusBarItem").length, 0);
  item.show();
  const push = calls.filter((entry) => entry.method === "window.setStatusBarItem").at(-1);
  assert.equal(push?.params.text, "42 words");
  assert.equal(push?.params.visible, true);
  item.hide();
  assert.equal(calls.filter((entry) => entry.method === "window.setStatusBarItem").at(-1)?.params.visible, false);
});

test("terminal objects use the native session id", async () => {
  const { api, calls } = harness();
  const terminal = api.terminal.createTerminal({ name: "Runner" });
  assert.equal(terminal.id, "t1");
  assert.equal(terminal.pid, 42);
  assert.equal(await terminal.read(), "$ node demo.js\n42\n");
  await terminal.execute("node demo.js");
  const execute = calls.find((entry) => entry.method === "terminal.execute");
  assert.equal(execute?.params.id, "t1");
  assert.equal(execute?.params.command, "node demo.js");
});

test("permissions are read from the native grant list", () => {
  const { api } = harness();
  assert.equal(api.permissions.check("editor.read"), true);
  assert.equal(api.permissions.check("terminal.execute"), false);
  assert.deepEqual(api.permissions.getGranted(), ["editor.read"]);
});

test("context follows the manifest extension path", () => {
  const { context } = harness();
  assert.equal(context.extensionPath, "/ext/acme.test");
  assert.equal(context.asAbsolutePath("dist/extension.js"), "/ext/acme.test/dist/extension.js");
});

test("binary workspace and picked-document reads preserve byte values", async () => {
  const { api, calls } = harness();
  assert.deepEqual(Array.from(await api.fs.readFileBytes("/home/u/doc.pdf")), [0, 255]);
  assert.deepEqual(Array.from(await api.android.readDocumentBytes("content://documents/1")), [0, 255]);
  assert.equal(calls.find((entry) => entry.method === "fs.readFileBytes")?.params.path, "/home/u/doc.pdf");
  assert.equal(
    calls.find((entry) => entry.method === "android.readDocumentBytes")?.params.uri,
    "content://documents/1",
  );
});

test("permissions.request asks the host for a declared permission", async () => {
  const { api, calls } = harness();
  assert.equal(await api.permissions.request("editor.read"), true);
  assert.deepEqual(
    calls.find((entry) => entry.method === "permissions.request")?.params,
    { permission: "editor.read" },
  );
});

test("webview asset URIs resolve only inside the extension package", () => {
  const { errors, state, internal } = harness();
  let assetUri = "";
  state.webviewViews["demo.view"] = {
    provider: {
      resolveWebviewView(view) {
        assetUri = view.webview.asWebviewUri("/ext/acme.test/media/player.js").toString();
      },
    },
  };
  internal.resolveWebviewView("demo.view", {});
  assert.equal(assetUri, "https://gratux.extension/acme.test/media/player.js");

  state.webviewViews["demo.view"] = {
    provider: {
      resolveWebviewView(view) {
        view.webview.asWebviewUri("../secret.js");
      },
    },
  };
  internal.resolveWebviewView("demo.view", {});
  assert.match(errors.at(-1) ?? "", /cannot escape the extension package/);
});

test("Uri, Position and Range helpers keep offsets consistent", () => {
  const uri = Uri.parse("file:///home/u/my%20file.ts");
  assert.equal(uri.scheme, "file");
  assert.equal(uri.fsPath, "/home/u/my file.ts");
  assert.equal(Uri.joinPath(uri, "dist", "extension.js").path, "/home/u/my file.ts/dist/extension.js");

  const range = new Range(new Position(1, 2), new Position(3, 4));
  assert.equal(range.start.line, 1);
  assert.equal(range.end.character, 4);
  assert.equal(range.isEmpty, false);
});
