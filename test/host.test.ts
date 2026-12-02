import assert from "node:assert/strict";
import test from "node:test";

import { buildDocument, createState, normaliseProviderResults } from "../src/host";

const payload = {
  uri: "file:///home/u/demo.js",
  path: "/home/u/demo.js",
  languageId: "javascript",
  text: "const a = 1;\nconst b = 2;\nconsole.log(a + b);\n",
  version: 3,
  line: 1,
  character: 8,
  offset: 19,
};

test("buildDocument exposes the real text and line helpers", () => {
  const document = buildDocument(payload) as any;
  assert.equal(document.lineCount, 4);
  assert.equal(document.getText(), payload.text);
  assert.equal(document.lineAt(0).text, "const a = 1;");
  assert.equal(document.offsetAt({ line: 1, character: 0 }), 13);
  assert.equal(document.positionAt(13).line, 1);
  assert.deepEqual(document.getText({ start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }), "const");
});

test("buildDocument exposes the workspace path and language id", () => {
  const document = buildDocument(payload) as any;
  assert.equal(document.uri.fsPath, "/home/u/demo.js");
  assert.equal(document.languageId, "javascript");
  assert.equal(document.fileName, "/home/u/demo.js");
});

test("normaliseProviderResults flattens arrays and completion lists", () => {
  assert.deepEqual(normaliseProviderResults("completion", [[{ label: "a" }], { items: [{ label: "b" }] }]), [
    { label: "a" },
    { label: "b" },
  ]);
  assert.deepEqual(normaliseProviderResults("hover", [undefined, { contents: "x" }]), [{ contents: "x" }]);
});

test("createState gives every extension isolated registries", () => {
  const first = createState();
  const second = createState();
  first.commands.demo = () => 1;
  assert.equal(Object.keys(second.commands).length, 0);
  assert.equal(Object.keys(second.providers).length, 0);
  assert.equal(Object.keys(second.listeners).length, 0);
});
