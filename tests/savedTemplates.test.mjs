import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let duplicateTemplate;
let selectedTemplateElements;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
  });
  ({ duplicateTemplate, selectedTemplateElements } = await server.ssrLoadModule("/src/savedTemplates.ts"));
});

after(async () => {
  await server?.close();
});

test("template copies preserve relationships and image data without reusing IDs", () => {
  const common = { x: 10, y: 20, groupIds: ["group"], frameId: "frame", boundElements: null };
  const elements = [
    { ...common, id: "frame", type: "frame", frameId: null },
    { ...common, id: "box", type: "rectangle", boundElements: [{ id: "text", type: "text" }, { id: "arrow", type: "arrow" }] },
    { ...common, id: "text", type: "text", containerId: "box" },
    { ...common, id: "arrow", type: "arrow", startBinding: { elementId: "box", focus: 0, gap: 1 }, endBinding: null },
    { ...common, id: "image", type: "image", fileId: "file" },
  ];
  const files = { file: { id: "file", dataURL: "data:image/png;base64,abc", mimeType: "image/png", created: 1 } };
  const copy = duplicateTemplate(elements, files, { x: 30, y: -5 });
  const [frame, box, text, arrow, image] = copy.elements;
  assert.notEqual(box.id, "box");
  assert.equal(box.x, 40);
  assert.equal(box.y, 15);
  assert.equal(box.frameId, frame.id);
  assert.equal(text.containerId, box.id);
  assert.deepEqual(box.boundElements.map(({ id }) => id), [text.id, arrow.id]);
  assert.equal(arrow.startBinding.elementId, box.id);
  assert.equal(box.groupIds[0], text.groupIds[0]);
  assert.notEqual(box.groupIds[0], "group");
  assert.notEqual(image.fileId, "file");
  assert.equal(copy.files[0].id, image.fileId);
  assert.equal(copy.files[0].dataURL, files.file.dataURL);
  assert.equal(box.index, null);
  assert.notEqual(duplicateTemplate(elements, files, { x: 0, y: 0 }).elements[1].id, box.id);
});

test("template copies reject missing images and remove dangling bindings", () => {
  const common = { x: 0, y: 0, groupIds: [], frameId: null, boundElements: null };
  assert.throws(
    () => duplicateTemplate([{ ...common, id: "image", type: "image", fileId: "missing" }], {}, { x: 0, y: 0 }),
    /image is missing/i,
  );
  const { elements } = duplicateTemplate([
    { ...common, id: "arrow", type: "arrow", startBinding: { elementId: "outside" }, endBinding: null },
  ], {}, { x: 0, y: 0 });
  assert.equal(elements[0].startBinding, null);
});

test("selected templates include bound text and frame contents but not unrelated objects", () => {
  const common = { x: 0, y: 0, groupIds: [], frameId: null, boundElements: null };
  const elements = [
    { ...common, id: "frame", type: "frame" },
    { ...common, id: "box", type: "rectangle", frameId: "frame" },
    { ...common, id: "text", type: "text", containerId: "box" },
    { ...common, id: "other", type: "rectangle" },
    { ...common, id: "deleted", type: "rectangle", frameId: "frame", isDeleted: true },
  ];
  assert.deepEqual(selectedTemplateElements(elements, { frame: true }).map(({ id }) => id), ["frame", "box", "text"]);
  assert.deepEqual(selectedTemplateElements(elements, { box: true }).map(({ id }) => id), ["box", "text"]);
  assert.deepEqual(selectedTemplateElements(elements, {}).map(({ id }) => id), []);
});

test("a selected frame copies its icons and connectors without outside content", () => {
  const common = { x: 0, y: 0, groupIds: [], frameId: null, boundElements: null };
  const elements = [
    { ...common, id: "frame", type: "frame" },
    { ...common, id: "first", type: "image", frameId: "frame", fileId: "logo", boundElements: [{ id: "arrow", type: "arrow" }] },
    { ...common, id: "second", type: "rectangle", frameId: "frame", boundElements: [{ id: "arrow", type: "arrow" }] },
    { ...common, id: "arrow", type: "arrow", frameId: "frame", startBinding: { elementId: "first" }, endBinding: { elementId: "second" } },
    { ...common, id: "outside", type: "rectangle" },
  ];
  const selected = selectedTemplateElements(elements, { frame: true });
  const files = { logo: { id: "logo", dataURL: "data:image/png;base64,abc", mimeType: "image/png", created: 1 } };
  const copy = duplicateTemplate(selected, files, { x: 0, y: 0 });
  const [frame, first, second, arrow] = copy.elements;
  assert.equal(first.frameId, frame.id);
  assert.equal(arrow.startBinding.elementId, first.id);
  assert.equal(arrow.endBinding.elementId, second.id);
  assert.equal(first.fileId, copy.files[0].id);
  assert.equal(copy.elements.length, 4);
});
