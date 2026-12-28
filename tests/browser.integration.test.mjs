import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, resolve, sep } from "node:path";
import { test } from "node:test";

const buildDir = process.env.ITKDRAW_INTEGRATION_DIR;
const chromePath = process.env.ITKDRAW_CHROME_PATH;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("board saves bound arrows and restores a backup alongside existing pages", {
  skip: !buildDir || !chromePath ? "Set ITKDRAW_INTEGRATION_DIR and ITKDRAW_CHROME_PATH to run browser integration." : false,
  timeout: 110_000,
}, async () => {
  const root = resolve(buildDir);
  const mimeTypes = {
    ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
    ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
    ".woff2": "font/woff2", ".excalidrawlib": "application/json",
  };
  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const path = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
      if (!path.startsWith(`${root}${sep}`)) throw new Error("Invalid path");
      const body = await readFile(path);
      res.writeHead(200, { "content-type": mimeTypes[extname(path)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/`;
  const profile = await mkdtemp(resolve(tmpdir(), "itkdraw-browser-test-"));
  const chrome = spawn(chromePath, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1400,900", url,
  ], { stdio: "ignore" });
  let socket;
  try {
    let port;
    for (let attempt = 0; attempt < 100 && !port; attempt++) {
      try {
        port = Number((await readFile(resolve(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]);
      } catch {
        await sleep(100);
      }
    }
    assert.ok(port, "Chrome did not start its debugging endpoint");
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const target = targets.find((entry) => entry.type === "page" && entry.url.startsWith(url));
    assert.ok(target, "The isolated test page did not open");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, "open");
    let sequence = 0;
    const pending = new Map();
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      const callback = pending.get(message.id);
      if (callback) {
        pending.delete(message.id);
        callback(message);
      }
    });
    const command = (method, params = {}) => new Promise((resolve) => {
      const id = ++sequence;
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
    await command("Page.enable");
    const reload = async () => {
      const loaded = new Promise((resolve) => {
        const listener = (event) => {
          if (JSON.parse(event.data).method === "Page.loadEventFired") {
            socket.removeEventListener("message", listener);
            resolve();
          }
        };
        socket.addEventListener("message", listener);
      });
      await command("Page.reload");
      await loaded;
    };
    const evaluate = async (expression) => {
      const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.error || result.result?.exceptionDetails) throw new Error(JSON.stringify(result.error ?? result.result.exceptionDetails));
      return result.result.result.value;
    };
    const waitFor = async (expression) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await evaluate(expression)) return;
        await sleep(100);
      }
      throw new Error(`Timed out waiting for ${expression}`);
    };
    const click = async (x, y) => {
      await command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      await command("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    };
    const drag = async (x, y, endX, endY) => {
      await command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
      for (let step = 1; step <= 10; step++) {
        await command("Input.dispatchMouseEvent", {
          type: "mouseMoved", x: x + (endX - x) * step / 10, y: y + (endY - y) * step / 10, button: "left", buttons: 1,
        });
      }
      await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: endX, y: endY, button: "left", buttons: 0, clickCount: 1 });
    };
    const readBoard = `(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("itk-architecture-studio");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const board = await new Promise((resolve, reject) => {
        const request = db.transaction("scene").objectStore("scene").get("pages-v1");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return board;
    })()`;
    await command("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await waitFor('!!document.querySelector("input[aria-label=Rectangle]") && document.body.innerText.includes("Saved locally")');
    await evaluate('document.querySelector("input[aria-label=Rectangle]").click()');
    await drag(400, 220, 530, 310);
    await evaluate('document.querySelector("input[aria-label=Rectangle]").click()');
    await drag(750, 220, 880, 310);
    await click(400, 260);
    await waitFor('[...document.querySelectorAll("button")].some((button) => button.textContent === "Connect to shape")');
    await evaluate('[...document.querySelectorAll("button")].find((button) => button.textContent === "Connect to shape").click()');
    assert.equal(await evaluate('document.querySelector("input[aria-label=Arrow]").checked'), true);
    await drag(530, 265, 750, 265);
    await waitFor(`(async () => { const board = await ${readBoard}; const page = board?.pages.find((page) => page.id === board.activePageId); return !!page?.scene && JSON.parse(page.scene).elements.some((e) => e.type === "arrow" && e.startBinding && e.endBinding); })()`);
    await reload();
    await waitFor('!!document.querySelector("input[aria-label=Rectangle]") && document.body.innerText.includes("Saved locally")');
    const board = await evaluate(readBoard);
    const arrow = JSON.parse(board.pages[0].scene).elements.find((element) => element.type === "arrow");
    assert.ok(arrow?.startBinding?.elementId && arrow?.endBinding?.elementId, "Arrow bindings must survive reload");
    assert.equal(arrow.elbowed, true, "New arrows should default to elbow style");
    assert.equal(arrow.startArrowhead, null);
    assert.equal(arrow.endArrowhead, "triangle");

    await waitFor('[...document.querySelectorAll("button")].some((button) => button.textContent === "Export")');
    await evaluate(`(() => {
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => { window.__testBackup = blob; return create(blob); };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() { if (!this.download?.startsWith("itkdraw-backup")) click.call(this); };
      [...document.querySelectorAll("button")].find((button) => button.textContent === "Export").click();
    })()`);
    await waitFor('[...document.querySelectorAll("button")].some((button) => button.textContent.trim() === "Download editable backup")');
    await evaluate('[...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Download editable backup").click()');
    await waitFor("!!window.__testBackup");
    assert.equal(await evaluate("!!window.__testBackup"), true);
    await waitFor('![...document.querySelectorAll("button")].some((button) => button.textContent.trim() === "Download editable backup")');
    await evaluate('[...document.querySelectorAll("button")].find((button) => button.textContent === "Export").click()');
    await waitFor('!!document.querySelector(\'input[aria-label="Select an ITKDraw backup"]\')');
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Select an ITKDraw backup"]');
      const files = new DataTransfer();
      files.items.add(new File([window.__testBackup], "backup.json", { type: "application/json" }));
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await waitFor(`(async () => (await ${readBoard}).pages.length === 2)()`);
    const restored = await evaluate(readBoard);
    assert.equal(restored.pages[0].id, board.pages[0].id);
    assert.notEqual(restored.pages[1].id, board.pages[0].id);
    assert.equal(JSON.parse(restored.pages[1].scene).elements.filter((element) => element.type === "arrow").length, 1);

    await evaluate('[...document.querySelectorAll("button")].find((button) => button.textContent === "Manage").click()');
    await waitFor('!!document.querySelector(".page-manager__thumbnail img")');
    await evaluate('document.querySelector(".page-manager__actions button[aria-label^=Duplicate]").click()');
    await waitFor(`(async () => (await ${readBoard}).pages.length === 3)()`);
    await evaluate('window.confirm = () => true; document.querySelector("button[aria-label=\\"Delete current page\\"]").click()');
    await waitFor(`(async () => (await ${readBoard}).trash?.length === 1)()`);
    await evaluate('[...document.querySelectorAll(".page-manager__trash button")].find((button) => button.textContent === "Restore").click()');
    await waitFor(`(async () => { const board = await ${readBoard}; return board.pages.length === 3 && board.trash?.length === 0; })()`);

    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search pages"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "(imported");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor('document.querySelectorAll(".page-manager__item").length === 1');
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search pages"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);

    await click(400, 260);
    await waitFor('!!document.querySelector(\'button[aria-label="Purple background color"]\')');
    await evaluate('document.querySelector(\'button[aria-label="Purple background color"]\').click()');
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x: 450, y: 260, button: "left", clickCount: 2 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: 450, y: 260, button: "left", clickCount: 2 });
    await waitFor('!!document.querySelector(".excalidraw-wysiwyg")');
    await command("Input.insertText", { text: "Source label" });
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await click(400, 260);
    await waitFor('!!document.querySelector(\'button[aria-label="Drag right connection handle"]\')');
    const handle = await evaluate(`(() => {
      const rect = document.querySelector('button[aria-label="Drag right connection handle"]').getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: handle.x, y: handle.y });
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x: handle.x, y: handle.y, button: "left", buttons: 1, clickCount: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: 735, y: 265, button: "left", buttons: 1 });
    await waitFor('!!document.querySelector(".quick-connect__snap")');
    assert.equal(await evaluate('Number(document.querySelector(".quick-connect__snap").getAttribute("cx"))'), 750);
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: 735, y: 265, button: "left", buttons: 0, clickCount: 1 });
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return elements.filter((element) => element.type === "arrow" && element.endBinding?.elementId === ${JSON.stringify(arrow.endBinding.elementId)}).length >= 2;
    })()`);
    await click(400, 260);
    await waitFor('!!document.querySelector(\'button[aria-label="Drag top connection handle"]\')');
    const topHandle = await evaluate(`(() => {
      const rect = document.querySelector('button[aria-label="Drag top connection handle"]').getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    await click(topHandle.x, topHandle.y);
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return elements.some((element) => element.customData?.itkQuickPlaceholder);
    })()`);
    const clickedCopy = await evaluate(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      const target = elements.find((element) => element.customData?.itkQuickPlaceholder);
      return { target, arrow: elements.find((element) => element.type === "arrow" && element.endBinding?.elementId === target.id), text: elements.find((element) => element.type === "text" && element.containerId === target.id) };
    })()`);
    assert.ok(clickedCopy.target.y < 220);
    assert.equal(clickedCopy.target.backgroundColor, "#e5dbff");
    assert.equal(clickedCopy.text.text, "Source label");
    assert.equal(clickedCopy.arrow.startBinding.elementId, arrow.startBinding.elementId);
    await evaluate('document.querySelector(\'[data-testid="button-undo"]\').click()');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return !elements.some((element) => element.id === ${JSON.stringify(clickedCopy.target.id)} && !element.isDeleted);
    })()`);
    await click(400, 260);
    await waitFor('!!document.querySelector(\'button[aria-label="Drag top connection handle"]\')');
    await evaluate('document.querySelector(\'button[aria-label="Drag top connection handle"]\').focus()');
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return elements.some((element) => element.customData?.itkQuickPlaceholder && element.id !== ${JSON.stringify(clickedCopy.target.id)} && !element.isDeleted);
    })()`);
    await evaluate('document.querySelector(\'[data-testid="button-undo"]\').click()');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      return !JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements.some((element) => element.customData?.itkQuickPlaceholder && !element.isDeleted);
    })()`);
    await click(400, 260);
    await waitFor('!!document.querySelector(\'button[aria-label="Drag right connection handle"]\')');
    await drag(handle.x, handle.y, 1000, 400);
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return elements.some((element) => element.customData?.itkQuickPlaceholder);
    })()`);
    const connected = await evaluate(`(async () => {
      const board = await ${readBoard};
      return JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
    })()`);
    const copy = connected.find((element) => element.customData?.itkQuickPlaceholder);
    const quickArrow = connected.find((element) => element.type === "arrow" && element.endBinding?.elementId === copy.id);
    const source = connected.find((element) => element.id === quickArrow.startBinding.elementId);
    assert.equal(copy.width, source.width);
    assert.equal(copy.height, source.height);
    assert.equal(copy.backgroundColor, "#e5dbff");
    assert.equal(copy.backgroundColor, source.backgroundColor);
    assert.deepEqual(copy.roundness, source.roundness);
    assert.ok(connected.some((element) => element.type === "text" && element.containerId === copy.id && element.text === "Source label"));
    assert.equal(quickArrow.elbowed, true);
    for (const id of [source.id, copy.id]) {
      assert.ok(connected.find((element) => element.id === id).boundElements.some((binding) => binding.id === quickArrow.id));
    }
    await evaluate('document.querySelector(\'[data-testid="button-undo"]\').click()');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return !elements.some((element) => element.id === ${JSON.stringify(copy.id)} && !element.isDeleted) && !elements.some((element) => element.id === ${JSON.stringify(quickArrow.id)} && !element.isDeleted);
    })()`);
    await evaluate('document.querySelector(\'[data-testid="button-redo"]\').click()');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return elements.some((element) => element.id === ${JSON.stringify(copy.id)} && !element.isDeleted) && elements.some((element) => element.id === ${JSON.stringify(quickArrow.id)} && !element.isDeleted);
    })()`);
    await click(copy.x + copy.width / 2, copy.y);
    await waitFor('[...document.querySelectorAll("button")].some((button) => button.textContent === "Replace with icon")');
    await evaluate('[...document.querySelectorAll("button")].find((button) => button.textContent === "Replace with icon").click()');
    await waitFor('document.body.innerText.includes("Choose an icon to replace the rectangle")');
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search icons"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Kubernetes Pod");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor('[...document.querySelectorAll(".teaching-studio__icon-result strong")].some((item) => item.textContent === "Kubernetes Pod")');
    await evaluate('[...document.querySelectorAll(".teaching-studio__icon-result")].find((button) => button.querySelector("strong")?.textContent === "Kubernetes Pod").click()');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      const anchor = elements.find((element) => element.id === ${JSON.stringify(copy.id)});
      return anchor?.customData?.itkIconAnchor && elements.some((element) => element.type === "image" && element.groupIds.some((id) => anchor.groupIds.includes(id)));
    })()`);
    const replacement = await evaluate(`(async () => {
      const board = await ${readBoard};
      return JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
    })()`);
    assert.equal(replacement.find((element) => element.id === quickArrow.id).endBinding.elementId, copy.id);
    assert.ok(replacement.some((element) => element.type === "text" && element.containerId === copy.id && element.text === "Source label"));
    await evaluate('document.querySelector(".teaching-studio__close").click()');
    await evaluate('document.querySelector(\'[data-testid="button-undo"]\').click()');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      return JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements.find((element) => element.id === ${JSON.stringify(copy.id)})?.customData?.itkQuickPlaceholder;
    })()`);
    await evaluate('document.querySelector(\'[data-testid="button-redo"]\').click()');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      return JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements.find((element) => element.id === ${JSON.stringify(copy.id)})?.customData?.itkIconAnchor;
    })()`);
    await reload();
    await waitFor('!!document.querySelector("input[aria-label=Rectangle]") && document.body.innerText.includes("Saved locally")');
    const reloaded = await evaluate(`(async () => {
      const board = await ${readBoard};
      return JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
    })()`);
    assert.equal(reloaded.find((element) => element.id === quickArrow.id).endBinding.elementId, copy.id);
    const restoredAnchor = reloaded.find((element) => element.id === copy.id);
    const restoredImage = reloaded.find((element) => element.type === "image" && element.groupIds.some((id) => restoredAnchor.groupIds.includes(id)));
    await click(restoredImage.x + restoredImage.width * 0.25, restoredImage.y + restoredImage.height * 0.25);
    await waitFor('!!document.querySelector(\'button[aria-label="Drag bottom connection handle"]\')');
    const iconHandle = await evaluate(`(() => {
      const rect = document.querySelector('button[aria-label="Drag bottom connection handle"]').getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    await drag(iconHandle.x, iconHandle.y, 1080, 650);
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return elements.some((element) => element.type === "arrow" && element.startBinding?.elementId === ${JSON.stringify(copy.id)} && element.endBinding);
    })()`);
    const iconCopy = await evaluate(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      const arrow = elements.find((element) => element.type === "arrow" && element.startBinding?.elementId === ${JSON.stringify(copy.id)} && element.endBinding);
      const target = elements.find((element) => element.id === arrow.endBinding.elementId);
      return { arrow, target, image: elements.find((element) => element.type === "image" && element.groupIds.some((id) => target.groupIds.includes(id))) };
    })()`);
    assert.ok(iconCopy.target.customData.itkIconAnchor);
    assert.ok(iconCopy.image.fileId);
    await waitFor('!!document.querySelector(\'[role="dialog"][aria-label="Choose connected icon"]\')');
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search connected icons"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Kubernetes Deployment");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor('!!document.querySelector(\'button[aria-label="Choose Kubernetes Deployment"]\')');
    await evaluate('document.querySelector(\'button[aria-label="Choose Kubernetes Deployment"]\').click()');
    await waitFor('!document.querySelector(\'[role="dialog"][aria-label="Choose connected icon"]\')');
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      const anchor = elements.find((element) => element.id === ${JSON.stringify(iconCopy.target.id)});
      return elements.some((element) => element.type === "image" && element.fileId !== ${JSON.stringify(iconCopy.image.fileId)} && element.groupIds.some((id) => anchor.groupIds.includes(id)));
    })()`);
    const changedCopy = await evaluate(`(async () => {
      const board = await ${readBoard};
      const elements = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene).elements;
      return { arrow: elements.find((element) => element.id === ${JSON.stringify(iconCopy.arrow.id)}),
        anchor: elements.find((element) => element.id === ${JSON.stringify(iconCopy.target.id)}) };
    })()`);
    assert.equal(changedCopy.arrow.endBinding.elementId, iconCopy.target.id);
    assert.ok(changedCopy.anchor.boundElements.some((binding) => binding.id === iconCopy.arrow.id));
    await waitFor('!!document.querySelector(\'button[aria-label="Drag right connection handle"]\')');
    const doubleClickPoint = await evaluate(`(() => {
      const left = document.querySelector('button[aria-label="Drag left connection handle"]').getBoundingClientRect();
      const right = document.querySelector('button[aria-label="Drag right connection handle"]').getBoundingClientRect();
      return { x: (left.x + left.width / 2 + right.x + right.width / 2) / 2, y: left.y + left.height / 2 };
    })()`);
    await click(doubleClickPoint.x, doubleClickPoint.y);
    await command("Input.dispatchMouseEvent", { type: "mousePressed", ...doubleClickPoint, button: "left", clickCount: 2 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", ...doubleClickPoint, button: "left", clickCount: 2 });
    await waitFor('!!document.querySelector(\'[role="dialog"][aria-label="Choose connected icon"]\')');
    await evaluate('[...document.querySelectorAll(".quick-icon-picker button")].find((button) => button.textContent === "Keep the same icon").click()');
    await waitFor('!document.querySelector(".quick-icon-picker")');

    await waitFor('!!document.querySelector(".library-toolbar button")');
    assert.equal(await evaluate('!!document.querySelector(".teaching-studio__toggle")'), false);
    await evaluate('document.querySelector(\'.library-toolbar button[aria-label="Templates"]\').click()');
    await waitFor('!!document.querySelector("#library-tab-templates")');
    await waitFor('!!document.querySelector("#library-templates")');
    assert.equal(await evaluate('!!document.querySelector("#library-icons")'), false);
    await evaluate('document.querySelector(\'.library-toolbar button[aria-label="Icons"]\').click()');
    await waitFor('!!document.querySelector("#library-icons")');
    assert.equal(await evaluate('document.querySelector(".teaching-studio__header h1").textContent'), "Icons");
    assert.ok(await evaluate('document.querySelector(".teaching-studio__panel").getBoundingClientRect().left < window.innerWidth / 4'));

    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search icons"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "vpc");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor('[...document.querySelectorAll(".teaching-studio__icon-result strong")].some((item) => item.textContent === "VPC")');
    const firstVpc = process.env.ITKDRAW_TEST_AWS === "1" ? "Amazon VPC - Virtual private cloud VPC" : "VPC";
    await waitFor(`document.querySelector(".teaching-studio__icon-result strong")?.textContent === ${JSON.stringify(firstVpc)}`);
    await evaluate(`(() => {
      const card = [...document.querySelectorAll(".teaching-studio__icon-result")].find((button) => button.textContent.includes("VPC")).parentElement;
      card.querySelector(".teaching-studio__favorite").click();
    })()`);
    assert.equal(await evaluate('document.querySelector(".teaching-studio__icon-result strong").textContent'), firstVpc);
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search icons"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    assert.deepEqual(await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search icons"]');
      input.focus();
      return {
        autoCapitalize: input.getAttribute("autocapitalize"),
        autoComplete: input.getAttribute("autocomplete"),
        autoCorrect: input.getAttribute("autocorrect"),
        spellCheck: input.spellcheck,
      };
    })()`), { autoCapitalize: "none", autoComplete: "off", autoCorrect: "off", spellCheck: false });
    await command("Input.insertText", { text: "pv" });
    await waitFor('!![...document.querySelectorAll(".teaching-studio__icon-result")].find((button) => button.textContent.includes("Kubernetes Persistent Volume"))');
    await command("Input.insertText", { text: "c" });
    await waitFor('!![...document.querySelectorAll(".teaching-studio__icon-result")].find((button) => button.textContent.includes("Kubernetes Persistent Volume Claim"))');
    assert.equal(await evaluate('document.querySelector(\'input[aria-label="Search icons"]\').value'), "pvc");
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search icons"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);

    const dragButton = async (selector, x, y) => {
      const start = await evaluate(`(() => {
        const element = ${selector};
        if (!element) throw new Error("Drag source not found");
        element.scrollIntoView({ block: "nearest" });
        const rect = element.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      })()`);
      await drag(start.x, start.y, x, y);
    };
    const currentElements = `(async () => {
      const board = await ${readBoard};
      const page = board.pages.find((entry) => entry.id === board.activePageId);
      return page.scene ? JSON.parse(page.scene).elements : [];
    })()`;
    if (process.env.ITKDRAW_TEST_DEVICON === "1") {
      await evaluate(`(() => {
        const category = document.querySelector('select[aria-label="Filter icons by category"]');
        category.value = "Development";
        category.dispatchEvent(new Event("change", { bubbles: true }));
        const input = document.querySelector('input[aria-label="Search icons"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "python");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      await waitFor('!!document.querySelector(\'[data-icon-id="local-devicon:python-original.svg"] img\')');
      assert.equal(await evaluate('document.querySelector(\'[data-icon-id="local-devicon:python-original.svg"] strong\').textContent'), "Python");
      assert.ok(await evaluate('[...document.querySelectorAll("[data-icon-id^=\\"local-devicon:python-\\"]")].length > 1'), "Distinct Python variants should remain available");
      const beforeDevicon = await evaluate(`(async () => (await ${currentElements}).length)()`);
      await dragButton('document.querySelector(\'[data-icon-id="local-devicon:python-original.svg"]\')', 850, 580);
      await waitFor(`(async () => (await ${currentElements}).length > ${beforeDevicon})()`);
      const inserted = await evaluate(`(async () => (await ${currentElements}).some((element) => element.type === "image" && element.fileId))()`);
      assert.equal(inserted, true, "Devicon SVG should be embedded as an image");
      assert.equal(await evaluate(`(async () => (await ${currentElements}).some((element) => element.type === "text" && element.text === "Python"))()`), true);
      await evaluate(`(() => {
        const category = document.querySelector('select[aria-label="Filter icons by category"]');
        category.value = "All categories";
        category.dispatchEvent(new Event("change", { bubbles: true }));
        const input = document.querySelector('input[aria-label="Search icons"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
    }
    const beforeIcon = await evaluate(`(async () => (await ${currentElements}).length)()`);
    await dragButton('document.querySelector(".teaching-studio__icon-result")', 850, 580);
    await waitFor(`(async () => (await ${currentElements}).length > ${beforeIcon})()`);
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search icons"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Kubernetes Pod");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor('!![...document.querySelectorAll(".teaching-studio__icon-result strong")].find((item) => item.textContent === "Kubernetes Pod")');
    const oldIds = await evaluate(`(async () => (await ${currentElements}).map((element) => element.id))()`);
    await dragButton('[...document.querySelectorAll(".teaching-studio__icon-result")].find((button) => button.querySelector("strong")?.textContent === "Kubernetes Pod")', 850, 450);
    await waitFor(`(async () => (await ${currentElements}).some((element) => !${JSON.stringify(oldIds)}.includes(element.id) && element.type === "image" && element.customData?.itkIconAnchor))()`);
    const directIcon = await evaluate(`(async () => (await ${currentElements}).find((element) => !${JSON.stringify(oldIds)}.includes(element.id) && element.type === "image" && element.customData?.itkIconAnchor))()`);
    await evaluate('document.querySelector(".teaching-studio__close").click()');
    await click(850, 450);
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x: 850, y: 450, button: "left", clickCount: 2 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: 850, y: 450, button: "left", clickCount: 2 });
    await waitFor('!!document.querySelector(\'input[aria-label="Search connected icons"]\')');
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search connected icons"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Kubernetes Deployment");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor('!!document.querySelector(\'button[aria-label="Choose Kubernetes Deployment"]\')');
    await evaluate('document.querySelector(\'button[aria-label="Choose Kubernetes Deployment"]\').click()');
    await waitFor(`(async () => (await ${currentElements}).find((element) => element.id === ${JSON.stringify(directIcon.id)})?.fileId !== ${JSON.stringify(directIcon.fileId)})()`);
    const changedDirect = await evaluate(`(async () => {
      const elements = await ${currentElements};
      const anchor = elements.find((element) => element.id === ${JSON.stringify(directIcon.id)});
      return elements.filter((element) => element.groupIds.some((id) => anchor.groupIds.includes(id)) && element.type === "text").map((element) => element.text);
    })()`);
    assert.ok(changedDirect.some((label) => label.replace(/\s+/g, " ") === "Kubernetes Deployment"));
    assert.ok(!changedDirect.some((label) => label.replace(/\s+/g, " ") === "Kubernetes Pod"));
    await evaluate('document.querySelector(\'[data-testid="button-undo"]\').click()');
    await waitFor(`(async () => (await ${currentElements}).find((element) => element.id === ${JSON.stringify(directIcon.id)})?.fileId === ${JSON.stringify(directIcon.fileId)})()`);
    await evaluate('document.querySelector(\'[data-testid="button-redo"]\').click()');
    await waitFor(`(async () => (await ${currentElements}).find((element) => element.id === ${JSON.stringify(directIcon.id)})?.fileId !== ${JSON.stringify(directIcon.fileId)})()`);
    await command("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (let tap = 0; tap < 2; tap++) {
      await command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 850, y: 450 }] });
      await command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await waitFor('!!document.querySelector(\'input[aria-label="Search connected icons"]\')');
    await evaluate('[...document.querySelectorAll(".quick-icon-picker button")].find((button) => button.textContent === "Keep the same icon").click()');
    await command("Emulation.setTouchEmulationEnabled", { enabled: false });
    await evaluate('document.querySelector(\'.library-toolbar button[aria-label="Templates"]\').click()');
    await waitFor('!!document.querySelector("#library-tab-templates")');

    await evaluate('document.querySelector("#library-tab-templates").click()');
    await dragButton('[...document.querySelectorAll("#library-templates button")].find((button) => button.textContent.trim() === "AI system")', 900, 590);
    await waitFor(`(async () => (await ${currentElements}).some((element) => element.type === "text" && element.text === "User prompt"))()`);
    await dragButton('[...document.querySelectorAll("#library-templates button")].find((button) => button.textContent.trim() === "AI system")', 1100, 590);
    await waitFor(`(async () => (await ${currentElements}).filter((element) => element.type === "text" && element.text === "User prompt").length === 2)()`);
    const starterPositions = await evaluate(`(async () => (await ${currentElements}).filter((element) => element.type === "text" && element.text === "User prompt").map(({ x, y }) => ({ x, y })))()`);
    assert.ok(starterPositions[1].x > starterPositions[0].x, "Templates should be placed at the drop position");
    assert.equal(starterPositions[1].y, starterPositions[0].y);
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Template name"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Drag test");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Save current page as template").click();
    })()`);
    await waitFor('!!document.querySelector(\'select[aria-label="Saved architecture templates"]\')');
    const beforeSaved = await evaluate(`(async () => (await ${currentElements}).length)()`);
    await dragButton('[...document.querySelectorAll("#library-templates button")].find((button) => button.textContent.trim() === "Insert on this page")', 900, 650);
    await waitFor(`(async () => (await ${currentElements}).length > ${beforeSaved})()`);
    await dragButton('[...document.querySelectorAll("#library-templates button")].find((button) => button.textContent.trim() === "GitOps CI/CD delivery")', 950, 650);
    await waitFor(`(async () => (await ${currentElements}).some((element) => element.customData?.architectureTemplateConnector))()`);
    await evaluate('document.querySelector(".teaching-studio__close").click()');
    await click(400, 260);
    await waitFor('!!document.querySelector(\'button[aria-label="Drag right connection handle"]\')');
    await evaluate('document.querySelector(\'.library-toolbar button[aria-label="Templates"]\').click()');
    await waitFor('!!document.querySelector(\'input[aria-label="Template name"]\')');
    await evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Template name"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Selected architecture");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Save selection as template").click();
    })()`);
    await waitFor('!![...document.querySelectorAll(\'select[aria-label="Saved architecture templates"] option\')].find((option) => option.textContent === "Selected architecture")');
    const savedSelection = await evaluate(`(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("itk-architecture-studio");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const templates = await new Promise((resolve, reject) => {
        const request = db.transaction("scene").objectStore("scene").get("templates-v1");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return JSON.parse(templates.find((template) => template.name === "Selected architecture").scene).elements;
    })()`);
    assert.ok(savedSelection.some((element) => element.type === "rectangle"));
    assert.ok(savedSelection.some((element) => element.type === "text" && element.text === "Source label"));
    assert.ok(!savedSelection.some((element) => element.type === "arrow"), "Unselected connectors should not be included");

    await waitFor(`(() => {
      const img = document.querySelector('button[aria-label="Add saved template Selected architecture"] img');
      return !!img && img.complete && img.naturalWidth > 0;
    })()`);
    const savedId = await evaluate('document.querySelector(\'select[aria-label="Saved architecture templates"]\').value');
    await evaluate('window.confirm = () => true; [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Update from selection").click()');
    await waitFor(`(async () => {
      const db = await new Promise((resolve) => { const request = indexedDB.open("itk-architecture-studio"); request.onsuccess = () => resolve(request.result); });
      const templates = await new Promise((resolve) => { const request = db.transaction("scene").objectStore("scene").get("templates-v1"); request.onsuccess = () => resolve(request.result); });
      db.close();
      const template = templates.find((item) => item.id === ${JSON.stringify(savedId)});
      const elements = template && JSON.parse(template.scene).elements;
      return !!elements && elements.some((element) => element.text === "Source label") &&
        !elements.some((element) => element.id === ${JSON.stringify(savedSelection[0].id)});
    })()`);
    const beforeCard = await evaluate(`(async () => (await ${currentElements}).length)()`);
    await evaluate('document.querySelector(\'button[aria-label="Add saved template Selected architecture"]\').click()');
    await waitFor(`(async () => (await ${currentElements}).length > ${beforeCard})()`);

    const firstCode = '  <h1>ನಮಸ್ಕಾರ</h1>\n\tprint("hello")\n';
    await evaluate('document.querySelector(\'.library-toolbar button[aria-label="Code block"]\').click()');
    await waitFor('!!document.querySelector(\'[role="dialog"] textarea[aria-label="Code"]\')');
    await evaluate(`(() => {
      const language = document.querySelector('select[aria-label="Code language"]');
      language.value = "HTML";
      language.dispatchEvent(new Event("change", { bubbles: true }));
      const input = document.querySelector('textarea[aria-label="Code"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(input, ${JSON.stringify(firstCode)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
      [...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent.trim() === "Add to canvas").click();
    })()`);
    await waitFor(`(async () => (await ${currentElements}).some((element) => element.customData?.itkCodeBlock?.code === ${JSON.stringify(firstCode)}))()`);
    await waitFor('!!document.querySelector(\'.library-toolbar button[aria-label="Edit code block"]\')');
    const toolbarButtons = await evaluate(`[...document.querySelectorAll(".library-toolbar button")].map((button) => {
      const bounds = button.getBoundingClientRect();
      return { label: button.getAttribute("aria-label"), title: button.getAttribute("title"), width: bounds.width, height: bounds.height };
    })`);
    assert.deepEqual(toolbarButtons.map(({ label }) => label), ["Icons", "Templates", "Code block", "Edit code block"]);
    assert.ok(toolbarButtons.every((button) => button.title && button.width <= 40 && button.height <= 40), "Toolbar icons should stay compact and labeled");
    await evaluate('document.querySelector(\'.library-toolbar button[aria-label="Edit code block"]\').click()');
    await waitFor('!!document.querySelector(\'[role="dialog"] textarea[aria-label="Code"]\')');
    assert.equal(await evaluate('document.querySelector(\'textarea[aria-label="Code"]\').value'), firstCode);
    assert.equal(await evaluate('document.querySelector(\'select[aria-label="Code language"]\').value'), "HTML");
    await evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value) => { window.__copiedCode = value; } } })`);
    await evaluate('[...document.querySelectorAll(\'[role="dialog"] button\')].find((button) => button.textContent.trim() === "Copy code").click()');
    await waitFor("window.__copiedCode !== undefined");
    assert.equal(await evaluate("window.__copiedCode"), firstCode);
    const updatedCode = 'def greet():\n    return "hello"\n';
    await evaluate(`(() => {
      const language = document.querySelector('select[aria-label="Code language"]');
      language.value = "Python";
      language.dispatchEvent(new Event("change", { bubbles: true }));
      const input = document.querySelector('textarea[aria-label="Code"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(input, ${JSON.stringify(updatedCode)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
      [...document.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent.trim() === "Save changes").click();
    })()`);
    await waitFor(`(async () => (await ${currentElements}).some((element) => element.customData?.itkCodeBlock?.language === "Python" && element.customData.itkCodeBlock.code === ${JSON.stringify(updatedCode)}))()`);
    const updatedArtwork = await evaluate(`(async () => {
      const board = await ${readBoard};
      const scene = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene);
      const image = scene.elements.find((element) => element.customData?.itkCodeBlockImage);
      return await (await fetch(scene.files[image.fileId].dataURL)).text();
    })()`);
    assert.ok(updatedArtwork.includes("def greet()"), "Updated artwork should contain the edited code");
    await waitFor('!!document.querySelector(\'button[aria-label="Resize code block right"]\')');
    const artworkIsVisible = async () => {
      const bounds = await evaluate(`(() => {
        const left = document.querySelector('button[aria-label="Resize code block left"]').getBoundingClientRect();
        const right = document.querySelector('button[aria-label="Resize code block right"]').getBoundingClientRect();
        const top = document.querySelector('button[aria-label="Resize code block top"]').getBoundingClientRect();
        const bottom = document.querySelector('button[aria-label="Resize code block bottom"]').getBoundingClientRect();
        return { x: left.x + left.width / 2, y: top.y + top.height / 2, width: right.x - left.x, height: bottom.y - top.y };
      })()`);
      await sleep(500);
      const screenshot = await command("Page.captureScreenshot");
      return evaluate(`(async () => {
        const image = new Image();
        image.src = "data:image/png;base64,${screenshot.result.data}";
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const b = ${JSON.stringify(bounds)};
        const pixels = context.getImageData(Math.max(0, Math.floor(b.x)), Math.max(0, Math.floor(b.y)),
          Math.min(Math.floor(b.width), canvas.width - Math.max(0, Math.floor(b.x))),
          Math.min(Math.floor(b.height), canvas.height - Math.max(0, Math.floor(b.y)))).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 170 && pixels[i] > pixels[i + 1] * 1.4 && pixels[i] > pixels[i + 2] * 1.2) count++;
        return count > 5;
      })()`);
    };
    assert.ok(await artworkIsVisible(), "Edited code block artwork should be visible immediately");
    const handleBounds = await evaluate(`(() => {
      const bounds = document.querySelector('button[aria-label="Resize code block right"]').getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    })()`);
    const beforeResize = await evaluate(`(async () => (await ${currentElements}).find((element) => element.customData?.itkCodeBlock))()`);
    await drag(handleBounds.x, handleBounds.y, handleBounds.x + 80, handleBounds.y);
    await waitFor(`(async () => (await ${currentElements}).find((element) => element.id === ${JSON.stringify(beforeResize.id)})?.width > ${beforeResize.width + 10})()`);
    const afterResize = await evaluate(`(async () => (await ${currentElements}).find((element) => element.id === ${JSON.stringify(beforeResize.id)}))()`);
    assert.equal(afterResize.height, beforeResize.height, "Side resize should not change height");
    const bottomBounds = await evaluate(`(() => {
      const bounds = document.querySelector('button[aria-label="Resize code block bottom"]').getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    })()`);
    await drag(bottomBounds.x, bottomBounds.y, bottomBounds.x, bottomBounds.y + 60);
    await waitFor(`(async () => (await ${currentElements}).find((element) => element.id === ${JSON.stringify(beforeResize.id)})?.height > ${beforeResize.height + 10})()`);
    const resized = await evaluate(`(async () => (await ${currentElements}).find((element) => element.id === ${JSON.stringify(beforeResize.id)}))()`);
    assert.equal(resized.width, afterResize.width, "Bottom resize should not change width");
    assert.ok(await artworkIsVisible(), "Resized code block artwork should be visible");
    await reload();
    await waitFor('!!document.querySelector("input[aria-label=Rectangle]") && document.body.innerText.includes("Saved locally")');
    const reloadedCode = await evaluate(`(async () => {
      const board = await ${readBoard};
      const scene = JSON.parse(board.pages.find((entry) => entry.id === board.activePageId).scene);
      return { data: scene.elements.find((element) => element.customData?.itkCodeBlock)?.customData.itkCodeBlock,
        width: scene.elements.find((element) => element.customData?.itkCodeBlock)?.width,
        height: scene.elements.find((element) => element.customData?.itkCodeBlock)?.height,
        image: scene.elements.some((element) => element.customData?.itkCodeBlockImage && scene.files[element.fileId]?.dataURL) };
    })()`);
    assert.equal(reloadedCode.data.code, updatedCode);
    assert.equal(reloadedCode.data.language, "Python");
    assert.equal(reloadedCode.image, true);
    assert.equal(reloadedCode.width, resized.width);
    assert.equal(reloadedCode.height, resized.height);
  } finally {
    socket?.close();
    chrome.kill("SIGTERM");
    if (chrome.exitCode === null && chrome.signalCode === null) await once(chrome, "exit");
    await new Promise((resolve) => server.close(resolve));
    await rm(profile, { recursive: true, force: true });
  }
});
