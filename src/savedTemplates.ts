import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";

export function selectedTemplateElements(
  elements: readonly ExcalidrawElement[],
  selectedIds: Readonly<Record<string, boolean>>,
): ExcalidrawElement[] {
  const selected = new Set(elements.filter((element) => selectedIds[element.id] && !element.isDeleted).map((element) => element.id));
  let added = true;
  while (added) {
    added = false;
    for (const element of elements) {
      if (element.isDeleted || selected.has(element.id)) continue;
      if ((element.type === "text" && element.containerId && selected.has(element.containerId)) ||
          (element.frameId && selected.has(element.frameId))) {
        selected.add(element.id);
        added = true;
      }
    }
  }
  return elements.filter((element) => selected.has(element.id));
}

export function duplicateTemplate(
  elements: readonly ExcalidrawElement[],
  files: BinaryFiles,
  offset: { x: number; y: number },
): { elements: ExcalidrawElement[]; files: BinaryFileData[] } {
  const ids = new Map(elements.map((element) => [element.id, crypto.randomUUID()]));
  const groupIds = new Map<string, string>();
  const fileIds = new Map<FileId, FileId>();
  const copies: BinaryFileData[] = [];

  for (const element of elements) {
    if (element.type !== "image") continue;
    if (!element.fileId || !files[element.fileId]?.dataURL) {
      throw new Error("An image is missing from this template.");
    }
    if (!fileIds.has(element.fileId)) {
      const id = crypto.randomUUID() as FileId;
      fileIds.set(element.fileId, id);
      copies.push({ ...files[element.fileId], id });
    }
  }

  const mappedId = (id: string | null) => id ? ids.get(id) ?? null : null;
  const binding = <T extends { elementId: string }>(value: T | null): T | null => {
    if (!value) return null;
    const elementId = mappedId(value.elementId);
    return elementId ? { ...value, elementId } : null;
  };
  const cloned = elements.map((element): ExcalidrawElement => {
    const base = {
      ...element,
      id: ids.get(element.id)!,
      x: element.x + offset.x,
      y: element.y + offset.y,
      index: null,
      frameId: mappedId(element.frameId),
      boundElements: element.boundElements?.flatMap((bound) => {
        const id = mappedId(bound.id);
        return id ? [{ ...bound, id }] : [];
      }) ?? null,
      groupIds: element.groupIds.map((id) => {
        if (!groupIds.has(id)) groupIds.set(id, crypto.randomUUID());
        return groupIds.get(id)!;
      }),
    };
    if (base.type === "text") return { ...base, containerId: mappedId(base.containerId) };
    if (base.type === "arrow" || base.type === "line") {
      return { ...base, startBinding: binding(base.startBinding), endBinding: binding(base.endBinding) };
    }
    if (base.type === "image") return { ...base, fileId: fileIds.get(base.fileId!)! };
    return base;
  });
  return { elements: cloned, files: copies };
}
