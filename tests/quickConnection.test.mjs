import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let freeDuplicatePosition;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
    ssr: { noExternal: ["@excalidraw/excalidraw"] },
    plugins: [{
      name: "mock-excalidraw",
      enforce: "pre",
      resolveId: (id) => id === "@excalidraw/excalidraw" ? "\0quick-connection-excalidraw" : null,
      load: (id) => id === "\0quick-connection-excalidraw" ? `
        export const CaptureUpdateAction = {};
        export const ROUNDNESS = {};
        export const convertToExcalidrawElements = () => [];
        export const newElementWith = () => {};
        export const getCommonBounds = (elements) => [
          Math.min(...elements.map((e) => e.x)),
          Math.min(...elements.map((e) => e.y)),
          Math.max(...elements.map((e) => e.x + e.width)),
          Math.max(...elements.map((e) => e.y + e.height))
        ];
      ` : null,
    }],
  });
  ({ freeDuplicatePosition } = await server.ssrLoadModule("/src/quickConnection.ts"));
});

after(async () => { await server?.close(); });

test("directional copies avoid existing objects", () => {
  const source = { id: "source", type: "rectangle", x: 0, y: 0, width: 100, height: 100, angle: 0, groupIds: [] };
  const first = freeDuplicatePosition([source], source, "right");
  assert.equal(first.x, 220);
  const obstacle = { ...source, id: "obstacle", x: first.x };
  const next = freeDuplicatePosition([source, obstacle], source, "right");
  assert.ok(next.x >= obstacle.x + obstacle.width + 12);
});
