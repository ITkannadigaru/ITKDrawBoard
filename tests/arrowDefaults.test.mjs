import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let resetArrowheadsOnToolChange;
let defaultArrowheads;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
    ssr: { noExternal: ["@excalidraw/excalidraw"] },
    plugins: [{
      name: "mock-excalidraw-store-action",
      enforce: "pre",
      resolveId: (id) => id === "@excalidraw/excalidraw" ? "\0test-excalidraw" : null,
      load: (id) => id === "\0test-excalidraw"
        ? 'export const CaptureUpdateAction = { NEVER: "NEVER" };'
        : null,
    }],
  });
  ({ resetArrowheadsOnToolChange, defaultArrowheads } = await server.ssrLoadModule("/src/arrowDefaults.ts"));
});

after(async () => {
  await server?.close();
});

test("arrow defaults reset on tool entry but respect edits while the tool stays active", () => {
  let listener;
  let unsubscribed = false;
  const updates = [];
  const api = {
    getAppState: () => ({ activeTool: { type: "selection" } }),
    onChange: (callback) => {
      listener = callback;
      return () => { unsubscribed = true; };
    },
    updateScene: (update) => { updates.push(update); },
  };
  const unsubscribe = resetArrowheadsOnToolChange(api);
  const emit = (type, start, end, arrowType = "elbow") => listener([], {
    activeTool: { type },
    currentItemStartArrowhead: start,
    currentItemEndArrowhead: end,
    currentItemArrowType: arrowType,
  }, {});

  emit("arrow", "arrow", "circle");
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].appState, defaultArrowheads);
  assert.equal(updates[0].captureUpdate, "NEVER");
  emit("arrow", "diamond", "bar");
  assert.equal(updates.length, 1);
  emit("selection", "diamond", "bar");
  emit("arrow", "diamond", "bar");
  assert.equal(updates.length, 2);
  emit("selection", null, "triangle");
  emit("arrow", null, "triangle");
  assert.equal(updates.length, 2);
  emit("selection", null, "triangle", "round");
  emit("arrow", null, "triangle", "round");
  assert.equal(updates.length, 3);
  assert.equal(updates[2].appState.currentItemArrowType, "elbow");
  emit("arrow", null, "triangle", "sharp");
  assert.equal(updates.length, 3);
  unsubscribe();
  assert.equal(unsubscribed, true);
});
