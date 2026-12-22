import { useEffect, useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";

const MEDIUM_PEN_WIDTH = 1.5;

export default function PenWidthOption({
  api,
  rootRef,
  elements,
  selectedIds,
  penActive,
  currentWidth,
}: {
  api: ExcalidrawAPI;
  rootRef: RefObject<HTMLDivElement | null>;
  elements: readonly ExcalidrawElement[];
  selectedIds: readonly string[];
  penActive: boolean;
  currentWidth: number;
}) {
  const [container, setContainer] = useState<HTMLSpanElement | null>(null);
  const selected = useMemo(() => {
    const ids = new Set(selectedIds);
    return elements.filter((element) => ids.has(element.id) && !element.isDeleted);
  }, [elements, selectedIds]);
  const visible = selected.length
    ? selected.every((element) => element.type === "freedraw")
    : penActive;
  const checked = selected.length
    ? selected.every((element) => element.strokeWidth === MEDIUM_PEN_WIDTH)
    : currentWidth === MEDIUM_PEN_WIDTH;

  useEffect(() => {
    const root = rootRef.current;
    if (!visible || !root) return;

    const slot = document.createElement("span");
    slot.className = "pen-width-slot";
    const placeOption = () => {
      const thin = root.querySelector<HTMLInputElement>(
        '.selected-shape-actions input[data-testid="strokeWidth-thin"]',
      );
      const label = thin?.closest("label");
      const group = label?.parentElement;
      if (!label || !group) {
        setContainer(null);
        return;
      }
      if (slot.parentElement !== group || label.nextSibling !== slot) {
        group.insertBefore(slot, label.nextSibling);
      }
      setContainer(slot);
    };
    const observer = new MutationObserver(placeOption);
    observer.observe(root, { childList: true, subtree: true });
    placeOption();
    return () => {
      observer.disconnect();
      slot.remove();
    };
  }, [rootRef, visible]);

  if (!visible || !container) return null;

  const applyWidth = () => {
    const appState = api.getAppState();
    const scene = api.getSceneElements();
    const selectedElements = scene.filter((element) => appState.selectedElementIds[element.id]);
    if (selectedElements.length && selectedElements.some((element) => element.type !== "freedraw")) return;
    api.updateScene({
      elements: scene.map((element) =>
        appState.selectedElementIds[element.id] && element.type === "freedraw"
          ? newElementWith(element, { strokeWidth: MEDIUM_PEN_WIDTH })
          : element,
      ),
      appState: { currentItemStrokeWidth: MEDIUM_PEN_WIDTH },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  return createPortal(
    <label className={checked ? "active" : ""} title="Medium pen width (1.5)">
      <input
        aria-label="Medium pen width"
        checked={checked}
        name="stroke-width"
        onChange={applyWidth}
        type="radio"
      />
      <svg aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 20 20">
        <path d="M4.583 10h10.834" strokeLinecap="round" strokeWidth="1.875" />
      </svg>
    </label>,
    container,
  );
}
