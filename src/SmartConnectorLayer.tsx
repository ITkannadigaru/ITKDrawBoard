import { useEffect, useMemo, useRef, useState } from "react";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
  sceneCoordsToViewportCoords,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawElbowArrowElement,
  FixedPoint,
  FixedPointBinding,
  FixedSegment,
  PointBinding,
} from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";

export type ConnectorRoute = "straight" | "elbow" | "curved";
export type ConnectorArrowhead = "none" | "arrow" | "triangle" | "dot" | "bar";

export type ConnectorOptions = {
  route: ConnectorRoute;
  arrowhead: ConnectorArrowhead;
  label: string;
};

type Side = "top" | "right" | "bottom" | "left";
type Point = { x: number; y: number };
type Bounds = ReturnType<typeof getCommonBounds>;
type HoverTarget = { element: ExcalidrawElement; bounds: Bounds };
type DragState = {
  source: HoverTarget;
  side: Side;
  start: Point;
  pointer: Point;
  target: HoverTarget | null;
};

const isConnectable = (element: ExcalidrawElement) =>
  !element.isDeleted &&
  !["arrow", "line", "selection", "freedraw"].includes(element.type);

function getPoint(bounds: Bounds, side: Side): Point {
  switch (side) {
    case "top":
      return { x: (bounds[0] + bounds[2]) / 2, y: bounds[1] };
    case "right":
      return { x: bounds[2], y: (bounds[1] + bounds[3]) / 2 };
    case "bottom":
      return { x: (bounds[0] + bounds[2]) / 2, y: bounds[3] };
    case "left":
      return { x: bounds[0], y: (bounds[1] + bounds[3]) / 2 };
  }
}

function contains(bounds: Bounds, point: Point) {
  return (
    point.x >= bounds[0] &&
    point.x <= bounds[2] &&
    point.y >= bounds[1] &&
    point.y <= bounds[3]
  );
}

function getHitTarget(
  elements: readonly ExcalidrawElement[],
  point: Point,
  excludedId?: string,
): HoverTarget | null {
  for (const element of [...elements].reverse()) {
    if (element.id === excludedId || !isConnectable(element)) {
      continue;
    }

    const bounds = getCommonBounds([element]);
    if (contains(bounds, point)) {
      return { element, bounds };
    }
  }
  return null;
}

function getBestTargetSide(bounds: Bounds, from: Point): Side {
  const centerX = (bounds[0] + bounds[2]) / 2;
  const centerY = (bounds[1] + bounds[3]) / 2;
  const dx = from.x - centerX;
  const dy = from.y - centerY;
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx < 0 ? "left" : "right";
  }
  return dy < 0 ? "top" : "bottom";
}

function getRoutedPoints(start: Point, end: Point, route: ConnectorRoute) {
  if (route === "straight") {
    return [start, end];
  }

  if (route === "elbow") {
    const middleX = (start.x + end.x) / 2;
    return [
      start,
      { x: middleX, y: start.y },
      { x: middleX, y: end.y },
      end,
    ];
  }

  const midpointX = (start.x + end.x) / 2;
  const midpointY = (start.y + end.y) / 2;
  const curveOffset = Math.max(32, Math.min(110, Math.abs(end.x - start.x) * 0.18));
  const control = {
    x: midpointX,
    y: midpointY + (start.y <= end.y ? -curveOffset : curveOffset),
  };
  return Array.from({ length: 25 }, (_, index) => {
    const t = index / 24;
    const inverse = 1 - t;
    return {
      x: inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x,
      y: inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y,
    };
  });
}

function createConnector(
  api: ExcalidrawAPI,
  drag: DragState,
  options: ConnectorOptions,
) {
  if (!drag.target) {
    return;
  }

  const endSide = getBestTargetSide(drag.target.bounds, drag.start);
  const end = getPoint(drag.target.bounds, endSide);
  const start = drag.start;
  const points = getRoutedPoints(start, end, options.route);
  const minX = Math.min(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const skeleton = convertToExcalidrawElements([
    {
      type: "arrow",
      x: minX,
      y: minY,
      points: points.map((point) => [point.x - minX, point.y - minY]) as [
        number,
        number,
      ][],
      strokeColor: "#38BDF8",
      strokeWidth: 2,
      roughness: 0,
      endArrowhead: options.arrowhead === "none" ? null : options.arrowhead,
      ...(options.label.trim()
        ? {
            label: {
              text: options.label.trim(),
              fontSize: 16,
              textAlign: "center" as const,
              verticalAlign: "middle" as const,
            },
          }
        : {}),
    },
  ]);
  const candidate = skeleton.find((element) => element.type === "arrow");
  if (!candidate || candidate.type !== "arrow") {
    throw new Error("Excalidraw did not create a connector arrow.");
  }
  const arrow = candidate as ExcalidrawArrowElement;

  const startBinding = {
    elementId: drag.source.element.id,
    focus: 0,
    gap: 1,
  };
  const endBinding = {
    elementId: drag.target.element.id,
    focus: 0,
    gap: 1,
  };
  const fixedPointForSide = (side: Side): FixedPoint => {
    switch (side) {
      case "top":
        return [0.5, 0];
      case "right":
        return [1, 0.5];
      case "bottom":
        return [0.5, 1];
      case "left":
        return [0, 0.5];
    }
  };
  const boundArrow: ExcalidrawArrowElement | ExcalidrawElbowArrowElement =
    options.route === "elbow"
      ? {
          ...arrow,
          elbowed: true,
          startBinding: {
            ...startBinding,
            fixedPoint: fixedPointForSide(drag.side),
          } satisfies FixedPointBinding,
          endBinding: {
            ...endBinding,
            fixedPoint: fixedPointForSide(endSide),
          } satisfies FixedPointBinding,
          fixedSegments: [] satisfies FixedSegment[],
          startIsSpecial: null,
          endIsSpecial: null,
          customData: {
            ...arrow.customData,
            smartConnectorRoute: options.route,
          },
        }
      : {
          ...arrow,
          elbowed: false,
          startBinding: startBinding satisfies PointBinding,
          endBinding: endBinding satisfies PointBinding,
          customData: {
            ...arrow.customData,
            smartConnectorRoute: options.route,
          },
        };
  const scene = api.getSceneElements();
  const updateBoundElement = (element: ExcalidrawElement) => {
    if (
      element.id !== drag.source.element.id &&
      element.id !== drag.target?.element.id
    ) {
      return element;
    }

    const boundElements = element.boundElements ?? [];
    if (boundElements.some(({ id }) => id === arrow.id)) {
      return element;
    }
    return {
      ...element,
      boundElements: [...boundElements, { id: arrow.id, type: "arrow" as const }],
    };
  };

  api.updateScene({
    elements: [...scene.map(updateBoundElement), ...skeleton.map((element) =>
      element.id === arrow.id ? boundArrow : element,
    )],
    appState: { selectedElementIds: { [arrow.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

function getScreenPoint(api: ExcalidrawAPI, point: Point): Point {
  const position = sceneCoordsToViewportCoords(
    { sceneX: point.x, sceneY: point.y },
    api.getAppState(),
  );
  return { x: position.x, y: position.y };
}

function getPreviewPath(start: Point, end: Point, route: ConnectorRoute) {
  const points = getRoutedPoints(start, end, route);
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
}

export default function SmartConnectorLayer({
  api,
  elements,
  enabled,
  options,
  highlightedElementId,
}: {
  api: ExcalidrawAPI;
  elements: readonly ExcalidrawElement[];
  enabled: boolean;
  options: ConnectorOptions;
  highlightedElementId?: string | null;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [hovered, setHovered] = useState<HoverTarget | null>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);

  const hoveredPoints = useMemo(() => {
    if (!hovered) {
      return [];
    }
    return (["top", "right", "bottom", "left"] as const).map((side) => ({
      side,
      point: getScreenPoint(api, getPoint(hovered.bounds, side)),
    }));
  }, [api, hovered]);

  useEffect(() => {
    if (!enabled) {
      dragRef.current = null;
      return;
    }

    const handleMove = (event: PointerEvent) => {
      const state = api.getAppState();
      const scenePoint = viewportCoordsToSceneCoords(
        { clientX: event.clientX, clientY: event.clientY },
        state,
      );
      const activeDrag = dragRef.current;
      if (activeDrag) {
        const target = getHitTarget(elements, scenePoint, activeDrag.source.element.id);
        const nextDrag = { ...activeDrag, pointer: scenePoint, target };
        activeDrag.pointer = scenePoint;
        activeDrag.target = target;
        setDragging(nextDrag);
        setPointer({ x: event.clientX, y: event.clientY });
        return;
      }

      const rootBounds = rootRef.current?.getBoundingClientRect();
      if (
        !rootBounds ||
        event.clientX < rootBounds.left ||
        event.clientX > rootBounds.right ||
        event.clientY < rootBounds.top ||
        event.clientY > rootBounds.bottom
      ) {
        setHovered(null);
        return;
      }

      const target = getHitTarget(elements, scenePoint);
      setHovered(target);
    };

    const handleUp = () => {
      const activeDrag = dragRef.current;
      if (activeDrag?.target) {
        createConnector(api, activeDrag, options);
      }
      dragRef.current = null;
      setDragging(null);
      setPointer(null);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [api, elements, enabled, options]);

  const handlePointerDown = (side: Side, point: Point) => (
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (!hovered) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const drag: DragState = {
      source: hovered,
      side,
      start: point,
      pointer: point,
      target: null,
    };
    dragRef.current = drag;
    setDragging(drag);
    setPointer(getScreenPoint(api, point));
  };

  const previewEnd = dragging?.target
    ? getScreenPoint(
        api,
        getPoint(dragging.target.bounds, getBestTargetSide(dragging.target.bounds, dragging.start)),
      )
    : pointer;
  const previewStart = dragging ? getScreenPoint(api, dragging.start) : null;
  const spotlight = highlightedElementId
    ? elements.find((element) => element.id === highlightedElementId)
    : null;
  const spotlightBounds = spotlight ? getCommonBounds([spotlight]) : null;
  const spotlightTopLeft = spotlightBounds
    ? getScreenPoint(api, {
        x: spotlightBounds[0],
        y: spotlightBounds[1],
      })
    : null;
  const spotlightBottomRight = spotlightBounds
    ? getScreenPoint(api, {
        x: spotlightBounds[2],
        y: spotlightBounds[3],
      })
    : null;

  return (
    <div className="smart-connector-layer" ref={rootRef}>
      <svg aria-hidden="true" className="smart-connector-layer__svg">
        {enabled && previewStart && previewEnd && (
          <path
            className="smart-connector-layer__preview"
            d={getPreviewPath(previewStart, previewEnd, options.route)}
            markerEnd={options.arrowhead === "none" ? undefined : "url(#smart-arrowhead)"}
          />
        )}
        {spotlightTopLeft && spotlightBottomRight && (
          <rect
            className="smart-connector-layer__spotlight"
            height={spotlightBottomRight.y - spotlightTopLeft.y}
            rx="12"
            width={spotlightBottomRight.x - spotlightTopLeft.x}
            x={spotlightTopLeft.x}
            y={spotlightTopLeft.y}
          />
        )}
        <defs>
          <marker
            id="smart-arrowhead"
            markerHeight="8"
            markerWidth="8"
            orient="auto"
            refX="7"
            refY="4"
          >
            <path d="M0,0 L8,4 L0,8 Z" fill="#38BDF8" />
          </marker>
        </defs>
      </svg>
      {enabled &&
        hoveredPoints.map(({ side, point }) => (
          <button
            aria-label={`Connect from ${side}`}
            className="smart-connector-handle"
            key={side}
            onPointerDown={handlePointerDown(side, getPoint(hovered!.bounds, side))}
            style={{ left: point.x, top: point.y }}
            title={`Drag to connect from ${side}`}
            type="button"
          />
        ))}
    </div>
  );
}
