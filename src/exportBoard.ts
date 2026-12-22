import { exportToCanvas, exportToSvg, restore, serializeAsJSON } from "@excalidraw/excalidraw";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { SavedBoard } from "./sceneStorage";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import { jpegDimensions } from "./exportDimensions";

function getScenes(board: SavedBoard, api: ExcalidrawAPI, activeOnly = false) {
  if (api.getAppState().isLoading) throw new Error("Wait for the current page to finish loading.");
  const activeScene = serializeAsJSON(
    api.getSceneElementsIncludingDeleted(),
    api.getAppState(),
    api.getFiles(),
    "local",
  );
  const pages = activeOnly ? board.pages.filter((page) => page.id === board.activePageId) : board.pages;
  return pages.map((page) => {
    const data = page.id === board.activePageId ? activeScene : page.scene;
    const scene = data
      ? restore(JSON.parse(data) as Pick<ImportedDataState, "appState" | "elements" | "files">, null, null)
      : restore({ appState: { viewBackgroundColor: "#111318" }, elements: [], files: {} }, null, null);
    const elements = scene.elements.filter(
      (element): element is typeof element & NonDeletedExcalidrawElement => !element.isDeleted,
    );
    for (const element of elements) {
      if (element.type === "image" && (!element.fileId || !scene.files[element.fileId])) {
        throw new Error(`An image on "${page.name}" is unavailable. Wait for it to load and try again.`);
      }
    }
    return { name: page.name, elements, files: scene.files, appState: scene.appState };
  });
}

function safeFileName(name: string) {
  return Array.from(name, (character) =>
    character.charCodeAt(0) < 32 || /[<>:"/\\|?*]/.test(character) ? "-" : character,
  ).join("").trim() || "ITKDraw";
}

export async function exportCurrentJpeg(board: SavedBoard, api: ExcalidrawAPI) {
  const [scene] = getScenes(board, api, true);
  if (!scene) throw new Error("The current page could not be found.");
  if (!scene.elements.length) throw new Error("Add something to this page before exporting a JPEG.");
  const canvas = await exportToCanvas({
    ...scene,
    appState: { ...scene.appState, exportBackground: true, exportWithDarkMode: false },
    getDimensions: jpegDimensions,
    exportPadding: 20,
  });
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result: Blob | null) => {
      if (!result || result.type !== "image/jpeg") {
        reject(new Error("This browser could not create a JPEG image."));
      } else {
        resolve(result);
      }
    }, "image/jpeg", 0.95);
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeFileName(scene.name)}.jpg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function blankPageSvg(color: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 1200 800");
  const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  background.setAttribute("width", "1200");
  background.setAttribute("height", "800");
  background.setAttribute("fill", color);
  svg.appendChild(background);
  return svg;
}

async function waitForSvgImages(doc: Document) {
  await Promise.all([...doc.querySelectorAll("svg image")].map((element) => {
    const source = element.getAttribute("href") ?? element.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (!source) throw new Error("An image could not be prepared for PDF export.");
    return new Promise<void>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("An image could not be prepared for PDF export."));
      image.src = source;
    });
  }));
}

export async function printAllPages(board: SavedBoard, api: ExcalidrawAPI) {
  const scenes = getScenes(board, api);
  const pages: SVGSVGElement[] = [];
  for (const scene of scenes) {
    pages.push(scene.elements.length
      ? await exportToSvg({
          ...scene,
          appState: { ...scene.appState, exportBackground: true, exportWithDarkMode: false, exportScale: 1 },
          exportPadding: 20,
        })
      : blankPageSvg(scene.appState.viewBackgroundColor));
  }

  const frame = document.createElement("iframe");
  frame.title = "Print board pages";
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0";
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    const printWindow = frame.contentWindow;
    if (!doc || !printWindow || typeof printWindow.print !== "function") {
      throw new Error("Printing is unavailable in this app.");
    }
    doc.title = "ITKDraw Board";
    const style = doc.createElement("style");
    style.textContent = `
      @page { size: A4 landscape; margin: 10mm; }
      html, body { margin: 0; padding: 0; }
      .page { width: 100%; height: 188mm; break-after: page; page-break-after: always; }
      .page:last-child { break-after: auto; page-break-after: auto; }
      .page svg { display: block; width: 100%; height: 100%; }
    `;
    doc.head.appendChild(style);
    for (const svg of pages) {
      const section = doc.createElement("section");
      section.className = "page";
      section.appendChild(doc.importNode(svg, true));
      doc.body.appendChild(section);
    }
    await doc.fonts.ready;
    await waitForSvgImages(doc);
    printWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
    printWindow.focus();
    printWindow.print();
  } catch (error) {
    frame.remove();
    throw error;
  }
}
