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
  timeout: 45_000,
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
          type: "mouseMoved", x: x + (endX - x) * step / 10, y: y + (endY - y) * step / 10, buttons: 1,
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
    await command("Page.reload");
    await waitFor('!!document.querySelector("input[aria-label=Rectangle]") && document.body.innerText.includes("Saved locally")');
    const board = await evaluate(readBoard);
    const arrow = JSON.parse(board.pages[0].scene).elements.find((element) => element.type === "arrow");
    assert.ok(arrow?.startBinding?.elementId && arrow?.endBinding?.elementId, "Arrow bindings must survive reload");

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

    await evaluate('document.querySelector(".teaching-studio__toggle").click()');
    await waitFor('!!document.querySelector("#library-tab-templates")');
    await evaluate('document.querySelector("#library-tab-templates").click()');
    await waitFor('!!document.querySelector("#library-templates")');
    assert.equal(await evaluate('!!document.querySelector("#library-icons")'), false);
    await evaluate('document.querySelector("#library-tab-icons").click()');
    await waitFor('!!document.querySelector("#library-icons")');

    await evaluate('document.querySelector("#library-tab-templates").click()');
    await waitFor('!!document.querySelector("#library-templates button[draggable=true]")');
    await evaluate(`(() => {
      const canvas = document.querySelector("canvas.excalidraw__canvas.interactive");
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("application/x-itkdraw-starter-template", "AI system");
      const options = {
        bubbles: true,
        cancelable: true,
        dataTransfer,
        clientX: 1000,
        clientY: 600,
      };
      canvas.dispatchEvent(new DragEvent("dragover", options));
      canvas.dispatchEvent(new DragEvent("drop", options));
    })()`);
    await waitFor(`(async () => {
      const board = await ${readBoard};
      const page = board?.pages.find((page) => page.id === board.activePageId);
      return !!page?.scene && JSON.parse(page.scene).elements.some((element) => element.type === "text" && element.text === "User prompt");
    })()`);
    const droppedBoard = await evaluate(readBoard);
    const droppedPage = droppedBoard.pages.find((page) => page.id === droppedBoard.activePageId);
    assert.ok(
      JSON.parse(droppedPage.scene).elements.some((element) => element.type === "text" && element.text === "User prompt"),
      "Dragging a starter template onto the canvas must insert its diagram",
    );
  } finally {
    socket?.close();
    chrome.kill("SIGTERM");
    if (chrome.exitCode === null && chrome.signalCode === null) await once(chrome, "exit");
    await new Promise((resolve) => server.close(resolve));
    await rm(profile, { recursive: true, force: true });
  }
});
