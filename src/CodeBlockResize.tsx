import { useRef, useState, type PointerEvent } from "react";
import { CaptureUpdateAction, getDataURL, newElementWith, sceneCoordsToViewportCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import { CODE_BLOCK_IMAGE_KEY, getCodeBlock, renderCodeBlock } from "./codeBlock";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import { anchorPoint, type Side } from "./quickConnection";

const sides: Side[] = ["left", "right", "top", "bottom"];

export default function CodeBlockResize({ api, elements, selectedIds }: {
  api: ExcalidrawAPI;
  elements: readonly ExcalidrawElement[];
  selectedIds: readonly string[];
}) {
  const drag = useRef<{ pointerId: number; side: Side; x: number; y: number; version: number } | null>(null);
  const [offset, setOffset] = useState<{ side: Side; amount: number } | null>(null);
  const selected = elements.filter((element) => selectedIds.includes(element.id) && !element.isDeleted);
  const anchor = selected.find(getCodeBlock);
  const image = selected.find((element) => element.type === "image" && element.customData?.[CODE_BLOCK_IMAGE_KEY] === true);
  if (!anchor || !image || image.type !== "image" || selected.length !== 2 ||
      !anchor.groupIds.some((group) => image.groupIds.includes(group)) ||
      anchor.locked || image.locked || api.getAppState().activeTool.type !== "selection") return null;

  const project = (side: Side, dx: number, dy: number) => {
    const horizontal = side === "left" || side === "right";
    const delta = horizontal
      ? dx * Math.cos(anchor.angle) + dy * Math.sin(anchor.angle)
      : -dx * Math.sin(anchor.angle) + dy * Math.cos(anchor.angle);
    return delta * (side === "left" || side === "top" ? -1 : 1) / api.getAppState().zoom.value;
  };
  const finish = async (side: Side, amount: number, version: number) => {
    if (Math.abs(amount) < 1) return;
    try {
      const current = api.getSceneElements();
      const latest = current.find((element) => element.id === anchor.id);
      const latestImage = current.find((element) => element.id === image.id);
      const data = latest && getCodeBlock(latest);
      if (!latest || !latestImage || latestImage.type !== "image" || !data || latest.version !== version ||
          latestImage.version !== image.version || !latest.groupIds.some((group) => latestImage.groupIds.includes(group))) {
        throw new Error("The code block changed while resizing. Please try again.");
      }
      if (latest.boundElements?.some((element) => element.type === "arrow")) {
        throw new Error("Use a corner handle to resize a code block with connected arrows.");
      }
      const horizontal = side === "left" || side === "right";
      const oldSize = horizontal ? latest.width : latest.height;
      const newSize = Math.max(60, oldSize + amount);
      const change = newSize - oldSize;
      const direction = side === "left" || side === "top" ? -1 : 1;
      const dx = horizontal ? direction * change * Math.cos(latest.angle) / 2 : -direction * change * Math.sin(latest.angle) / 2;
      const dy = horizontal ? direction * change * Math.sin(latest.angle) / 2 : direction * change * Math.cos(latest.angle) / 2;
      const width = horizontal ? newSize : latest.width;
      const height = horizontal ? latest.height : newSize;
      const x = latest.x + latest.width / 2 + dx - width / 2;
      const y = latest.y + latest.height / 2 + dy - height / 2;
      const { svg } = renderCodeBlock(data, { width, height });
      const dataURL = await getDataURL(new Blob([svg], { type: "image/svg+xml" }));
      const currentAfterRender = api.getSceneElements();
      if (!currentAfterRender.some((element) => element.id === latest.id && element.version === version) ||
          !currentAfterRender.some((element) => element.id === latestImage.id && element.version === latestImage.version)) {
        throw new Error("The code block changed while resizing. Please try again.");
      }
      const fileId = crypto.randomUUID() as FileId;
      api.updateScene({
        elements: currentAfterRender.map((element) => {
          if (element.id === latest.id) return newElementWith(element, { x, y, width, height });
          if (element.id === latestImage.id && element.type === "image") return newElementWith(element, { x, y, width, height, fileId });
          return element;
        }),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      api.addFiles([{ id: fileId, dataURL, mimeType: "image/svg+xml", created: Date.now() }]);
    } catch (error) {
      api.setToast({ message: error instanceof Error ? error.message : String(error) });
    }
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    setOffset({ side: drag.current.side, amount: project(drag.current.side, event.clientX - drag.current.x, event.clientY - drag.current.y) });
  };
  return <div className="code-block-resize">
    {sides.map((side) => {
      const point = anchorPoint(anchor, side);
      const angle = anchor.angle + (side === "right" ? 0 : side === "bottom" ? Math.PI / 2 : side === "left" ? Math.PI : -Math.PI / 2);
      const preview = offset?.side === side ? Math.max(60 - (side === "left" || side === "right" ? anchor.width : anchor.height), offset.amount) : 0;
      const viewport = sceneCoordsToViewportCoords({ sceneX: point.x + preview * Math.cos(angle), sceneY: point.y + preview * Math.sin(angle) }, api.getAppState());
      return <button
        aria-label={`Resize code block ${side}`}
        className="code-block-resize__handle"
        key={side}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointerId: event.pointerId, side, x: event.clientX, y: event.clientY, version: anchor.version };
        }}
        onPointerMove={move}
        onPointerUp={(event) => {
          const active = drag.current;
          drag.current = null;
          setOffset(null);
          if (active?.pointerId === event.pointerId) void finish(active.side, project(active.side, event.clientX - active.x, event.clientY - active.y), active.version);
        }}
        onPointerCancel={() => { drag.current = null; setOffset(null); }}
        onLostPointerCapture={() => { drag.current = null; setOffset(null); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { drag.current = null; setOffset(null); return; }
          const horizontal = side === "left" || side === "right";
          if ((horizontal && !["ArrowLeft", "ArrowRight"].includes(event.key)) ||
              (!horizontal && !["ArrowUp", "ArrowDown"].includes(event.key))) return;
          event.preventDefault();
          event.stopPropagation();
          const increasing = event.key === "ArrowRight" || event.key === "ArrowDown";
          void finish(side, (increasing === (side === "right" || side === "bottom") ? 1 : -1) * (event.shiftKey ? 50 : 10), anchor.version);
        }}
        style={{ left: viewport.x, top: viewport.y, cursor: Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle)) ? "ew-resize" : "ns-resize", transform: `translate(-50%, -50%) rotate(${angle}rad)` }}
        title="Drag to resize this side"
        type="button"
      />;
    })}
  </div>;
}
