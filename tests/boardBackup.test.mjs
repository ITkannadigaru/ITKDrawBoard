import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let createBackup;
let parseBackup;
let mergeBackup;

const imageScene = JSON.stringify({
  type: "excalidraw",
  appState: {},
  elements: [{ id: "image", type: "image", fileId: "file", isDeleted: false, x: 0, y: 0, width: 10, height: 10 }],
  files: { file: { id: "file", dataURL: "data:image/png;base64,abc", mimeType: "image/png", created: 1 } },
});
const board = {
  pages: [{ id: "a", name: "Page 1", scene: imageScene }, { id: "b", name: "Blank", scene: null }],
  activePageId: "a",
  trash: [{ id: "c", name: "Old", scene: imageScene, deletedAt: 123 }],
};
const templates = [{ id: "t", name: "Architecture", scene: imageScene }];

before(async () => {
  server = await createServer({ configFile: false, logLevel: "silent", server: { middlewareMode: true }, appType: "custom" });
  ({ createBackup, parseBackup, mergeBackup } = await server.ssrLoadModule("/src/boardBackup.ts"));
});

after(async () => { await server?.close(); });

test("backup round trips pages, images, trash, and templates", () => {
  const parsed = parseBackup(createBackup(board, templates));
  assert.deepEqual(parsed.board, board);
  assert.deepEqual(parsed.templates, templates);
});

test("restore appends independent pages and templates with new IDs", () => {
  const restored = mergeBackup(board, templates, parseBackup(createBackup(board, templates)));
  assert.equal(restored.board.activePageId, "a");
  assert.equal(restored.board.pages.length, 4);
  assert.equal(restored.board.trash.length, 2);
  assert.equal(restored.templates.length, 2);
  assert.notEqual(restored.board.pages[2].id, board.pages[0].id);
  assert.notEqual(restored.templates[1].id, templates[0].id);
  assert.equal(restored.board.pages[2].name, "Page 1 (imported)");
  assert.equal(restored.templates[1].name, "Architecture (imported)");
  assert.equal(restored.board.pages[2].scene, imageScene);
});

test("rejects malformed, unsupported and incomplete backups without changing the original", () => {
  const original = JSON.stringify(board);
  assert.throws(() => parseBackup("{"), /JSON/);
  assert.throws(() => parseBackup(JSON.stringify({ format: "itkdraw-backup", version: 2 })), /supported/);
  const backup = JSON.parse(createBackup(board, templates));
  backup.board.pages[0].scene = JSON.stringify({ type: "excalidraw", appState: {}, elements: [{ id: "i", type: "image", fileId: "missing", x: 0, y: 0, width: 1, height: 1 }], files: {} });
  assert.throws(() => parseBackup(JSON.stringify(backup)), /missing an embedded image/);
  backup.board.pages[0].scene = imageScene;
  backup.board.pages[1].id = "a";
  assert.throws(() => parseBackup(JSON.stringify(backup)), /duplicate/);
  assert.equal(JSON.stringify(board), original);
});
