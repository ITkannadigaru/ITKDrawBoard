import { CaptureUpdateAction, convertToExcalidrawElements, getCommonBounds, newElementWith, ROUNDNESS } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ICON_ANCHOR_FLAG } from "./iconCatalog";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import { duplicateTemplate } from "./savedTemplates";

export type Side = "top" | "right" | "bottom" | "left";
export type QuickConnectionDraft = {
  sourceId: string;
  side: Side;
  position: { x: number; y: number };
  arrowType: "elbow" | "round";
};
export type QuickConnection = QuickConnectionDraft & { arrowId: string };
export const QUICK_PLACEHOLDER_FLAG = "itkQuickPlaceholder";

export const bindableTypes = new Set(["rectangle", "diamond", "ellipse", "image", "text", "embeddable"]);

function sourceGroup(elements: readonly ExcalidrawElement[], source: ExcalidrawElement) {
  const group = source.groupIds.at(-1);
  const originals = elements.filter((element) => !element.isDeleted &&
    (element.id === source.id || (group && element.groupIds.includes(group))));
  const included = new Set(originals.map((element) => element.id));
  for (const element of elements) {
    if (!element.isDeleted && element.type === "text" && element.containerId &&
        included.has(element.containerId) && !included.has(element.id)) originals.push(element);
  }
  return originals;
}

export function freeDuplicatePosition(elements: readonly ExcalidrawElement[], source: ExcalidrawElement, side: Side) {
  const originals = sourceGroup(elements, source);
  const excluded = new Set(originals.map((element) => element.id));
  const [left, top, right, bottom] = getCommonBounds(originals);
  const angle = source.angle + (side === "right" ? 0 : side === "bottom" ? Math.PI / 2 : side === "left" ? Math.PI : -Math.PI / 2);
  const horizontal = Math.abs(Math.cos(angle)) >= Math.abs(Math.sin(angle));
  const direction = horizontal ? Math.sign(Math.cos(angle)) : Math.sign(Math.sin(angle));
  const start = anchorPoint(source, side);
  const obstacles = elements.filter((element) => !element.isDeleted && !excluded.has(element.id) &&
    bindableTypes.has(element.type) && element.width > 0 && element.height > 0).map((element) => getCommonBounds([element]));
  const step = (horizontal ? right - left : bottom - top) + 32;
  for (let index = 0; index < 100; index++) {
    const distance = 120 + index * step;
    const position = { x: start.x + distance * Math.cos(angle), y: start.y + distance * Math.sin(angle) };
    const shiftX = position.x + (horizontal ? direction * source.width / 2 : 0) - (source.x + source.width / 2);
    const shiftY = position.y + (horizontal ? 0 : direction * source.height / 2) - (source.y + source.height / 2);
    const blocked = obstacles.some(([x1, y1, x2, y2]) =>
      left + shiftX < x2 + 12 && right + shiftX > x1 - 12 && top + shiftY < y2 + 12 && bottom + shiftY > y1 - 12);
    if (!blocked) return position;
  }
  throw new Error("Could not find room for a connected copy. Drag the handle to choose a position.");
}

export function anchorPoint(element: ExcalidrawElement, side: Side) {
  const horizontal = side === "left" || side === "right";
  const dx = horizontal ? (side === "left" ? -1 : 1) * element.width / 2 : 0;
  const dy = horizontal ? 0 : (side === "top" ? -1 : 1) * element.height / 2;
  const cos = Math.cos(element.angle);
  const sin = Math.sin(element.angle);
  return {
    x: element.x + element.width / 2 + dx * cos - dy * sin,
    y: element.y + element.height / 2 + dx * sin + dy * cos,
  };
}

function fixedPoint(side: Side): [number, number] {
  if (side === "left") return [0, 0.5];
  if (side === "right") return [1, 0.5];
  if (side === "top") return [0.5, 0];
  return [0.5, 1];
}

function sideFacing(element: ExcalidrawElement, point: { x: number; y: number }): Side {
  const dx = point.x - (element.x + element.width / 2);
  const dy = point.y - (element.y + element.height / 2);
  const localX = dx * Math.cos(element.angle) + dy * Math.sin(element.angle);
  const localY = -dx * Math.sin(element.angle) + dy * Math.cos(element.angle);
  return Math.abs(localX / element.width) >= Math.abs(localY / element.height)
    ? localX < 0 ? "left" : "right"
    : localY < 0 ? "top" : "bottom";
}

export function targetSide(element: ExcalidrawElement, position: { x: number; y: number }, from: { x: number; y: number }): Side {
  const centerX = element.x + element.width / 2;
  const centerY = element.y + element.height / 2;
  return Math.hypot(position.x - centerX, position.y - centerY) < Math.min(element.width, element.height) * 0.1
    ? sideFacing(element, from)
    : sideFacing(element, position);
}

function geometry(source: ExcalidrawElement, connection: QuickConnectionDraft, target?: ExcalidrawElement) {
  const start = anchorPoint(source, connection.side);
  const side = target ? targetSide(target, connection.position, start) : undefined;
  const end = target && side ? anchorPoint(target, side) : connection.position;
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const normalAngle = source.angle + (connection.side === "right" ? 0 : connection.side === "bottom" ? Math.PI / 2 : connection.side === "left" ? Math.PI : -Math.PI / 2);
  const horizontal = Math.abs(Math.cos(normalAngle)) >= Math.abs(Math.sin(normalAngle));
  const stub: [number, number] = horizontal
    ? [Math.sign(Math.cos(normalAngle)) * 20, 0]
    : [0, Math.sign(Math.sin(normalAngle)) * 20];
  const targetAngle = target && side
    ? target.angle + (side === "right" ? 0 : side === "bottom" ? Math.PI / 2 : side === "left" ? Math.PI : -Math.PI / 2)
    : undefined;
  const endHorizontal = targetAngle === undefined ? horizontal : Math.abs(Math.cos(targetAngle)) >= Math.abs(Math.sin(targetAngle));
  const endStub: [number, number] = targetAngle === undefined ? [deltaX, deltaY] : endHorizontal
    ? [deltaX + Math.sign(Math.cos(targetAngle)) * 20, deltaY]
    : [deltaX, deltaY + Math.sign(Math.sin(targetAngle)) * 20];
  const middle: [number, number][] = horizontal === endHorizontal
    ? horizontal
      ? [[(stub[0] + endStub[0]) / 2, stub[1]], [(stub[0] + endStub[0]) / 2, endStub[1]]]
      : [[stub[0], (stub[1] + endStub[1]) / 2], [endStub[0], (stub[1] + endStub[1]) / 2]]
    : horizontal ? [[endStub[0], stub[1]]] : [[stub[0], endStub[1]]];
  const raw: [number, number][] = connection.arrowType === "elbow"
    ? [[0, 0], stub, ...middle, endStub, [deltaX, deltaY]]
    : [[0, 0], [deltaX / 2 - deltaY * 0.15, deltaY / 2 + deltaX * 0.15], [deltaX, deltaY]];
  const points = raw.filter((point, index) => !index || point[0] !== raw[index - 1][0] || point[1] !== raw[index - 1][1]);
  return {
    start,
    points,
    width: Math.max(...points.map(([x]) => x)) - Math.min(...points.map(([x]) => x)),
    height: Math.max(...points.map(([, y]) => y)) - Math.min(...points.map(([, y]) => y)),
    startBinding: { elementId: source.id, focus: 0, gap: 0, ...(connection.arrowType === "elbow" ? { fixedPoint: fixedPoint(connection.side) } : {}) },
    endBinding: target && side
      ? { elementId: target.id, focus: 0, gap: 0, ...(connection.arrowType === "elbow" ? { fixedPoint: fixedPoint(side) } : {}) }
      : null,
  };
}

function bind(element: ExcalidrawElement, arrowId: string) {
  return newElementWith(element, {
    boundElements: [...(element.boundElements ?? []), { id: arrowId, type: "arrow" }],
  });
}

function findSource(elements: readonly ExcalidrawElement[], connection: QuickConnectionDraft) {
  const source = elements.find((element) => element.id === connection.sourceId && !element.isDeleted);
  if (!source || source.locked || !bindableTypes.has(source.type)) {
    throw new Error("The source for this connection is no longer available.");
  }
  return source;
}

export function createQuickArrow(
  api: ExcalidrawAPI,
  draft: QuickConnectionDraft,
  targetId?: string,
  duplicate?: { elements: readonly ExcalidrawElement[]; targetId: string },
): QuickConnection {
  const existing = api.getSceneElements();
  const source = findSource(existing, draft);
  let inserted: readonly ExcalidrawElement[] = [];
  let target: ExcalidrawElement | undefined = targetId ? existing.find((element) => element.id === targetId && !element.isDeleted) : undefined;
  if (targetId && (!target || target.locked || !bindableTypes.has(target.type))) {
    throw new Error("The destination for this connection is no longer available.");
  }
  if (duplicate) {
    const originalTarget = duplicate.elements.find((element) => element.id === duplicate.targetId);
    if (!originalTarget) throw new Error("The copied destination is no longer available.");
    const points = geometry(source, draft).points;
    const end = points.at(-1)!;
    const previous = points.at(-2) ?? points[0];
    const dx = end[0] - previous[0];
    const dy = end[1] - previous[1];
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const direction = horizontal ? Math.sign(dx || 1) : Math.sign(dy || 1);
    const centerX = draft.position.x + (horizontal ? direction * originalTarget.width / 2 : 0);
    const centerY = draft.position.y + (horizontal ? 0 : direction * originalTarget.height / 2);
    const shiftX = centerX - (originalTarget.x + originalTarget.width / 2);
    const shiftY = centerY - (originalTarget.y + originalTarget.height / 2);
    inserted = duplicate.elements.map((element) => ({ ...element, x: element.x + shiftX, y: element.y + shiftY }));
    target = inserted.find((element) => element.id === duplicate.targetId)!;
  }
  const path = geometry(source, draft, target);
  const appState = api.getAppState();
  const [created] = convertToExcalidrawElements([{
    type: "arrow",
    x: path.start.x,
    y: path.start.y,
    width: path.width,
    height: path.height,
    points: path.points,
    strokeColor: appState.currentItemStrokeColor,
    strokeWidth: appState.currentItemStrokeWidth,
    strokeStyle: appState.currentItemStrokeStyle,
    roughness: appState.currentItemRoughness,
    startArrowhead: appState.currentItemStartArrowhead,
    endArrowhead: appState.currentItemEndArrowhead,
    roundness: draft.arrowType === "round" ? { type: ROUNDNESS.PROPORTIONAL_RADIUS } : null,
  }]);
  if (!created || created.type !== "arrow") throw new Error("Could not create the connector.");
  const arrow = {
    ...created,
    elbowed: draft.arrowType === "elbow",
    startBinding: path.startBinding,
    endBinding: path.endBinding,
    ...(draft.arrowType === "elbow" ? { fixedSegments: null, startIsSpecial: null, endIsSpecial: null } : {}),
  };
  api.updateScene({
    elements: [
      ...existing.map((element) => element.id === source.id || element.id === target?.id ? bind(element, arrow.id) : element),
      ...inserted.map((element) => element.id === target?.id ? bind(element, arrow.id) : element),
      arrow,
    ],
    appState: { selectedElementIds: duplicate && target ? Object.fromEntries(
      (target.groupIds.length ? inserted.filter((element) => element.groupIds.includes(target!.groupIds.at(-1)!)) : [target])
        .map((element) => [element.id, true]),
    ) : { [arrow.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return { ...draft, arrowId: arrow.id };
}

export function duplicateQuickConnection(api: ExcalidrawAPI, draft: QuickConnectionDraft) {
  const elements = api.getSceneElements();
  const source = findSource(elements, draft);
  const originals = sourceGroup(elements, source);
  const sourceIndex = originals.findIndex((element) => element.id === source.id);
  const duplicate = duplicateTemplate(originals, api.getFiles(), { x: 0, y: 0 });
  const target = duplicate.elements[sourceIndex];
  if (!target || !bindableTypes.has(target.type)) throw new Error("The selected item cannot be duplicated.");
  if (target.type === "rectangle" && !target.customData?.[ICON_ANCHOR_FLAG]) {
    duplicate.elements[sourceIndex] = { ...target, customData: { ...target.customData, [QUICK_PLACEHOLDER_FLAG]: true } };
  }
  api.addFiles(duplicate.files);
  createQuickArrow(api, draft, undefined, { elements: duplicate.elements, targetId: target.id });
  return target.id;
}

export function targetAt(elements: readonly ExcalidrawElement[], position: { x: number; y: number }, excludedIds: readonly string[], snapDistance = 0) {
  for (const element of [...elements].reverse()) {
    if (excludedIds.includes(element.id) || element.isDeleted || element.locked || !element.width || !element.height || !bindableTypes.has(element.type)) continue;
    const dx = position.x - (element.x + element.width / 2);
    const dy = position.y - (element.y + element.height / 2);
    const x = Math.abs((dx * Math.cos(element.angle) + dy * Math.sin(element.angle)) / (element.width / 2));
    const y = Math.abs((-dx * Math.sin(element.angle) + dy * Math.cos(element.angle)) / (element.height / 2));
    const inside = x <= 1 && y <= 1 && (element.type !== "ellipse" || x * x + y * y <= 1) &&
      (element.type !== "diamond" || x + y <= 1);
    const nearMidpoint = snapDistance > 0 && (["top", "right", "bottom", "left"] as const).some((side) => {
      const point = anchorPoint(element, side);
      return Math.hypot(position.x - point.x, position.y - point.y) <= snapDistance;
    });
    if (!inside && !nearMidpoint) continue;
    const group = element.groupIds.at(-1);
    if (group) {
      const members = elements.filter((candidate) => candidate.groupIds.includes(group) && !candidate.isDeleted && !candidate.locked);
      if (members.some((candidate) => excludedIds.includes(candidate.id))) continue;
      return members.find((candidate) => candidate.customData?.[ICON_ANCHOR_FLAG]) ??
        members.find((candidate) => candidate.type === "image") ?? element;
    }
    return element;
  }
  return undefined;
}
