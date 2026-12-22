import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let storage;

function fakeDatabase() {
  const data = new Map();
  let failKey = null;
  const indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {
          close() {},
          transaction() {
            const writes = new Map();
            let aborted = false;
            const transaction = {
              objectStore() {
                return {
                  put(value, key) {
                    if (key === failKey) throw new Error("storage full");
                    writes.set(key, structuredClone(value));
                  },
                  get(key) {
                    return { result: structuredClone(data.get(key)) };
                  },
                };
              },
              abort() { aborted = true; },
            };
            queueMicrotask(() => {
              if (aborted) transaction.onabort?.();
              else {
                for (const [key, value] of writes) data.set(key, value);
                transaction.oncomplete?.();
              }
            });
            return transaction;
          },
        };
        request.onsuccess();
      });
      return request;
    },
  };
  return { indexedDB, data, failOn: (key) => { failKey = key; } };
}

before(async () => {
  server = await createServer({ configFile: false, logLevel: "silent", server: { middlewareMode: true }, appType: "custom" });
  storage = await server.ssrLoadModule("/src/sceneStorage.ts");
});
after(async () => { await server?.close(); });

test("board and template restore commits together and preserves page trash", async () => {
  const db = fakeDatabase();
  globalThis.indexedDB = db.indexedDB;
  const board = {
    activePageId: "page",
    pages: [{ id: "page", name: "Page", scene: null }],
    trash: [{ id: "old", name: "Deleted", scene: null, deletedAt: 12 }],
  };
  const templates = [{ id: "t", name: "Template", scene: "{}" }];
  await storage.saveBoardAndTemplates(board, templates);
  assert.deepEqual(await storage.loadSavedBoard(), board);
  assert.deepEqual(await storage.loadSavedTemplates(), templates);
});

test("a synchronous template write failure aborts the board write too", async () => {
  const db = fakeDatabase();
  globalThis.indexedDB = db.indexedDB;
  const existing = { activePageId: "old", pages: [{ id: "old", name: "Old", scene: null }] };
  const replacement = { activePageId: "new", pages: [{ id: "new", name: "New", scene: null }] };
  await storage.saveBoard(existing);
  db.failOn("templates-v1");
  await assert.rejects(storage.saveBoardAndTemplates(replacement, []), /storage full/);
  assert.deepEqual(await storage.loadSavedBoard(), existing);
  assert.equal(db.data.has("templates-v1"), false);
});
