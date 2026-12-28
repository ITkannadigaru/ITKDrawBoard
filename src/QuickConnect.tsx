import { useRef, useState, type PointerEvent } from "react";
import {
  sceneCoordsToViewportCoords,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ICON_ANCHOR_FLAG } from "./iconCatalog";
import { getCodeBlock } from "./codeBlock";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import { anchorPoint, bindableTypes, freeDuplicatePosition, targetAt, targetSide, type QuickConnectionDraft, type Side } from "./quickConnection";

const sides: Side[] = ["top", "right", "bottom", "left"];

export default function QuickConnect({
  api,
  elements,
  selectedIds,
  onDrop,
}: {
  api: ExcalidrawAPI;
  elements: readonly ExcalidrawElement[];
  selectedIds: readonly string[];
  onDrop: (connection: QuickConnectionDraft, targetId?: string, via?: "click" | "drag") => void;
}) {
  const drag = useRef<{ pointerId: number; start: { x: number; y: number }; side: Side } | null>(null);
  const [preview, setPreview] = useState<{ start: { x: number; y: number }; end: { x: number; y: number }; side: Side; snapped: boolean } | null>(null);
  const selected = elements.filter((element) => selectedIds.includes(element.id) && !element.isDeleted);
  const commonGroup = selected.length <= 1 || selected[0].groupIds.some((id) =>
    selected.every((element) => element.groupIds.includes(id)));
  if (!commonGroup) return null;
  const anchor = selected.find((element) => element.customData?.[ICON_ANCHOR_FLAG] || getCodeBlock(element));
  const nonText = selected.filter((element) => element.type !== "text");
  const source = anchor ?? (nonText.length === 1 ? nonText[0] : selected.length === 1 ? selected[0] : null);
  if (!source || source.locked || !source.width || !source.height || !bindableTypes.has(source.type) ||
      api.getAppState().activeTool.type !== "selection") return null;

  const begin = (event: PointerEvent<HTMLButtonElement>, side: Side) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, side };
  };
  const duplicate = (side: Side) => {
    try {
      onDrop({ sourceId: source.id, side, position: freeDuplicatePosition(api.getSceneElements(), source, side), arrowType: "elbow" }, undefined, "click");
    } catch (error) {
      api.setToast({ message: error instanceof Error ? error.message : String(error) });
    }
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    const point = anchorPoint(source, drag.current.side);
    const state = api.getAppState();
    const position = viewportCoordsToSceneCoords(event, state);
    const target = targetAt(api.getSceneElements(), position, selectedIds, 24 / state.zoom.value);
    const snap = target ? anchorPoint(target, targetSide(target, position, point)) : null;
    setPreview({
      start: sceneCoordsToViewportCoords({ sceneX: point.x, sceneY: point.y }, state),
      end: snap ? sceneCoordsToViewportCoords({ sceneX: snap.x, sceneY: snap.y }, state) : { x: event.clientX, y: event.clientY },
      side: drag.current.side,
      snapped: !!snap,
    });
  };
  const finish = (event: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current;
    drag.current = null;
    setPreview(null);
    if (!active || active.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - active.start.x, event.clientY - active.start.y) < 24) {
      duplicate(active.side);
      return;
    }
    const dropTarget = document.elementFromPoint(event.clientX, event.clientY);
    if (!dropTarget?.matches("canvas.excalidraw__canvas.interactive")) {
      api.setToast({ message: "Drag the connection onto the canvas." });
      return;
    }
    const position = viewportCoordsToSceneCoords(event, api.getAppState());
    const target = targetAt(api.getSceneElements(), position, selectedIds, 24 / api.getAppState().zoom.value);
    onDrop({ sourceId: source.id, side: active.side, position, arrowType: "elbow" }, target?.id, "drag");
  };

  return (
    <div className="quick-connect">
      {preview && <svg className="quick-connect__preview" aria-hidden="true">
        <defs><marker id="quick-connect-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M 0 0 L 8 4 L 0 8 Z" /></marker></defs>
        <path markerEnd="url(#quick-connect-arrow)" d={
          preview.side === "left" || preview.side === "right"
            ? `M ${preview.start.x} ${preview.start.y} H ${(preview.start.x + preview.end.x) / 2} V ${preview.end.y} H ${preview.end.x}`
            : `M ${preview.start.x} ${preview.start.y} V ${(preview.start.y + preview.end.y) / 2} H ${preview.end.x} V ${preview.end.y}`
        } />
        {preview.snapped && <circle className="quick-connect__snap" cx={preview.end.x} cy={preview.end.y} r="7" />}
      </svg>}
      {sides.map((side) => {
        const point = anchorPoint(source, side);
        const viewport = sceneCoordsToViewportCoords({ sceneX: point.x, sceneY: point.y }, api.getAppState());
        const rotation = source.angle + (side === "right" ? 0 : side === "bottom" ? Math.PI / 2 : side === "left" ? Math.PI : -Math.PI / 2);
        return <button
          aria-label={`Drag ${side} connection handle`}
          aria-description="Click to create a connected copy, or drag to connect."
          className="quick-connect__handle"
          key={side}
          onPointerCancel={() => { drag.current = null; setPreview(null); }}
          onPointerDown={(event) => begin(event, side)}
          onPointerMove={move}
          onPointerUp={finish}
          onClick={(event) => {
            if (event.detail === 0) {
              event.stopPropagation();
              duplicate(side);
            }
          }}
          onKeyDown={(event) => {
            if ((event.key === "Enter" || event.key === " ") && !event.repeat && !drag.current) {
              event.preventDefault();
              event.stopPropagation();
              duplicate(side);
              return;
            }
            if (event.key !== "Escape" || !drag.current) return;
            event.stopPropagation();
            if (event.currentTarget.hasPointerCapture(drag.current.pointerId)) {
              event.currentTarget.releasePointerCapture(drag.current.pointerId);
            }
            drag.current = null;
            setPreview(null);
          }}
          onLostPointerCapture={() => { drag.current = null; setPreview(null); }}
          style={{ left: viewport.x + 22 * Math.cos(rotation), top: viewport.y + 22 * Math.sin(rotation) }}
          title="Click to duplicate, or drag to connect"
          type="button"
        ><svg aria-hidden="true" viewBox="0 0 16 16" style={{ transform: `rotate(${rotation}rad)` }}>
          <path d="M3 8h9M9 5l3 3-3 3" />
        </svg></button>;
      })}
    </div>
  );
}
